// Sweep order SEARCHING Tinulung (temuan kritis 2): order yang
// sedang dicarikan driver tidak boleh menggantung selamanya.
//
// Masalah sebelumnya: tawaran hanya dibuat saat order dibuat /
// driver menolak / warung READY. Tawaran yang timeout tanpa
// penolakan eksplisit tidak pernah diteruskan ke kandidat berikut,
// dan order tanpa kandidat tetap SEARCHING tanpa batas — pelanggan
// menunggu tanpa kepastian, saldo yang sudah dibayar tertahan.
//
// Sweep ini, untuk order SEARCHING yang bisa di-dispatch
// (merchant_status NULL = non-food, atau 'READY' = T-Food siap)
// dan TIDAK punya tawaran OFFERED yang masih hidup:
//   - belum lewat SEARCHING_TIMEOUT_MINUTES sejak masuk SEARCHING:
//     tawarkan ke kandidat berikutnya (offerNextCandidate — radius
//     melebar existing, driver yang pernah ditawari tidak diulang,
//     gerbang saldo dispatch berlaku);
//   - sudah lewat: tawaran OFFERED ditandai TIMEOUT, order
//     dibatalkan sistem (cancelOrderInTx actor SYSTEM,
//     cancel_reason 'NO_DRIVER') — refund Saldo penuh + voucher
//     kembali + kuota promo warung kembali, semua idempoten dari
//     jalur batal existing.
//
// Waktu mulai SEARCHING = log state terakhir to_status='SEARCHING'
// (order yang kembali SEARCHING sesudah driver membatalkan mulai
// hitung ulang dari sana), fallback created_at order.
//
// Balapan dengan driver yang baru menerima: baris order dikunci
// FOR UPDATE SKIP LOCKED dan status diperiksa ulang di bawah kunci
// itu; accept driver mengunci baris order yang sama dan hanya
// berhasil dari SEARCHING, jadi order yang baru diterima tidak
// pernah ikut terbatalkan — yang mengunci duluan menang, yang lain
// melihat status terbaru / melewati barisnya.
//
// Pemicu: cron activate-scheduled (sweepSearchingOrders dalam
// transaksi cron) + oportunistik maybeSweepSearching() ter-throttle
// dari jalur baca yang memang dipolling pelanggan/driver — tanpa
// cron baru yang wajib ada supaya pelanggan tidak menggantung.
import { withTransaction } from "./tinulung-db.js";
import { cancelOrderInTx } from "./tinulung-helpers.js";
import {
  offerNextCandidate,
  SEARCHING_TIMEOUT_MINUTES,
  OFFER_TIMEOUT_SECONDS,
} from "./tinulung-dispatch.js";
import { publishOrderEvent } from "./tinulung-realtime.js";
import { notifyNewOffer } from "./tinulung-push.js";

export { SEARCHING_TIMEOUT_MINUTES };
export const NO_DRIVER_CANCEL_REASON = "NO_DRIVER";
export const NO_DRIVER_CANCEL_NOTE =
  "Tidak ada driver yang tersedia. Order dibatalkan otomatis; saldo dikembalikan penuh bila sudah dibayar.";

