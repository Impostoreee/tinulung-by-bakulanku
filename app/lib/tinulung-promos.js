// Validasi + pencatatan voucher di SERVER — JANGAN percaya angka
// dari klien: tarif dihitung ulang dari DB (calculateFare), syarat
// voucher dicek dari data server (order + tabel redemptions).
// Dipakai POST /api/tinulung/promos/validate dan POST
// /api/tinulung/orders (promo_id opsional).
//
// ATURAN BAGI HASIL (DIPUTUSKAN — perlu koreksi Andrea bila salah):
// bagi hasil driver / Bakulanku dihitung dari TOTAL YANG
// DIBAYAR pelanggan, yaitu total_fare SETELAH diskon (bukan tarif
// sebelum diskon). Alasannya: wallet/pay dan pembatalan menghitung
// driverShare dari kolom total_fare dengan komisi per layanan
// (5% biasa, 10% T-Delivere besar) —
// begitu order dibuat dengan total_fare yang sudah didiskon, bagi
// hasil otomatis mengikuti total bayar. Artinya potongan voucher
// ditanggung BERSAMA driver dan Tinulung secara proporsional
// (mis. tarif Rp16.250 - voucher Rp5.000 = bayar Rp11.250 ->
// driver Rp10.688, Tinulung Rp562; tanpa voucher driver Rp15.438).
// Bila Andrea mau Tinulung yang menanggung penuh potongan (driver
// tetap dapat 95% dari tarif SEBELUM diskon), itu perubahan terpisah:
// total_fare tetap didiskon, tapi perlu kolom/snapshot tarif awal
// untuk dasar bagi hasil.
//
// Dampak lain total_fare yang didiskon (otomatis, tanpa perubahan
// kode tambahan): bayar Saldo menagih total setelah diskon
// (wallet/pay memakai total_fare); poin order = floor(total_fare /
// 1000) sehingga poin dihitung dari total bayar setelah diskon;
// tawaran ke driver menampilkan total_fare (total bayar).
import { findPromo, promoAppliesToService, calculateDiscount } from "./promos.js";
import { isMissingTableError } from "./tinulung-gateway.js";

// Bila tabel redemptions (migrasi 016) belum ada, voucher BELUM
// bisa dipakai — route menjawab 503 PROMO_NOT_AVAILABLE yang jujur
// (bukan menebak kelayakan). Order TANPA voucher tidak tersentuh.
export async function promoTableExists(q) {
  const { rows } = await q(
    "SELECT to_regclass('public.tinulung_promo_redemptions') AS tbl",
  );
  return Boolean(rows[0]?.tbl);
}

function notAvailable() {
  const err = new Error("Voucher belum tersedia.");
  err.code = "PROMO_NOT_AVAILABLE";
  err.status = 503;
  return err;
}

function notEligible(message) {
  const err = new Error(message);
  err.code = "PROMO_NOT_ELIGIBLE";
  err.status = 409;
  return err;
}

// Cek kelayakan satu voucher untuk satu pelanggan + layanan +
// total tarif. q = fungsi query: client.query (di dalam transaksi,
// setelah kunci baris user) atau query pool (pra-cek di luar
// transaksi). Mengembalikan hasil, BUKAN melempar (kecuali tabel
// belum ada / DB error):
//   { ok: true, promo, discount, totalAfter }
//   { ok: false, error, code, status }
export async function validatePromoForUser(q, { userId, promoId, serviceKey, totalFare }) {
  const promo = findPromo(promoId);
  if (!promo) {
    return { ok: false, error: "Voucher tidak dikenal.", code: "INVALID_PROMO", status: 400 };
  }
  if (!promoAppliesToService(promo, serviceKey)) {
    return {
      ok: false,
      error: `Voucher ${promo.title} tidak berlaku untuk layanan ini.`,
      code: "PROMO_NOT_ELIGIBLE",
      status: 409,
    };
  }
  if (!(await promoTableExists(q))) {
    return { ok: false, error: "Voucher belum tersedia.", code: "PROMO_NOT_AVAILABLE", status: 503 };
  }
  const total = Math.max(0, Math.round(Number(totalFare) || 0));
  // Syarat minimal order (Andrea, 10 Des 2026 19:16 & 19:17 WIB):
  // voucher Rp5.000 hanya bila total tarif minimal Rp15.000,
  // voucher 50% hanya bila total tarif minimal Rp17.000. Dicek
  // dari tarif yang dihitung server, bukan dari angka klien.
  const minOrder = promo.minOrder || 0;
  if (total < minOrder) {
    return {
      ok: false,
      error: `Voucher ${promo.title} hanya berlaku bila total tarif minimal Rp${minOrder.toLocaleString("id-ID")}.`,
      code: "PROMO_NOT_ELIGIBLE",
      status: 409,
    };
  }
  // Syarat pengguna baru: belum pernah menyelesaikan satu pun order.
  if (promo.id === "diskon-50-pengguna-baru") {
    const done = await q(
      "SELECT 1 FROM tinulung_orders WHERE customer_id = $1 AND status = 'COMPLETED' LIMIT 1",
      [userId],
    );
    if (done.rows.length > 0) {
      return {
        ok: false,
        error: "Voucher Diskon 50% hanya untuk pengguna baru.",
        code: "PROMO_NOT_ELIGIBLE",
        status: 409,
      };
    }
    const used = await q(
      "SELECT 1 FROM tinulung_promo_redemptions WHERE user_id = $1 AND promo_id = $2 LIMIT 1",
      [userId, promo.id],
    );
    if (used.rows.length > 0) {
      return {
        ok: false,
        error: "Voucher Diskon 50% sudah pernah kamu pakai.",
        code: "PROMO_NOT_ELIGIBLE",
        status: 409,
      };
    }
  }
  // Sekali per pelanggan per hari (hari WIB — batas hari dihitung
  // dari waktu Jakarta, bukan UTC).
  if (promo.id === "diskon-5000") {
    const usedToday = await q(
      `SELECT 1 FROM tinulung_promo_redemptions
        WHERE user_id = $1 AND promo_id = $2
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'
        LIMIT 1`,
      [userId, promo.id],
    );
    if (usedToday.rows.length > 0) {
      return {
        ok: false,
        error: "Voucher Diskon Rp5.000 sudah kamu pakai hari ini.",
        code: "PROMO_NOT_ELIGIBLE",
        status: 409,
      };
    }
  }
  const { discount, totalAfter } = calculateDiscount(promo, total);
  return { ok: true, promo, discount, totalAfter };
}

// Catat pemakaian voucher untuk satu order (dipanggil DALAM transaksi
// pembuatan order, setelah order ter-insert). order_id UNIQUE di
// tabel menjamin satu order tidak mencatat dua kali.
export async function recordPromoRedemption(client, { userId, promoId, orderId, discountAmount }) {
  await client.query(
    `INSERT INTO tinulung_promo_redemptions
       (user_id, promo_id, order_id, discount_amount)
     VALUES ($1, $2, $3, $4)`,
    [userId, promoId, orderId, discountAmount],
  );
}

// Helper error untuk route: lempar sebagai Error berkode supaya route
// bisa menjawab dengan fail() yang tepat.
export { notAvailable, notEligible, isMissingTableError };
