// Promo mandiri merchant T-Food (Batch F Fase 2, 11 Des 2026):
// warung membuat diskon persen untuk makanannya sendiri; diskon
// ditanggung warung, komisi merchant dihitung dari total makanan
// SETELAH diskon (lihat tinulung-merchant-money.js + migrasi 040).
//
// Pola penerapan (keputusan fase ini): pelanggan TIDAK memilih
// promo. Wizard menampilkan semua promo aktif warung (badge persen
// + syarat min/maks) dan menerapkan OTOMATIS satu promo terbaik
// yang memenuhi min belanja untuk keranjang saat itu, lalu mengirim
// food_order.merchant_promo_id + merchant_promo_discount (diskon
// yang dilihat pelanggan) ke orders route. Server menghitung ulang
// dari DB: promo sudah tidak berlaku (nonaktif/kedaluwarsa/kuota
// habis/min tidak tercapai/bukan milik warung itu) ATAU diskonnya
// berubah sejak pratinjau -> order DITOLAK 409 PROMO_UNAVAILABLE,
// tidak dibuat dengan harga berbeda diam-diam; pelanggan memuat
// ulang daftar warung dan memesan lagi dengan harga yang terlihat.
// Tanpa merchant_promo_id = tanpa promo warung (harga penuh seperti
// yang ditampilkan; klien lama tidak berubah perilaku).
//
// File ini MURNI tanpa impor DB (pola promos.js/fares.js) supaya
// wizard pelanggan bisa mengimpor rumus diskon yang sama persis
// dengan server. Fungsi DB menerima queryFn wajib dari pemanggil
// (route: query dari tinulung-db.js; transaksi: client.query).
// Penanda /*mpromo:...*/ di SQL dipakai fake client
// scripts/test-merchant-promo.mjs.

export const MERCHANT_PROMO_MIN_PERCENT = 1;
export const MERCHANT_PROMO_MAX_PERCENT = 90;
// Batas masuk akal isian (bukan keputusan harga): nominal rupiah
// sekelas batas harga menu, periode maks 1 tahun, kuota maks 1 jt.
export const MERCHANT_PROMO_MAX_AMOUNT = 100_000_000;
export const MERCHANT_PROMO_MAX_QUOTA = 1_000_000;
export const MERCHANT_PROMO_MAX_PERIOD_MS = 366 * 24 * 60 * 60 * 1000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isMerchantPromoId(value) {
  return UUID_RE.test(String(value ?? ""));
}