// Kompensasi merchant T-Food (audit 11): order yang warungnya
// sudah menerima/memasak/menyiapkan (ACCEPTED/PREPARING/READY)
// lalu tidak dapat driver sampai batas 10 menit dibatalkan
// seperti tidak-ada-driver biasa (refund pelanggan penuh), TAPI
// merchant tidak dirugikan diam-diam: pembatalan dicatat untuk
// kompensasi lewat penanda terstruktur di catatan state log
// ([KOMPENSASI_MERCHANT:PENDING_REVIEW ...] — bisa dicari admin)
// + notifikasi ke pemilik warung, dan hasil sweep membawa
// merchant_compensation. TIDAK ada pembayaran kompensasi yang
// dikarang di sini: nominal + pembayaran keputusan admin/Andrea,
// bukan ledger otomatis. Keputusan murni supaya bisa diuji.
export const MERCHANT_COMPENSATION_STATUSES = ["ACCEPTED", "PREPARING", "READY"];
export function merchantCompensationPlan(order) {
  if (
    !order?.merchant_id ||
    !MERCHANT_COMPENSATION_STATUSES.includes(order.merchant_status)
  ) {
    return null;
  }
  const foodTotal =
    Number(order.merchant_food_total ?? order.merchant_net_amount ?? 0) || 0;
  return {
    merchant_id: order.merchant_id,
    order_id: order.id,
    merchant_status: order.merchant_status,
    food_total: foodTotal,
    status: "PENDING_REVIEW",
    note:
      `${NO_DRIVER_CANCEL_NOTE} Warung sudah ${order.merchant_status} ` +
      `(makanan mungkin sudah dibuat) — dicatat untuk kompensasi merchant, ` +
      `menunggu tinjauan admin; belum ada pembayaran kompensasi. ` +
      `[KOMPENSASI_MERCHANT:PENDING_REVIEW merchant_id=${order.merchant_id} ` +
      `merchant_status=${order.merchant_status} food_total=${foodTotal}]`,
  };
}
// Jeda minimum antar sweep oportunistik per instance serverless.
export const SEARCHING_SWEEP_THROTTLE_MS = 20_000;

// Order boleh dicarikan driver hanya bila non-food
// (merchant_status NULL) atau warungnya sudah READY — gerbang yang
// sama dengan POST /api/tinulung/dispatch. Order T-Food yang masih
// dimasak TIDAK ikut sweep: jam SEARCHING-nya belum berjalan untuk
// keperluan timeout driver (warung yang lambat bukan salah driver,
// dan deadline warung sendiri dijaga expireMerchantPending).
export function isDispatchableMerchantStatus(merchantStatus) {
  return merchantStatus == null || merchantStatus === "READY";
}

