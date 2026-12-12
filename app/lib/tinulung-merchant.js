// Helper T Merchant (Batch A, 11 Des 2026): serialisasi merchant,
// validasi pendaftaran, dan query outlet milik pemilik.
//
// Keputusan Andrea 11 Des 2026: portal merchant di
// merchant.tinulung.web.id, verifikasi manual admin (PENDING ->
// APPROVED/REJECTED, SUSPENDED untuk penonaktifan), komisi merchant
// 10% dari harga makanan (commission_percent per merchant, bawaan 10).
// Komisi + rekening TIDAK PERNAH tampil ke pelanggan: serialisasi di
// sini untuk pemilik/admin; route publik T-Food memakai serialisasi
// publiknya sendiri yang jauh lebih ramping.
// Nomor rekening penuh HANYA keluar bila { admin: true }; pemilik
// melihat account_number_masked (****1234).
import { query } from "./tinulung-db.js";
import { normalizePhone } from "./tinulung-helpers.js";
import { safeFileName } from "./tinulung-doc-storage.js";
import {
  parseJamOperasional,
  validateJamOperasional,
  statusEfektif,
  syaratAktivasi,
} from "./tinulung-merchant-hours.js";

export const MERCHANT_STATUSES = ["PENDING", "APPROVED", "REJECTED", "SUSPENDED"];
export const DEFAULT_COMMISSION_PERCENT = 10;

// Transisi status sah untuk review admin (selaras tombol UI admin):
// menunggu -> setujui/tolak; aktif -> tangguhkan; ditolak/
// ditangguhkan -> setujui lagi (aktifkan kembali). Transisi lain
// (termasuk status sama, APPROVED->REJECTED, PENDING->SUSPENDED)
// ditolak 409 — penangguhan adalah jalan menonaktifkan yang aktif.
export const MERCHANT_REVIEW_TRANSITIONS = {
  PENDING: ["APPROVED", "REJECTED"],
  APPROVED: ["SUSPENDED"],
  REJECTED: ["APPROVED"],
  SUSPENDED: ["APPROVED"],
};

export function isValidMerchantReviewTransition(fromStatus, toStatus) {
  const from = String(fromStatus ?? "").trim().toUpperCase();
  const to = String(toStatus ?? "").trim().toUpperCase();
  return (MERCHANT_REVIEW_TRANSITIONS[from] ?? []).includes(to);
}

// Alasan merchant TIDAK boleh dihapus admin (bug 6): saldo ledger
// belum nol, masih ada payout PENDING, masih ada order aktif, atau
// ada riwayat payout beruang (amount > 0, status apa pun) yang
// tidak boleh ikut terhapus CASCADE. Mengembalikan daftar kode
// alasan (kosong = boleh hapus). Angka dari query route di dalam
// transaksi berkunci baris merchant.
export function merchantDeleteBlockers({
  balance,
  pendingPayouts,
  activeOrders,
  payoutsWithAmount,
} = {}) {
  const blockers = [];
  if (Number(balance ?? 0) !== 0) blockers.push("BALANCE_NOT_ZERO");
  if (Number(pendingPayouts ?? 0) > 0) blockers.push("PENDING_PAYOUT");
  if (Number(activeOrders ?? 0) > 0) blockers.push("ACTIVE_ORDER");
  if (Number(payoutsWithAmount ?? 0) > 0) blockers.push("PAYOUT_HISTORY");
  return blockers;
}

// Apakah PATCH benar-benar mengubah rekening dibanding baris saat
// ini? UI profil selalu mengirim bank_name/account_holder walau
// tidak diubah — step-up kata sandi + cek KTP hanya untuk perubahan
// nyata. Perbandingan nama pemilik dinormalisasi (huruf besar/
// spasi/tanda baca diabaikan, sama seperti cek KTP); nomor rekening
// dibandingkan digitnya saja.
export function bankDetailsChanged(current, patch) {
  if (!patch) return false;
  if (
    patch.bank_name !== undefined &&
    String(patch.bank_name ?? "").trim() !== String(current?.bank_name ?? "").trim()
  ) {
    return true;
  }
  if (
    patch.account_holder !== undefined &&
    normalizeIdentityName(patch.account_holder) !==
      normalizeIdentityName(current?.account_holder)
  ) {
    return true;
  }
  if (
    patch.account_number !== undefined &&
    String(patch.account_number ?? "").replace(/\D/g, "") !==
      String(current?.account_number ?? "").replace(/\D/g, "")
  ) {
    return true;
  }
  return false;
}

