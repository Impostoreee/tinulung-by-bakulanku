// Requeue order sesudah driver yang ditugaskan membatalkan
// (temuan audit 11) — SATU jalur bersama untuk:
//   POST /api/tinulung/orders/[id]/driver-cancel (alasan wajib)
//   POST /api/tinulung/orders/[id]/cancel oleh driver yang
//     ditugaskan (sebelumnya jalur ini membatalkan order +
//     refund penuh, melewati requeue — pelanggan kehilangan
//     order padahal driver lain mungkin tersedia, dan T-Food
//     yang sudah dimasak warung ikut batal diam-diam).
// Perilaku: order kembali SEARCHING, driver_id dikosongkan,
// tawaran lama dibersihkan (attempt driver pembatal -> REJECTED
// sehingga tidak ditawari order yang sama lagi; tawaran OFFERED
// menggantung -> TIMEOUT), lalu kandidat berikut langsung
// ditawari (offerNextCandidate). Pembayaran pelanggan TIDAK
// disentuh: order tetap hidup, Saldo tetap ditahan sampai
// selesai/batal sungguhan. Bila tidak ada kandidat sekarang,
// order tetap SEARCHING dan sweep SEARCHING menawarkan ulang /
// membatalkan otomatis sesudah 10 menit seperti tidak-ada-driver
// (termasuk catatan kompensasi merchant T-Food di sweep).
// Hanya dari ASSIGNED/ARRIVED (sebelum IN_TRIP).
// Fallback jujur bila trigger transisi lama menolak
// ASSIGNED/ARRIVED -> SEARCHING (migrasi 046 belum diterapkan,
// SQLSTATE 23514): order dibatalkan + refund pola existing dan
// hasil ditandai requeued=false, cancelled=true apa adanya.
// `client` WAJIB klien transaksi dengan baris order sudah
// terkunci FOR UPDATE oleh pemanggil; `order` baris terbaru.
// Mengembalikan { requeued, cancelled, refunded?, matched,
// next_offer, order } — pemanggil yang menerbitkan event/push
// sesudah commit. Melempar error berkode untuk status yang tidak
// bisa di-requeue (DRIVER_CANCEL_TOO_LATE /
// ORDER_NOT_CANCELLABLE / VERSION_CONFLICT).
import { writeStateLog, cancelOrderInTx } from "./tinulung-helpers.js";
import { offerNextCandidate } from "./tinulung-dispatch.js";

export const DRIVER_REQUEUE_FROM_STATUSES = ["ASSIGNED", "ARRIVED"];

function requeueError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

export async function requeueOrderAfterDriverCancel(
  client,
  order,
  { driverId, reason = "" } = {},
) {
  if (order.status === "IN_TRIP") {
    throw requeueError(
      "DRIVER_CANCEL_TOO_LATE",
      "Trip sudah berjalan; driver tidak bisa membatalkan lewat jalur ini.",
    );
  }
  if (!DRIVER_REQUEUE_FROM_STATUSES.includes(order.status)) {
    throw requeueError(
      "ORDER_NOT_CANCELLABLE",
      `Order berstatus ${order.status} tidak bisa dibatalkan driver.`,
    );
  }
  const cleanReason = String(reason ?? "").trim().slice(0, 500);

  // Bersihkan tawaran lama: attempt driver pembatal -> REJECTED
  // (pengecualian dispatch, tidak ditawari lagi), tawaran OFFERED
  // lain yang menggantung -> TIMEOUT.
  await client.query(
    `UPDATE tinulung_dispatch_attempts
        SET status = 'REJECTED', responded_at = now()
      WHERE order_id = $1 AND driver_id = $2 AND status = 'ACCEPTED'`,
    [order.id, driverId],
  );
  await client.query(
    `UPDATE tinulung_dispatch_attempts
        SET status = 'TIMEOUT', responded_at = now()
      WHERE order_id = $1 AND status = 'OFFERED'`,
    [order.id],
  );
  await client.query(
    `UPDATE tinulung_drivers SET last_idle_at = now(), updated_at = now()
      WHERE id = $1 AND is_online = true`,
    [driverId],
  );

  await client.query("SAVEPOINT driver_cancel_requeue");
  try {
    const updated = await client.query(
      `UPDATE tinulung_orders
          SET status = 'SEARCHING', driver_id = NULL,
              version = version + 1, updated_at = now()
        WHERE id = $1 AND status = $2 AND driver_id = $3
        RETURNING *`,
      [order.id, order.status, driverId],
    );
    if (updated.rows.length === 0) {
      await client.query("ROLLBACK TO SAVEPOINT driver_cancel_requeue");
      await client.query("RELEASE SAVEPOINT driver_cancel_requeue");
      throw requeueError(
        "VERSION_CONFLICT",
        "Order sudah berubah status (coba lagi).",
      );
    }
    await client.query("RELEASE SAVEPOINT driver_cancel_requeue");
    await writeStateLog(client, {
      order_id: order.id,
      from_status: order.status,
      to_status: "SEARCHING",
      actor_id: driverId,
      actor_role: "DRIVER",
      note: cleanReason
        ? `Driver membatalkan sebelum berangkat: ${cleanReason}. Order dicarikan driver lain.`
        : "Driver membatalkan sebelum berangkat. Order dicarikan driver lain.",
    });
    const requeued = updated.rows[0];
    // T-Food yang warungnya belum READY tidak ditawari dulu
    // (gerbang merchant yang sama dengan dispatch/sweep); order
    // tetap SEARCHING dan ditawari saat warung READY / sweep.
    const dispatchable =
      requeued.merchant_status == null || requeued.merchant_status === "READY";
    const next = dispatchable
      ? await offerNextCandidate(client, requeued)
      : null;
    return {
      requeued: true,
      cancelled: false,
      matched: Boolean(next),
      next_offer: next ?? null,
      order: requeued,
    };
  } catch (err) {
    if (err.code !== "23514") throw err; // check_violation trigger transisi lama
    await client.query("ROLLBACK TO SAVEPOINT driver_cancel_requeue");
    await client.query("RELEASE SAVEPOINT driver_cancel_requeue");
    // Migrasi transisi SEARCHING belum jalan: order tidak bisa
    // kembali SEARCHING. Batalkan + refund pola existing supaya
    // driver tetap bebas dan pelanggan tidak menggantung —
    // dilaporkan apa adanya (requeued=false).
    const { order: cancelled, refunded } = await cancelOrderInTx(
      client,
      order,
      { id: driverId, role: "DRIVER" },
      {
        cancelReason: "DRIVER_CANCEL",
        note: cleanReason
          ? `Driver membatalkan sebelum berangkat: ${cleanReason}.`
          : "Driver membatalkan sebelum berangkat.",
      },
    );
    return {
      requeued: false,
      cancelled: true,
      refunded,
      matched: false,
      next_offer: null,
      order: cancelled,
    };
  }
}
