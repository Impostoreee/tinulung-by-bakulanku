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

export const MERCHANT_STATUSES = ["PENDING", "APPROVED", "REJECTED", "SUSPENDED"];
export const DEFAULT_COMMISSION_PERCENT = 10;

export function merchantPhotoUrl(merchantId) {
  return `/api/tinulung/food/merchants/${merchantId}/photo`;
}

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
export function serializeMerchant(row, { admin = false } = {}) {
  if (!row) return null;
  const out = {
    id: row.id,
    owner_user_id: row.owner_user_id ?? null,
    nama: row.nama ?? null,
    alamat: row.alamat ?? "",
    telepon: row.telepon ?? null,
    foto_url: row.foto_url ?? null,
    latitude: numberOrNull(row.latitude),
    longitude: numberOrNull(row.longitude),
    jam_buka: row.jam_buka ?? "",
    jam_tutup: row.jam_tutup ?? "",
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
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
    owner_name: row.owner_name ?? null,
    owner_email: row.owner_email ?? null,
    owner_phone: row.owner_phone ?? null,
  };
  if (admin) out.account_number = row.account_number ?? null;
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