export function merchantPhotoUrl(merchantId) {
  return `/api/tinulung/food/merchants/${merchantId}/photo`;
}

export function menuPhotoUrl(menuId) {
  return `/api/tinulung/food/menus/${menuId}/photo`;
}

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ****1234 — hanya 4 digit terakhir yang terlihat.
export function maskAccountNumber(accountNumber) {
  const digits = String(accountNumber ?? "").replace(/\D/g, "");
  if (!digits) return null;
  return `****${digits.slice(-4)}`;
}

function numberOrNull(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// Serialisasi merchant untuk pemilik/admin. row boleh hasil join
// tinulung_users dengan alias owner_name/owner_email/owner_phone
// (lihat query di bawah); tanpa join ketiganya null.
// account_number penuh HANYA bila admin=true (kuncinya tidak ada sama
// sekali untuk pemilik, bukan null — supaya tidak ada yang mengira
// datanya kosong).
// Batch F: accessRole = peran sesi di outlet ini (OWNER/MANAGER/
// STAFF dari tinulung-merchant-access.js). Selain OWNER, rekening
// (bank/nomor tersamar/pemilik) + kontak pemilik disembunyikan;
// STAFF juga tidak melihat komisi. Tanpa accessRole (admin/login
// lama) perilaku tidak berubah.
export function serializeMerchant(row, { admin = false, accessRole = null } = {}) {
  if (!row) return null;
  const out = {
    id: row.id,
    owner_user_id: row.owner_user_id ?? null,
    parent_merchant_id: row.parent_merchant_id ?? null,
    access_role: accessRole ?? row.access_role ?? null,
    nama: row.nama ?? null,
    alamat: row.alamat ?? "",
    telepon: row.telepon ?? null,
    foto_url: row.foto_url ?? null,
    latitude: numberOrNull(row.latitude),
    longitude: numberOrNull(row.longitude),
    jam_buka: row.jam_buka ?? "",
    jam_tutup: row.jam_tutup ?? "",
    // Batch B: jadwal per hari ternormalisasi {1..7} atau null,
    // tutup sementara (ISO / null + alasan bebas).
    jam_operasional: parseJamOperasional(row.jam_operasional),
    tutup_sementara_sampai: row.tutup_sementara_sampai ?? null,
    tutup_sementara_alasan: row.tutup_sementara_alasan ?? null,
    status: row.status ?? "PENDING",
    aktif: row.aktif === true,
    is_open: row.is_open === true,
    commission_percent:
      numberOrNull(row.commission_percent) ?? DEFAULT_COMMISSION_PERCENT,
    bank_name: row.bank_name ?? null,
    account_holder: row.account_holder ?? null,
    account_number_masked: maskAccountNumber(row.account_number),
    rejection_reason: row.rejection_reason ?? null,
    reviewed_at: row.reviewed_at ?? null,
    // Admin peninjau terakhir (migrasi 048) — hanya untuk admin;
    // pemilik/staf tidak perlu tahu id admin.
    reviewed_by: admin ? row.reviewed_by ?? null : null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
    owner_name: row.owner_name ?? null,
    owner_email: row.owner_email ?? null,
    owner_phone: row.owner_phone ?? null,
  };
  if (admin) out.account_number = row.account_number ?? null;
  if (!admin && out.access_role && out.access_role !== "OWNER") {
    out.bank_name = null;
    out.account_holder = null;
    out.account_number_masked = null;
    out.owner_email = null;
    out.owner_phone = null;
    if (out.access_role === "STAFF") out.commission_percent = null;
  }
  return out;
}

// Kolom merchant + data pemilik (join) — dipakai daftar outlet
// pemilik dan login merchant. Anti-IDOR: pemanggil WAJIB menyaring
// owner_user_id = id user sesi (query di bawah sudah begitu).
const MERCHANT_WITH_OWNER_SELECT = `
  SELECT m.*, u.name AS owner_name, u.email AS owner_email,
         u.phone AS owner_phone
    FROM tinulung_food_merchants m
    LEFT JOIN tinulung_users u ON u.id = m.owner_user_id`;

// Semua outlet milik satu akun merchant, terlama dulu (outlet pertama
// = outlet utama saat login).
export async function listMerchantsForOwner(ownerUserId) {
  const { rows } = await query(
    `${MERCHANT_WITH_OWNER_SELECT}
      WHERE m.owner_user_id = $1
      ORDER BY m.created_at ASC`,
    [ownerUserId],
  );
  return rows;
}

export async function getFirstMerchantForOwner(ownerUserId) {
  const rows = await listMerchantsForOwner(ownerUserId);
  return rows[0] ?? null;
}

// ---------- validasi pendaftaran ----------

function fieldError(key, code) {
  return { error: { key, code, status: 400 } };
}

function cleanText(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

// Telepon warung: nomor HP dinormalisasi E.164; nomor telepon rumah
// warung (mis. 0271-xxxx) diterima apa adanya selama bentuknya masuk
// akal — ini nomor tampil warung, bukan nomor login/OTP.
function cleanTelepon(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const mobile = normalizePhone(raw);
  if (mobile) return mobile;
  if (/^\+?[\d\s\-()]{6,30}$/.test(raw)) return raw;
  return undefined; // tidak valid
}

// Validasi + normalisasi isian pendaftaran merchant (multipart,
// semua nilai string). Mengembalikan { value } siap INSERT, atau
// { error: { key, code, status } } — key = kunci kamus srv.merchant.*
// yang diterjemahkan route lewat serverErr(lang, key).
// Foto divalidasi terpisah di route (validator foto order).
// Aturan Andrea (11 Des 2026): nama pemilik rekening pencairan
// WAJIB sama dengan nama identitas KTP pemilik; bila tidak sama,
// pendaftaran ditolak. Perbandingan dinormalisasi: huruf besar,
// spasi ganda dan tanda baca diabaikan ("Budi  Santoso" ==
// "BUDI SANTOSO"), tetapi nama yang berbeda tetap ditolak.
export function normalizeIdentityName(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function accountHolderMatchesKtp(ownerName, accountHolder) {
  const a = normalizeIdentityName(ownerName);
  const b = normalizeIdentityName(accountHolder);
  return a !== "" && a === b;
}

export function validateMerchantRegistration(input) {
  const ownerName = cleanText(input.owner_name, 100);
  if (!ownerName) return fieldError("srv.merchant.owner_name_required", "INVALID_BODY");

  const phone = normalizePhone(input.phone);
  if (!phone) return fieldError("srv.merchant.phone_invalid", "INVALID_PHONE");

  const email = cleanText(input.email, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fieldError("srv.merchant.email_invalid", "INVALID_EMAIL");
  }

  const password = String(input.password ?? "");
  const passwordConfirm = String(input.password_confirm ?? "");
  if (password.length < 8) {
    return fieldError("srv.merchant.password_too_short", "PASSWORD_TOO_SHORT");
  }
  if (password.length > 128) {
    return fieldError("srv.merchant.password_too_long", "PASSWORD_TOO_LONG");
  }
  if (password !== passwordConfirm) {
    return fieldError("srv.merchant.password_mismatch", "PASSWORD_MISMATCH");
  }

  const nama = cleanText(input.nama, 121);
  if (!nama) return fieldError("srv.merchant.name_required", "INVALID_BODY");
  if (nama.length > 120) return fieldError("srv.merchant.name_too_long", "INVALID_BODY");

  const alamat = cleanText(input.alamat, 500);
  if (!alamat) return fieldError("srv.merchant.address_required", "INVALID_BODY");

  const teleponRaw = String(input.telepon ?? "").trim();
  const telepon = teleponRaw ? cleanTelepon(teleponRaw) : phone;
  if (telepon === undefined) {
    return fieldError("srv.merchant.telepon_invalid", "INVALID_PHONE");
  }

  // Koordinat opsional, tapi harus sepasang dan masuk rentang bumi.
  const hasLat = String(input.latitude ?? "").trim() !== "";
  const hasLng = String(input.longitude ?? "").trim() !== "";
  let latitude = null;
  let longitude = null;
  if (hasLat || hasLng) {
    latitude = Number(input.latitude);
    longitude = Number(input.longitude);
    if (
      !hasLat ||
      !hasLng ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return fieldError("srv.merchant.location_invalid", "INVALID_LOCATION");
    }
  }

  const bankName = cleanText(input.bank_name, 100);
  if (!bankName) return fieldError("srv.merchant.bank_required", "INVALID_BODY");

  const accountNumber = String(input.account_number ?? "").replace(/[\s\-]/g, "");
  if (!/^\d{5,30}$/.test(accountNumber)) {
    return fieldError("srv.merchant.account_number_invalid", "INVALID_ACCOUNT");
  }

  const accountHolder = cleanText(input.account_holder, 100);
  if (!accountHolder) {
    return fieldError("srv.merchant.account_holder_required", "INVALID_BODY");
  }
  if (!accountHolderMatchesKtp(ownerName, accountHolder)) {
    return fieldError(
      "srv.merchant.account_holder_mismatch_ktp",
      "ACCOUNT_HOLDER_MISMATCH_KTP",
    );
  }

  return {
    value: {
      ownerName,
      phone,
      email,
      password,
      nama,
      alamat,
      telepon,
      latitude,
      longitude,
      bankName,
      accountNumber,
      accountHolder,
    },
  };
}

// ---------- Batch B: kelola warung (menu, jam, status) ----------

// Serialisasi menu (pemilik/admin/publik memakai bentuk yang sama;
// tidak ada data sensitif di menu). tersedia=false = habis,
// aktif=false = dinonaktifkan dari katalog.
export function serializeMenu(row) {
  if (!row) return null;
  return {
    id: row.id,
    merchant_id: row.merchant_id,
    nama: row.nama,
    harga: Number(row.harga),
    kategori: row.kategori ?? "",
    deskripsi: row.deskripsi ?? "",
    foto_url: row.foto_url ?? null,
    tersedia: row.tersedia !== false,
    aktif: row.aktif === true,
    urutan: Number(row.urutan ?? 0),
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

// Serialisasi merchant untuk pemilik/admin + status buka efektif +
// checklist syarat tampil + menu lengkapnya (Batch B). `menus` =
// baris menu mentah merchant ini (semua, termasuk nonaktif/habis).
export function serializeMerchantWithShop(row, menus = [], { admin = false, now = new Date(), accessRole = null } = {}) {
  return {
    ...serializeMerchant(row, { admin, accessRole }),
    status_efektif: statusEfektif(row, now, menus),
    checklist: syaratAktivasi(row, menus),
    menus: (menus || []).map(serializeMenu),
  };
}

// Semua menu untuk sekumpulan merchant, urut tampil pelanggan
// (kategori, urutan, nama). Mengembalikan Map merchant_id -> rows.
export async function listMenusByMerchantIds(merchantIds) {
  const byMerchant = new Map();
  if (!merchantIds || merchantIds.length === 0) return byMerchant;
  const { rows } = await query(
    `SELECT * FROM tinulung_food_menus
      WHERE merchant_id = ANY($1::uuid[])
      ORDER BY kategori ASC, urutan ASC, nama ASC`,
    [merchantIds],
  );
  for (const menu of rows) {
    if (!byMerchant.has(menu.merchant_id)) byMerchant.set(menu.merchant_id, []);
    byMerchant.get(menu.merchant_id).push(menu);
  }
  return byMerchant;
}

export async function listMenusForMerchant(merchantId) {
  const byMerchant = await listMenusByMerchantIds([merchantId]);
  return byMerchant.get(merchantId) || [];
}

// Satu outlet milik pemilik (anti-IDOR: owner_user_id WAJIB sama
// dengan user sesi). null = tidak ada / bukan miliknya — route
// menjawab 404 supaya keberadaan outlet orang lain tidak bocor.
export async function getOwnedMerchant(merchantId, ownerUserId) {
  if (!UUID_RE.test(String(merchantId ?? ""))) return null;
  const { rows } = await query(
    `${MERCHANT_WITH_OWNER_SELECT}
      WHERE m.id = $1 AND m.owner_user_id = $2 LIMIT 1`,
    [merchantId, ownerUserId],
  );
  return rows[0] ?? null;
}

// Menu + merchant pemiliknya (anti-IDOR untuk /me/menus/[id] dan
// foto menu). Mengembalikan { menu, merchant } atau null.
export async function getMenuWithMerchant(menuId) {
  if (!UUID_RE.test(String(menuId ?? ""))) return null;
  const { rows } = await query(
    `SELECT mn.*, m.owner_user_id AS merchant_owner_user_id,
            m.status AS merchant_status, m.aktif AS merchant_aktif,
            m.is_open AS merchant_is_open,
            m.jam_operasional AS merchant_jam_operasional,
            m.tutup_sementara_sampai AS merchant_tutup_sementara_sampai,
            m.foto_url AS merchant_foto_url
       FROM tinulung_food_menus mn
       JOIN tinulung_food_merchants m ON m.id = mn.merchant_id
      WHERE mn.id = $1 LIMIT 1`,
    [menuId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    menu: row,
    merchant: {
      id: row.merchant_id,
      owner_user_id: row.merchant_owner_user_id,
      status: row.merchant_status,
      aktif: row.merchant_aktif,
      is_open: row.merchant_is_open,
      jam_operasional: row.merchant_jam_operasional,
      tutup_sementara_sampai: row.merchant_tutup_sementara_sampai,
      foto_url: row.merchant_foto_url,
    },
  };
}

// ---------- validasi ubah outlet (PATCH /me) ----------

// Validasi isian PATCH outlet pemilik. Hanya field yang ADA di body
// yang diubah. Mengembalikan { value: { kolom: nilai } } siap
// UPDATE, atau { error: { key, code, status } }.
// `now` bisa disuntik untuk uji; tutup_sementara_sampai yang sudah
// lewat (<= now) ditolak 400 — sebelumnya diterima diam-diam dan
// warung langsung buka lagi tanpa merchant sadar (bug sisa B).
export function validateMerchantUpdate(body, { now = new Date() } = {}) {
  const value = {};
  const ada = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (ada("nama")) {
    const nama = cleanText(body.nama, 121);
    if (!nama) return fieldError("srv.merchant.name_required", "INVALID_BODY");
    if (nama.length > 120) return fieldError("srv.merchant.name_too_long", "INVALID_BODY");
    value.nama = nama;
  }
  if (ada("alamat")) {
    const alamat = cleanText(body.alamat, 500);
    if (!alamat) return fieldError("srv.merchant.address_required", "INVALID_BODY");
    value.alamat = alamat;
  }
  if (ada("telepon")) {
    if (body.telepon == null || String(body.telepon).trim() === "") {
      value.telepon = null;
    } else {
      const telepon = cleanTelepon(body.telepon);
      if (telepon === undefined) {
        return fieldError("srv.merchant.telepon_invalid", "INVALID_PHONE");
      }
      value.telepon = telepon;
    }
  }
  // Koordinat: sepasang, atau keduanya null untuk mengosongkan.
  if (ada("latitude") || ada("longitude")) {
    const latKosong = body.latitude == null || String(body.latitude).trim() === "";
    const lngKosong = body.longitude == null || String(body.longitude).trim() === "";
    if (latKosong && lngKosong) {
      value.latitude = null;
      value.longitude = null;
    } else {
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      if (
        latKosong ||
        lngKosong ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return fieldError("srv.merchant.location_invalid", "INVALID_LOCATION");
      }
      value.latitude = latitude;
      value.longitude = longitude;
    }
  }
  if (ada("is_open")) {
    if (typeof body.is_open !== "boolean") {
      return fieldError("srv.merchant.is_open_invalid", "INVALID_BODY");
    }
    value.is_open = body.is_open;
  }
  if (ada("jam_operasional")) {
    const check = validateJamOperasional(body.jam_operasional);
    if (!check.ok) {
      return fieldError("srv.merchant.jam_operasional_invalid", "INVALID_BODY");
    }
    // jsonb: kirim string JSON supaya pg tidak menebak tipe.
    value.jam_operasional =
      check.value == null ? null : JSON.stringify(check.value);
  }
  if (ada("tutup_sementara_sampai")) {
    if (body.tutup_sementara_sampai == null || body.tutup_sementara_sampai === "") {
      value.tutup_sementara_sampai = null;
    } else {
      const sampai = new Date(String(body.tutup_sementara_sampai));
      const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
      if (Number.isNaN(sampai.getTime()) || sampai.getTime() <= nowMs) {
        return fieldError("srv.merchant.tutup_sementara_invalid", "INVALID_BODY");
      }
      value.tutup_sementara_sampai = sampai.toISOString();
    }
  }
  if (ada("tutup_sementara_alasan")) {
    const alasan = cleanText(body.tutup_sementara_alasan, 200);
    value.tutup_sementara_alasan = alasan || null;
  }
  // Rekening pencairan: hanya pemilik yang sampai ke sini
  // (anti-IDOR di route); aturan sama seperti pendaftaran.
  if (ada("bank_name")) {
    const bankName = cleanText(body.bank_name, 100);
    if (!bankName) return fieldError("srv.merchant.bank_required", "INVALID_BODY");
    value.bank_name = bankName;
  }
  if (ada("account_number")) {
    const accountNumber = String(body.account_number ?? "").replace(/[\s\-]/g, "");
    if (!/^\d{5,30}$/.test(accountNumber)) {
      return fieldError("srv.merchant.account_number_invalid", "INVALID_ACCOUNT");
    }
    value.account_number = accountNumber;
  }
  if (ada("account_holder")) {
    const accountHolder = cleanText(body.account_holder, 100);
    if (!accountHolder) {
      return fieldError("srv.merchant.account_holder_required", "INVALID_BODY");
    }
    value.account_holder = accountHolder;
  }
  return { value };
}

// ---------- validasi menu (pemilik + admin) ----------

export const MENU_HARGA_MAKS = 100_000_000; // Rp100 jt — batas wajar menu warung

// Validasi isian menu. partial=false (tambah): nama + harga wajib.
// partial=true (ubah): hanya field yang ada. Mengembalikan
// { value: { kolom: nilai } } atau { error: { key, code, status } }.
export function validateMenuInput(body, { partial = false } = {}) {
  const value = {};
  const ada = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (!partial || ada("nama")) {
    const nama = cleanText(body.nama, 121);
    if (!nama) return fieldError("srv.food.menu_name_required", "INVALID_BODY");
    if (nama.length > 120) return fieldError("srv.food.menu_name_too_long", "INVALID_BODY");
    value.nama = nama;
  }
  if (!partial || ada("harga")) {
    const harga = Number(body.harga);
    if (
      body.harga == null ||
      body.harga === "" ||
      !Number.isFinite(harga) ||
      !Number.isInteger(harga) ||
      harga < 0 ||
      harga > MENU_HARGA_MAKS
    ) {
      return fieldError("srv.food.menu_price_invalid", "INVALID_BODY");
    }
    value.harga = harga;
  }
  if (ada("kategori")) value.kategori = cleanText(body.kategori, 60);
  if (ada("deskripsi")) {
    const deskripsi = String(body.deskripsi ?? "").trim();
    if (deskripsi.length > 1000) {
      return fieldError("srv.food.menu_deskripsi_too_long", "INVALID_BODY");
    }
    value.deskripsi = deskripsi;
  }
  if (ada("tersedia")) {
    if (typeof body.tersedia !== "boolean") {
      return fieldError("srv.food.menu_tersedia_invalid", "INVALID_BODY");
    }
    value.tersedia = body.tersedia;
  }
  if (ada("aktif")) {
    if (typeof body.aktif !== "boolean") {
      return fieldError("srv.food.menu_tersedia_invalid", "INVALID_BODY");
    }
    value.aktif = body.aktif;
  }
  if (ada("urutan")) {
    const urutan = Number(body.urutan);
    if (!Number.isInteger(urutan) || urutan < 0 || urutan > 9999) {
      return fieldError("srv.food.menu_urutan_invalid", "INVALID_BODY");
    }
    value.urutan = urutan;
  }
  return { value };
}

// ---------- foto menu (bytea, migrasi 035) ----------
// Pola sama seperti foto outlet di tinulung-doc-storage.js; disimpan
// di sini karena tabelnya milik Batch B. client = klien transaksi pg.

export async function saveMenuPhotoFile(client, { menuId, fileName, mimeType, buffer }) {
  const { rows } = await client.query(
    `INSERT INTO tinulung_food_menu_photo_files
       (menu_id, file_name, mime_type, file_size_bytes, data)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (menu_id) DO UPDATE SET
       file_name = EXCLUDED.file_name,
       mime_type = EXCLUDED.mime_type,
       file_size_bytes = EXCLUDED.file_size_bytes,
       data = EXCLUDED.data,
       created_at = now()
     RETURNING menu_id, file_name, mime_type, file_size_bytes, created_at`,
    [menuId, safeFileName(fileName), mimeType, buffer.length, buffer],
  );
  return rows[0];
}

export async function getMenuPhotoFile(menuId) {
  const { rows } = await query(
    `SELECT menu_id, file_name, mime_type, file_size_bytes, data, created_at
       FROM tinulung_food_menu_photo_files
      WHERE menu_id = $1 LIMIT 1`,
    [menuId],
  );
  return rows[0] ?? null;
}
