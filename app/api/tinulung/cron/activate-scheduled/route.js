// GET/POST /api/tinulung/cron/activate-scheduled — cron pengaktif order
// terjadwal (11 Des 2026). Order SCHEDULED yang waktunya sudah tiba
// (scheduled_at <= now()) diubah jadi SEARCHING supaya masuk pencarian
// driver; yang belum jatuh tempo tidak disentuh. Logika sama dengan
// POST /api/tinulung/orders/activate-scheduled (jalur admin manual) —
// bedanya otorisasi di sini pakai secret cron, bukan sesi admin PIN,
// supaya bisa dipanggil penjadwal eksternal tanpa sesi.
//
// Otorisasi: header `Authorization: Bearer <TINULUNG_CRON_SECRET>`.
// Tanpa secret yang cocok -> 401; env TINULUNG_CRON_SECRET belum diisi
// di Vercel -> 503 (cron belum dikonfigurasi — Andrea harus mengisi
// nilai acak yang sama di Vercel Production DAN di penjadwalnya).
// Repo ini TIDAK punya vercel.json / cron Vercel: jadwalkan dari
// penjadwal eksternal (mis. cron-job.org / UptimeRobot / cron VPS)
// tiap 5 menit memanggil endpoint ini. Respons:
// { activated: [id, ...], activated_count }.
// Order non-food yang teraktivasi masuk antrean dispatch normal.
// Order T-Food terjadwal yang sudah READY langsung dicarikan driver
// di sini (Batch C); yang belum READY dijaga gerbang dispatch.
// Batch C: cron ini juga men-expire order merchant PENDING yang
// deadline responsnya lewat (batal + refund + voucher kembali);
// respons menambah merchant_expired: [id, ...] +
// merchant_expired_count.
import { ok, fail, writeStateLog, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../lib/tinulung-realtime.js";
import { expireMerchantPending } from "../../../../lib/tinulung-merchant-orders.js";
import { offerNextCandidate } from "../../../../lib/tinulung-dispatch.js";
import { notifyNewOffer } from "../../../../lib/tinulung-push.js";

function authorized(request) {
  const secret = (process.env.TINULUNG_CRON_SECRET || "").trim();
  if (!secret) return { configured: false };
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  return { configured: true, ok: token.length > 0 && token === secret };
}

async function activateScheduled() {
  const result = await withTransaction(async (client) => {
    // Expire merchant dulu: order terjadwal PENDING yang deadline-nya
    // (scheduled_at + 5 mnt) sudah lewat tidak boleh ikut teraktivasi
    // jadi SEARCHING — ia dibatalkan + refund di sini.
    const merchantExpired = await expireMerchantPending(client, {
      limit: 500,
    });
    const { rows } = await client.query(
      `UPDATE tinulung_orders
          SET status = 'SEARCHING', version = version + 1, updated_at = now()
        WHERE status = 'SCHEDULED' AND scheduled_at <= now()
        RETURNING *`,
    );
    // Batch C: order T-Food terjadwal yang sudah READY sebelum
    // jadwalnya langsung dicarikan driver di sini — tidak ada
    // pemanggil dispatch lain untuk order terjadwal (pelanggan
    // tidak memanggil ulang). Order food belum READY tetap
    // dijaga gerbang dispatch.
    const offers = [];
    for (const row of rows) {
      if (row.merchant_status === "READY") {
        const offer = await offerNextCandidate(client, row).catch(() => null);
        if (offer) offers.push({ order: row, offer });
      }
    }
    for (const row of rows) {
      await writeStateLog(client, {
        order_id: row.id,
        from_status: "SCHEDULED",
        to_status: "SEARCHING",
        actor_id: null,
        actor_role: "SYSTEM",
        note: "Order terjadwal diaktifkan cron (waktu tiba).",
      }).catch(() => {});
    }
    return {
      activated: rows.map((r) => r.id),
      activated_count: rows.length,
      rows,
      merchant_expired: merchantExpired.expired.map((e) => e.id),
      merchant_expired_count: merchantExpired.count,
      expiredRows: merchantExpired.expired,
      offers,
    };
  });
  for (const { order, offer } of result.offers) {
    await notifyNewOffer({
      driverId: offer.driver.id,
      order,
      attempt: { id: offer.attempt.id },
    }).catch(() => {});
  }
  for (const row of result.rows) {
    await publishOrderEvent({
      orderId: row.id,
      event: "order:status",
      payload: { status: "SEARCHING", version: row.version ?? null, updated_at: row.updated_at ?? null },
    });
  }
  for (const expired of result.expiredRows) {
    await publishOrderEvent({
      orderId: expired.id,
      event: "order:status",
      payload: {
        status: "CANCELLED",
        merchant_status: "EXPIRED",
        version: expired.order?.version ?? null,
      },
    });
  }
  return {
    activated: result.activated,
    activated_count: result.activated_count,
    merchant_expired: result.merchant_expired,
    merchant_expired_count: result.merchant_expired_count,
  };
}

export async function GET(request) {
  const auth = authorized(request);
  if (!auth.configured) {
    return fail("Cron belum dikonfigurasi (TINULUNG_CRON_SECRET belum diisi).", 503, "CRON_NOT_CONFIGURED");
  }
  if (!auth.ok) return fail("Tidak diizinkan.", 401, "UNAUTHORIZED");
  try {
    return ok(await activateScheduled());
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function POST(request) {
  return GET(request);
}