function toDate(value) {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
function intOrNull(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}
function fieldError(key) {
  return { error: { key, code: "INVALID_BODY", status: 400 } };
}

// Validasi isian promo (buat: semua field; ubah: route menggabungkan
// isian parsial dengan baris lama dulu, lalu memvalidasi hasil
// gabungannya di sini — satu aturan untuk keduanya).
//   nama 1-120, persen_diskon bulat 1-90, min_belanja bulat >= 0
//   (kosong = 0), maks_diskon kosong/null = tanpa batas, selain itu
//   bulat > 0, mulai_at/selesai_at wajib tanggal valid dengan
//   selesai > mulai dan periode <= 1 tahun, kuota kosong/null =
//   tanpa kuota, selain itu bulat > 0, aktif boolean (kosong = true
//   untuk buat; route ubah meneruskan nilai lama bila tidak dikirim).
export function validateMerchantPromoInput(input) {
  const nama = String(input?.nama ?? "").trim();
  if (!nama) return fieldError("srv.merchant.promo_name_required");
  if (nama.length > 120) return fieldError("srv.merchant.promo_name_too_long");

  const persen = Number(input?.persen_diskon);
  if (
    !Number.isInteger(persen) ||
    persen < MERCHANT_PROMO_MIN_PERCENT ||
    persen > MERCHANT_PROMO_MAX_PERCENT
  ) {
    return fieldError("srv.merchant.promo_percent_invalid");
  }

  const minBelanjaRaw = input?.min_belanja;
  const minBelanja =
    minBelanjaRaw == null || minBelanjaRaw === "" ? 0 : Number(minBelanjaRaw);
  if (
    !Number.isInteger(minBelanja) ||
    minBelanja < 0 ||
    minBelanja > MERCHANT_PROMO_MAX_AMOUNT
  ) {
    return fieldError("srv.merchant.promo_min_invalid");
  }

  const maksRaw = input?.maks_diskon;
  let maksDiskon = null;
  if (maksRaw != null && maksRaw !== "") {
    maksDiskon = Number(maksRaw);
    if (
      !Number.isInteger(maksDiskon) ||
      maksDiskon <= 0 ||
      maksDiskon > MERCHANT_PROMO_MAX_AMOUNT
    ) {
      return fieldError("srv.merchant.promo_max_invalid");
    }
  }

  const mulaiAt = toDate(input?.mulai_at);
  const selesaiAt = toDate(input?.selesai_at);
  if (!mulaiAt || !selesaiAt) {
    return fieldError("srv.merchant.promo_period_invalid");
  }
  if (selesaiAt.getTime() <= mulaiAt.getTime()) {
    return fieldError("srv.merchant.promo_period_invalid");
  }
  if (selesaiAt.getTime() - mulaiAt.getTime() > MERCHANT_PROMO_MAX_PERIOD_MS) {
    return fieldError("srv.merchant.promo_period_too_long");
  }

  const kuotaRaw = input?.kuota;
  let kuota = null;
  if (kuotaRaw != null && kuotaRaw !== "") {
    kuota = Number(kuotaRaw);
    if (
      !Number.isInteger(kuota) ||
      kuota <= 0 ||
      kuota > MERCHANT_PROMO_MAX_QUOTA
    ) {
      return fieldError("srv.merchant.promo_quota_invalid");
    }
  }

  let aktif = true;
  if (input?.aktif != null) {
    if (typeof input.aktif !== "boolean") {
      return fieldError("srv.merchant.promo_active_invalid");
    }
    aktif = input.aktif;
  }

  return {
    value: {
      nama,
      persen_diskon: persen,
      min_belanja: minBelanja,
      maks_diskon: maksDiskon,
      mulai_at: mulaiAt.toISOString(),
      selesai_at: selesaiAt.toISOString(),
      kuota,
      aktif,
    },
  };
}

// Diskon (Rp) satu promo untuk total menu SEBELUM diskon:
//   total < min_belanja -> 0
//   selain itu MIN(ROUND(total * persen / 100), maks_diskon?, total)
// Rumus yang sama dipakai wizard (pratinjau) dan orders route
// (keputusan final) — jangan duplikasi di tempat lain.
export function merchantPromoDiscount(promo, foodTotalBeforeDiscount) {
  const total = Math.max(0, Math.round(Number(foodTotalBeforeDiscount) || 0));
  if (!promo || total <= 0) return 0;
  const persen = Number(promo.persen_diskon);
  if (!Number.isFinite(persen) || persen <= 0) return 0;
  const minBelanja = Math.max(0, Math.round(Number(promo.min_belanja) || 0));
  if (total < minBelanja) return 0;
  let discount = Math.round((total * persen) / 100);
  const maks = intOrNull(promo.maks_diskon);
  if (maks != null) discount = Math.min(discount, maks);
  return Math.max(0, Math.min(discount, total));
}

// Promo sedang berlaku pada `now`? Aktif + periode inklusif
// (mulai_at <= now <= selesai_at) + kuota belum habis. Min belanja
// TIDAK dinilai di sini (tergantung keranjang) — lihat
// pickBestMerchantPromo / merchantPromoDiscount.
export function isMerchantPromoLive(promo, now = new Date()) {
  if (!promo || promo.aktif === false) return false;
  const at = toDate(now) ?? new Date();
  const mulai = toDate(promo.mulai_at);
  const selesai = toDate(promo.selesai_at);
  if (!mulai || !selesai) return false;
  if (at < mulai || at > selesai) return false;
  const kuota = intOrNull(promo.kuota);
  if (kuota != null && Math.round(Number(promo.kuota_terpakai) || 0) >= kuota) {
    return false;
  }
  return true;
}

// Keadaan promo untuk portal merchant (satu label, urutan penting:
// nonaktif > belum mulai > kedaluwarsa > kuota habis > berjalan).
export function merchantPromoStatus(promo, now = new Date()) {
  if (!promo || promo.aktif === false) return "NONAKTIF";
  const at = toDate(now) ?? new Date();
  const mulai = toDate(promo.mulai_at);
  const selesai = toDate(promo.selesai_at);
  if (mulai && at < mulai) return "TERJADWAL";
  if (selesai && at > selesai) return "KEDALUWARSA";
  const kuota = intOrNull(promo.kuota);
  if (kuota != null && Math.round(Number(promo.kuota_terpakai) || 0) >= kuota) {
    return "KUOTA_HABIS";
  }
  return "BERJALAN";
}

// Promo terbaik untuk keranjang: di antara promo yang sedang
// berlaku DAN memenuhi min belanja, diskon Rp terbesar menang;
// seri -> persen lebih besar, lalu yang lebih dulu berakhir, lalu
// yang lebih dulu dibuat. Mengembalikan { promo, discount } atau
// null bila tidak ada yang memberi diskon > 0.
export function pickBestMerchantPromo(promos, foodTotalBeforeDiscount, now = new Date()) {
  let best = null;
  for (const promo of Array.isArray(promos) ? promos : []) {
    if (!isMerchantPromoLive(promo, now)) continue;
    const discount = merchantPromoDiscount(promo, foodTotalBeforeDiscount);
    if (discount <= 0) continue;
    if (!best || discount > best.discount) {
      best = { promo, discount };
      continue;
    }
    if (discount < best.discount) continue;
    const persen = Number(promo.persen_diskon) || 0;
    const bestPersen = Number(best.promo.persen_diskon) || 0;
    if (persen !== bestPersen) {
      if (persen > bestPersen) best = { promo, discount };
      continue;
    }
    const selesai = toDate(promo.selesai_at)?.getTime() ?? Infinity;
    const bestSelesai = toDate(best.promo.selesai_at)?.getTime() ?? Infinity;
    if (selesai !== bestSelesai) {
      if (selesai < bestSelesai) best = { promo, discount };
      continue;
    }
    const dibuat = toDate(promo.created_at)?.getTime() ?? Infinity;
    const bestDibuat = toDate(best.promo.created_at)?.getTime() ?? Infinity;
    if (dibuat < bestDibuat) best = { promo, discount };
  }
  return best;
}

// Serialisasi portal merchant (MANAGER+ outlet itu): semua field
// termasuk kuota + keadaan turunan. Tanpa data pelanggan.
export function serializeMerchantPromo(row, { now = new Date() } = {}) {
  if (!row) return null;
  const kuota = intOrNull(row.kuota);
  const terpakai = Math.max(0, Math.round(Number(row.kuota_terpakai) || 0));
  return {
    id: row.id,
    merchant_id: row.merchant_id,
    nama: row.nama,
    persen_diskon: Number(row.persen_diskon),
    min_belanja: Math.max(0, Math.round(Number(row.min_belanja) || 0)),
    maks_diskon: intOrNull(row.maks_diskon),
    mulai_at: row.mulai_at ?? null,
    selesai_at: row.selesai_at ?? null,
    kuota,
    kuota_terpakai: terpakai,
    kuota_sisa: kuota == null ? null : Math.max(0, kuota - terpakai),
    aktif: row.aktif === true,
    status_promo: merchantPromoStatus(row, now),
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

// Serialisasi PUBLIK (pelanggan): hanya syarat yang memang
// ditampilkan di wizard. Tanpa kuota/kuota_terpakai (angka stok
// promo warung bukan urusan pelanggan; promo kuota habis memang
// tidak ikut dikirim daftar publik).
export function serializePublicMerchantPromo(row) {
  if (!row) return null;
  return {
    id: row.id,
    nama: row.nama,
    persen_diskon: Number(row.persen_diskon),
    min_belanja: Math.max(0, Math.round(Number(row.min_belanja) || 0)),
    maks_diskon: intOrNull(row.maks_diskon),
    mulai_at: row.mulai_at ?? null,
    selesai_at: row.selesai_at ?? null,
  };
}

// Snapshot promo di fare_snapshot.food_order.merchant_promo:
// riwayat syarat saat order dibuat, supaya mengubah/menonaktifkan/
// menghapus promo sesudahnya tidak mengubah order berjalan.
export function merchantPromoSnapshot(promo, discountAmount) {
  if (!promo) return null;
  return {
    id: promo.id,
    nama: promo.nama,
    persen_diskon: Number(promo.persen_diskon),
    min_belanja: Math.max(0, Math.round(Number(promo.min_belanja) || 0)),
    maks_diskon: intOrNull(promo.maks_diskon),
    discount_amount: Math.max(0, Math.round(Number(discountAmount) || 0)),
  };
}

// ---------- query DB (queryFn wajib dari pemanggil) ----------

// Promo satu outlet untuk portal (terbaru dulu), dibatasi limit
// (bawaan 100) supaya daftar tidak tumbuh tanpa batas. Pemanggil
// yang butuh penanda terpotong meminta limit+1 lalu memotongnya.
export const MERCHANT_PROMO_LIST_LIMIT = 100;
export async function listMerchantPromos(
  queryFn,
  merchantId,
  { limit = MERCHANT_PROMO_LIST_LIMIT } = {},
) {
  const pageLimit = Math.min(
    MERCHANT_PROMO_LIST_LIMIT + 1,
    Math.max(1, Math.trunc(Number(limit)) || MERCHANT_PROMO_LIST_LIMIT),
  );
  const { rows } = await queryFn(
    `/*mpromo:list*/ SELECT * FROM tinulung_merchant_promos
      WHERE merchant_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT $2`,
    [merchantId, pageLimit],
  );
  return rows;
}

// Satu promo by id (route memeriksa merchant_id-nya terhadap outlet
// yang boleh diakses sesi — anti-IDOR: beda outlet = 404).
export async function getMerchantPromoById(queryFn, promoId) {
  if (!isMerchantPromoId(promoId)) return null;
  const { rows } = await queryFn(
    `/*mpromo:by-id*/ SELECT * FROM tinulung_merchant_promos
      WHERE id = $1 LIMIT 1`,
    [promoId],
  );
  return rows[0] ?? null;
}

// Promo yang sedang berlaku untuk banyak outlet sekaligus (daftar
// publik wizard): aktif + periode + kuota belum habis, dinilai pada
// `now` server. Mengembalikan Map merchant_id -> baris promo[].
// Dijaga to_regclass: bila migrasi 040 belum diterapkan, katalog
// publik tetap jalan tanpa badge promo (orders route tetap butuh
// migrasi 040 sebelum deploy, seperti kolom 037).
export async function listLiveMerchantPromosByMerchantIds(queryFn, merchantIds, now = new Date()) {
  const byMerchant = new Map();
  const ids = [...new Set((merchantIds || []).filter((id) => isMerchantPromoId(id)))];
  if (ids.length === 0) return byMerchant;
  const tbl = await queryFn(
    "SELECT to_regclass('public.tinulung_merchant_promos') AS tbl",
  );
  if (!tbl.rows[0]?.tbl) return byMerchant;
  const at = (toDate(now) ?? new Date()).toISOString();
  const { rows } = await queryFn(
    `/*mpromo:live-list*/ SELECT * FROM tinulung_merchant_promos
      WHERE merchant_id = ANY($1::uuid[])
        AND aktif = true
        AND mulai_at <= $2 AND selesai_at >= $2
        AND (kuota IS NULL OR kuota_terpakai < kuota)
      ORDER BY persen_diskon DESC, selesai_at ASC, created_at ASC`,
    [ids, at],
  );
  for (const row of rows) {
    const list = byMerchant.get(row.merchant_id) || [];
    list.push(row);
    byMerchant.set(row.merchant_id, list);
  }
  return byMerchant;
}

// Klaim satu kuota promo secara ATOMIK di dalam transaksi pembuatan
// order: naik hanya bila promo masih aktif, periodenya berlaku pada
// `now`, dan kuotanya belum habis. Mengembalikan baris promo terbaru
// (syarat final untuk menghitung diskon) atau null bila promo sudah
// tidak berlaku — pemanggil menolak order 409 PROMO_UNAVAILABLE dan
// rollback membatalkan klaim apa pun. Promo tanpa kuota tetap
// "diklaim" (kuota_terpakai naik sebagai penghitung pemakaian dan
// kembali turun bila order batal).
export async function claimMerchantPromoQuota(queryFn, promoId, now = new Date()) {
  if (!isMerchantPromoId(promoId)) return null;
  const at = (toDate(now) ?? new Date()).toISOString();
  const { rows } = await queryFn(
    `/*mpromo:claim*/ UPDATE tinulung_merchant_promos
        SET kuota_terpakai = kuota_terpakai + 1
      WHERE id = $1
        AND aktif = true
        AND mulai_at <= $2 AND selesai_at >= $2
        AND (kuota IS NULL OR kuota_terpakai < kuota)
      RETURNING *`,
    [promoId, at],
  );
  return rows[0] ?? null;
}

// Kembalikan kuota promo satu order yang batal SEBELUM selesai,
// tepat sekali: penanda merchant_promo_quota_released_at di order
// digeser dari NULL dalam transaksi pembatalan yang sama; hanya
// pemanggil yang berhasil menggesernya yang menurunkan
// kuota_terpakai (tidak di bawah 0). Order tanpa promo / kuota
// sudah kembali -> false, bukan error. Dipakai cancelOrderInTx
// (semua jalur batal: tolak warung, timeout, pelanggan, admin).
export async function releaseMerchantPromoQuotaForOrder(queryFn, order) {
  const promoId = order?.merchant_promo_id ?? null;
  if (!order?.id || !isMerchantPromoId(promoId)) return false;
  if (order.merchant_promo_quota_released_at) return false;
  const { rows } = await queryFn(
    `/*mpromo:release-mark*/ UPDATE tinulung_orders
        SET merchant_promo_quota_released_at = now()
      WHERE id = $1
        AND merchant_promo_id = $2
        AND merchant_promo_quota_released_at IS NULL
      RETURNING merchant_promo_id`,
    [order.id, promoId],
  );
  if (rows.length === 0) return false;
  await queryFn(
    `/*mpromo:release-quota*/ UPDATE tinulung_merchant_promos
        SET kuota_terpakai = GREATEST(kuota_terpakai - 1, 0)
      WHERE id = $1`,
    [promoId],
  );
  return true;
}