function toTime(value) {
  if (value == null) return null;
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

// Keputusan murni timeout pencarian (diuji tanpa DB di
// scripts/test-searching-sweep.mjs): 'cancel' bila searchingSince
// sudah lewat timeoutMinutes dari now, selain itu 'reoffer'.
// searchingSince tidak diketahui/tidak sah -> 'reoffer' (jangan
// membatalkan order hanya karena jam mulainya tidak terbaca).
export function searchingTimeoutDecision(
  searchingSince,
  now = new Date(),
  timeoutMinutes = SEARCHING_TIMEOUT_MINUTES,
) {
  const sinceMs = toTime(searchingSince);
  const nowMs = toTime(now) ?? Date.now();
  const timeoutMs = Math.max(0, Number(timeoutMinutes) || 0) * 60_000;
  if (sinceMs == null) {
    return {
      action: "reoffer",
      searching_since: null,
      elapsed_ms: null,
      timeout_ms: timeoutMs,
      remaining_ms: null,
    };
  }
  const elapsedMs = nowMs - sinceMs;
  return {
    action: elapsedMs >= timeoutMs ? "cancel" : "reoffer",
    searching_since: new Date(sinceMs).toISOString(),
    elapsed_ms: elapsedMs,
    timeout_ms: timeoutMs,
    remaining_ms: Math.max(0, timeoutMs - elapsedMs),
  };
}

// Satu putaran sweep di dalam transaksi pemanggil (`client` WAJIB
// klien transaksi withTransaction). Mengembalikan
// { reoffered: [{ order, offer }],
//   cancelled: [{ order, refunded, promo_released }] }
// — pemanggil yang menerbitkan event/push SETELAH commit
// (notifySweepResults), pengiriman tidak menahan transaksi.
export async function sweepSearchingOrders(
  client,
  { limit = 50, now = new Date(), excludeOrderIds = [] } = {},
) {
  const cappedLimit = Math.max(1, Math.min(500, Number(limit) || 50));
  // excludeOrderIds: order yang BARU saja ditawari pemanggil dalam
  // transaksi yang sama (mis. order terjadwal yang baru teraktivasi
  // di cron) tidak perlu disapu ulang detik itu juga.
  const excluded = Array.isArray(excludeOrderIds) ? excludeOrderIds.filter(Boolean) : [];
  const { rows } = await client.query(
    `SELECT o.*,
            COALESCE(
              (SELECT MAX(l.created_at)
                 FROM tinulung_order_state_logs l
                WHERE l.order_id = o.id AND l.to_status = 'SEARCHING'),
              o.created_at
            ) AS searching_since
       FROM tinulung_orders o
      WHERE o.status = 'SEARCHING'
        AND (o.merchant_status IS NULL OR o.merchant_status = 'READY')
        AND ($2::uuid[] IS NULL OR o.id <> ALL ($2::uuid[]))
        AND NOT EXISTS (
          SELECT 1 FROM tinulung_dispatch_attempts a
           WHERE a.order_id = o.id
             AND a.status = 'OFFERED'
             AND COALESCE(a.expires_at,
                          a.offered_at + interval '${OFFER_TIMEOUT_SECONDS} seconds') > now()
        )
      ORDER BY searching_since ASC
      LIMIT $1
      FOR UPDATE OF o SKIP LOCKED`,
    [cappedLimit, excluded.length > 0 ? excluded : null],
  );

  const reoffered = [];
  const cancelled = [];
  for (const order of rows) {
    // Periksa ulang di bawah kunci baris: status/merchant bisa saja
    // berubah antara pemindaian dan penguncian pada balapan aneh —
    // order yang sudah diterima driver tidak boleh disentuh.
    if (order.status !== "SEARCHING" || !isDispatchableMerchantStatus(order.merchant_status)) {
      continue;
    }
    const decision = searchingTimeoutDecision(order.searching_since, now);
    // Savepoint per order: satu order yang gagal diproses tidak
    // menggagalkan sweep order lain dalam transaksi yang sama.
    await client.query("SAVEPOINT searching_sweep_order");
    try {
      if (decision.action === "cancel") {
        // Tawaran OFFERED yang tersisa (sudah kedaluwarsa — yang
        // masih hidup mengecualikan order dari sweep) ditandai
        // TIMEOUT. SKIP LOCKED seperti expireStaleAttempts: attempt
        // yang sedang dijawab driver tidak ditunggu (deadlock),
        // respond itu akan gagal sendiri melihat order CANCELLED.
        await client.query(
          `UPDATE tinulung_dispatch_attempts
              SET status = 'TIMEOUT', responded_at = now()
            WHERE id IN (
              SELECT id FROM tinulung_dispatch_attempts
               WHERE order_id = $1 AND status = 'OFFERED'
               FOR UPDATE SKIP LOCKED
            )`,
          [order.id],
        );
        const compensation = merchantCompensationPlan(order);
        const result = await cancelOrderInTx(
          client,
          order,
          { id: null, role: "SYSTEM" },
          {
            cancelReason: NO_DRIVER_CANCEL_REASON,
            note: compensation ? compensation.note : NO_DRIVER_CANCEL_NOTE,
          },
        );
        if (compensation) {
          // Beri tahu pemilik warung (best-effort, savepoint
          // sendiri): gagal notifikasi tidak boleh membatalkan
          // pembatalan + refund yang sudah tercatat; catatan
          // kompensasi utama ada di state log di atas.
          await client.query("SAVEPOINT merchant_compensation_notify");
          try {
            await client.query(
              `INSERT INTO tinulung_notifications (user_id, title, body, type, ref_id)
               SELECT owner_user_id, $2, $3, 'MERCHANT_COMPENSATION', $4
                 FROM tinulung_food_merchants
                WHERE id = $1 AND owner_user_id IS NOT NULL`,
              [
                compensation.merchant_id,
                "Order batal: tidak ada driver",
                "Order yang sudah diterima warung dibatalkan otomatis karena tidak ada driver. Kerugian makanan dicatat untuk kompensasi dan menunggu tinjauan admin.",
                order.id,
              ],
            );
            await client.query("RELEASE SAVEPOINT merchant_compensation_notify");
          } catch (notifyErr) {
            await client
              .query("ROLLBACK TO SAVEPOINT merchant_compensation_notify")
              .catch(() => {});
            await client
              .query("RELEASE SAVEPOINT merchant_compensation_notify")
              .catch(() => {});
            console.error(
              "[tinulung] notifikasi kompensasi merchant gagal untuk order",
              order.id,
              notifyErr.message,
            );
          }
        }
        cancelled.push({
          order: result.order,
          refunded: result.refunded,
          promo_released: result.promo_released,
          merchant_compensation: compensation,
        });
      } else {
        const offer = await offerNextCandidate(client, order);
        if (offer) reoffered.push({ order, offer });
      }
      await client.query("RELEASE SAVEPOINT searching_sweep_order");
    } catch (err) {
      await client.query("ROLLBACK TO SAVEPOINT searching_sweep_order").catch(() => {});
      await client.query("RELEASE SAVEPOINT searching_sweep_order").catch(() => {});
      console.error(
        "[tinulung] sweep SEARCHING gagal untuk order",
        order.id,
        err.message,
      );
    }
  }
  return { reoffered, cancelled };
}

// Terbitkan event + push untuk hasil sweep SETELAH transaksi
// commit: tawaran baru -> push ke driver terpilih + event status
// SEARCHING; batal NO_DRIVER -> event CANCELLED (+ cancel_reason)
// supaya layar pelanggan segar tanpa menunggu polling berikutnya.
// Best-effort: publish/notify existing tidak pernah melempar.
export async function notifySweepResults({ reoffered = [], cancelled = [] } = {}) {
  for (const { order, offer } of reoffered) {
    await notifyNewOffer({
      driverId: offer.driver.id,
      order,
      attempt: { id: offer.attempt.id },
    }).catch(() => {});
    await publishOrderEvent({
      orderId: order.id,
      event: "order:status",
      payload: {
        status: "SEARCHING",
        version: order.version ?? null,
        updated_at: order.updated_at ?? null,
      },
    }).catch(() => {});
  }
  for (const { order } of cancelled) {
    await publishOrderEvent({
      orderId: order.id,
      event: "order:status",
      payload: {
        status: "CANCELLED",
        cancel_reason: order.cancel_reason ?? NO_DRIVER_CANCEL_REASON,
        version: order.version ?? null,
        updated_at: order.updated_at ?? null,
      },
    }).catch(() => {});
  }
}

// Sweep oportunistik ter-throttle per instance (±20 detik): dipanggil
// best-effort dari jalur baca yang dipolling (daftar tawaran driver,
// detail order pelanggan) supaya pencarian diteruskan / order
// timeout dibatalkan walau cron eksternal belum jalan. Transaksi
// sendiri; error ditelan (log console) — jalur baca pemanggil tidak
// boleh gagal karenanya. Mengembalikan ringkasan, atau null bila
// ter-throttle / sweep lain sedang berjalan / sweep gagal.
let lastSweepAtMs = 0;
let sweepInFlight = false;

export async function maybeSweepSearching({ limit = 50 } = {}) {
  const nowMs = Date.now();
  if (sweepInFlight || nowMs - lastSweepAtMs < SEARCHING_SWEEP_THROTTLE_MS) {
    return null;
  }
  lastSweepAtMs = nowMs;
  sweepInFlight = true;
  try {
    const result = await withTransaction((client) =>
      sweepSearchingOrders(client, { limit }),
    );
    await notifySweepResults(result);
    return {
      reoffered: result.reoffered,
      cancelled: result.cancelled,
      reoffered_count: result.reoffered.length,
      cancelled_count: result.cancelled.length,
    };
  } catch (err) {
    console.error("[tinulung] sweep SEARCHING oportunistik gagal", err.message);
    return null;
  } finally {
    sweepInFlight = false;
  }
}
