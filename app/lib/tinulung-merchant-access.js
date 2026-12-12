// Akses terpusat portal merchant (T Merchant Batch F Fase 1,
// 11 Des 2026): cabang (multi-outlet satu pemilik) + peran staf
// per outlet. SEMUA route /api/tinulung/merchants/me/* WAJIB lewat
// helper di sini — jangan lagi menyaring owner_user_id sendiri.
//
// Peran per outlet (urutan STAFF < MANAGER < OWNER):
//   OWNER   — tinulung_food_merchants.owner_user_id = user sesi.
//             Semua hak, termasuk saldo/pencairan/rekening/cabang/
//             kelola staf.
//   MANAGER — baris tinulung_merchant_staff ACTIVE role MANAGER.
//             Order, saklar, menu CRUD, jam, profil non-rekening,
//             promo, balas ulasan, laporan penjualan.
//   STAFF   — baris tinulung_merchant_staff ACTIVE role STAFF.
//             Hanya order lihat/terima/tolak/siap, saklar buka/tutup,
//             dan menu tersedia/habis.
// Saldo, pencairan, dan rekening WAJIB OWNER (endpoint fase lain —
// promo/ulasan/laporan — memakai requireMerchantPermission di sini).
//
// Kontrak untuk route (termasuk fase berikutnya):
//   const access = await requireMerchantAccess(auth.user, merchantId, "MANAGER", { lang });
//   if (access.error) return access.error;
//   // access.merchant = baris outlet, access.role = peran sesi di outlet itu
// merchantId boleh dari query (?merchant_id=) atau body; kosong/null
// = outlet pertama yang bisa diakses sesi (outlet milik sendiri
// didahulukan, terlama dulu — akun satu outlet tidak berubah).
// Anti-IDOR: outlet yang tidak ada ATAU tidak bisa diakses sesi
// sama-sama 404 (keberadaannya tidak bocor); outlet yang bisa
// diakses tapi peran kurang = 403 MERCHANT_ROLE_FORBIDDEN.
// Akses staf dibaca dari DB pada SETIAP request (tanpa cache sesi),
// jadi pencabutan oleh pemilik berlaku seketika.
//
// Semua fungsi DB menerima { queryFn } opsional (pola
// tinulung-merchant-payouts.js) supaya bisa diuji fake client di
// scripts/test-merchant-access.mjs tanpa DB produksi. Penanda
// /*ma:...*/ di SQL dipakai fake client itu.
import { fail, normalizePhone } from "./tinulung-helpers.js";
import { query } from "./tinulung-db.js";
import { serverErr } from "./i18n/server-errors.js";
import { UUID_RE } from "./tinulung-merchant.js";
import { validateJamOperasional } from "./tinulung-merchant-hours.js";

export const MERCHANT_ACCESS_ROLES = ["STAFF", "MANAGER", "OWNER"];
export const MERCHANT_STAFF_ROLES = ["MANAGER", "STAFF"];

const ROLE_RANK = { STAFF: 1, MANAGER: 2, OWNER: 3 };

export function isMerchantAccessRole(role) {
  return Object.prototype.hasOwnProperty.call(ROLE_RANK, role);
}

export function merchantRoleRank(role) {
  return ROLE_RANK[role] ?? 0;
}

// Peran sesi cukup untuk syarat minimum? (STAFF < MANAGER < OWNER)
export function merchantRoleAtLeast(role, minRole) {
  return (
    isMerchantAccessRole(role) &&
    isMerchantAccessRole(minRole) &&
    ROLE_RANK[role] >= ROLE_RANK[minRole]
  );
}

// Izin bernama -> peran minimum. Endpoint fase lain (promo, ulasan,
// laporan) WAJIB memakai nama izin di sini lewat
// requireMerchantPermission supaya aturan peran tetap satu tempat.
export const MERCHANT_PERMISSION_MIN_ROLE = {
  "orders.view": "STAFF",
  "orders.act": "STAFF",
  "shop.toggle": "STAFF", // saklar buka/tutup is_open
  "menu.availability": "STAFF", // tersedia/habis saja
  "menu.manage": "MANAGER", // tambah/ubah/hapus menu + foto menu
  "hours.manage": "MANAGER", // jam operasional + tutup sementara
  "profile.manage": "MANAGER", // profil warung non-rekening + foto outlet
  "promo.manage": "MANAGER",
  "reviews.view": "STAFF", // lihat ulasan outlet (Fase 3)
  "reviews.reply": "MANAGER", // balas ulasan (Fase 3)
  "reports.view": "MANAGER",
  "balance.view": "OWNER",
  "payouts.view": "OWNER",
  "bank.manage": "OWNER", // rekening pencairan
  "branches.manage": "OWNER",
  "staff.manage": "OWNER",
};

export function canMerchant(role, permission) {
  const minRole = MERCHANT_PERMISSION_MIN_ROLE[permission];
  return minRole ? merchantRoleAtLeast(role, minRole) : false;
}

// Outlet yang hanya-boleh-lihat: SUSPENDED (ditangguhkan) DAN
// REJECTED (pendaftaran ditolak) sama-sama dikunci untuk semua aksi
// ubah (order, profil/rekening, menu, promo, staf, balas ulasan).
// PENDING tetap boleh menyiapkan menu/profil/jam (belum tampil ke
// pelanggan, tapi persiapan diizinkan). Baca (GET) tidak dikunci.
export const MERCHANT_LOCKED_STATUSES = ["SUSPENDED", "REJECTED"];

export function isMerchantLocked(status) {
  return MERCHANT_LOCKED_STATUSES.includes(
    String(status ?? "").trim().toUpperCase(),
  );
}

// Response 403 siap return bila outlet terkunci, selain itu null.
// Kode = statusnya sendiri (SUSPENDED/REJECTED) supaya klien lama
// yang memeriksa code SUSPENDED tidak berubah perilakunya.
export function merchantLockedError(lang, status) {
  if (!isMerchantLocked(status)) return null;
  const code = String(status).trim().toUpperCase();
  return fail(
    serverErr(
      lang,
      code === "REJECTED"
        ? "srv.merchant.rejected_locked"
        : "srv.merchant.suspended_locked",
    ),
    403,
    code,
  );
}

// Peran minimum untuk PATCH /merchants/me berdasarkan field yang
// diubah: rekening = OWNER; hanya saklar is_open = STAFF; sisanya
// (nama/alamat/telepon/lokasi/jam/tutup sementara) = MANAGER.
const BANK_FIELDS = ["bank_name", "account_number", "account_holder"];
export function merchantUpdateMinRole(fieldKeys) {
  const keys = Array.isArray(fieldKeys) ? fieldKeys : [];
  if (keys.some((k) => BANK_FIELDS.includes(k))) return "OWNER";
  if (keys.length > 0 && keys.every((k) => k === "is_open")) return "STAFF";
  return "MANAGER";
}

// Peran minimum untuk PATCH menu: hanya tersedia/habis = STAFF,
// perubahan menu lain (nama/harga/aktif/urutan/dst.) = MANAGER.
export function menuUpdateMinRole(fieldKeys) {
  const keys = Array.isArray(fieldKeys) ? fieldKeys : [];
  if (keys.length > 0 && keys.every((k) => k === "tersedia")) return "STAFF";
  return "MANAGER";
}

function userIdOf(user) {
  if (!user) return null;
  return typeof user === "string" ? user : user.id ?? null;
}

// Baris outlet + peran sesi di outlet itu. access_role diturunkan di
// JS dari owner_user_id/staff_role supaya fake client uji cukup
// meniru baris mentahnya.
function withAccessRole(row, userId) {
  if (!row) return null;
  const role =
    row.owner_user_id && String(row.owner_user_id) === String(userId)
      ? "OWNER"
      : MERCHANT_STAFF_ROLES.includes(row.staff_role)
        ? row.staff_role
        : null;
  if (!role) return null;
  return { ...row, access_role: role };
}

const ACCESS_SELECT = `
  SELECT m.*, u.name AS owner_name, u.email AS owner_email,
         u.phone AS owner_phone,
         s.id AS staff_access_id, s.role AS staff_role
    FROM tinulung_food_merchants m
    LEFT JOIN tinulung_users u ON u.id = m.owner_user_id
    LEFT JOIN tinulung_merchant_staff s
      ON s.merchant_id = m.id AND s.user_id = $USER_PARAM
     AND s.status = 'ACTIVE'`;

// Semua outlet yang bisa diakses user sesi (milik sendiri sebagai
// OWNER + outlet tempat ia staf aktif), outlet milik sendiri
// didahulukan lalu terlama dulu — outlet pertama = outlet utama/
// bawaan, sama seperti perilaku sebelum Batch F untuk pemilik.
// Tiap baris membawa access_role + staff_access_id (null untuk OWNER).
export async function listAccessibleMerchants(user, { queryFn = query } = {}) {
  const userId = userIdOf(user);
  if (!userId) return [];
  const { rows } = await queryFn(
    `/*ma:list*/ ${ACCESS_SELECT.replace("$USER_PARAM", "$1")}
      WHERE m.owner_user_id = $1 OR s.id IS NOT NULL
      ORDER BY (m.owner_user_id = $1) DESC, m.created_at ASC`,
    [userId],
  );
  return rows.map((row) => withAccessRole(row, userId)).filter(Boolean);
}

export async function getFirstAccessibleMerchant(user, opts = {}) {
  const rows = await listAccessibleMerchants(user, opts);
  return rows[0] ?? null;
}

// Satu outlet bila user sesi punya akses (peran apa pun), selain itu
// null — outlet tidak ada dan outlet orang lain tidak bisa
// dibedakan pemanggil (anti-IDOR). Mengembalikan baris outlet +
// access_role, atau null.
export async function resolveMerchantAccess(user, merchantId, { queryFn = query } = {}) {
  const userId = userIdOf(user);
  if (!userId || !UUID_RE.test(String(merchantId ?? ""))) return null;
  const { rows } = await queryFn(
    `/*ma:resolve*/ ${ACCESS_SELECT.replace("$USER_PARAM", "$2")}
      WHERE m.id = $1 AND (m.owner_user_id = $2 OR s.id IS NOT NULL)
      LIMIT 1`,
    [merchantId, userId],
  );
  return withAccessRole(rows[0] ?? null, userId);
}

function accessError(lang, status, code, key) {
  return { error: fail(serverErr(lang, key), status, code), status, code };
}

// Gerbang utama route merchant. merchantId kosong = outlet pertama
// yang bisa diakses. Hasil sukses: { merchant, role } (merchant =
// baris outlet termasuk access_role). Gagal: { error, status, code }
// dengan error = Response siap return dari route.
export async function requireMerchantAccess(
  user,
  merchantId,
  minRole = "STAFF",
  { queryFn = query, lang = "id" } = {},
) {
  const wanted = String(merchantId ?? "").trim();
  const merchant = wanted
    ? await resolveMerchantAccess(user, wanted, { queryFn })
    : await getFirstAccessibleMerchant(user, { queryFn });
  if (!merchant) {
    return accessError(lang, 404, "NOT_FOUND", "srv.merchant.not_found");
  }
  if (!merchantRoleAtLeast(merchant.access_role, minRole)) {
    return accessError(lang, 403, "MERCHANT_ROLE_FORBIDDEN", "srv.merchant.role_forbidden");
  }
  return { merchant, role: merchant.access_role };
}

// Sama seperti requireMerchantAccess tapi syaratnya nama izin
// (MERCHANT_PERMISSION_MIN_ROLE) — pakai ini di endpoint baru.
export async function requireMerchantPermission(user, merchantId, permission, opts = {}) {
  const minRole = MERCHANT_PERMISSION_MIN_ROLE[permission];
  if (!minRole) {
    return accessError(opts.lang || "id", 403, "MERCHANT_ROLE_FORBIDDEN", "srv.merchant.role_forbidden");
  }
  return requireMerchantAccess(user, merchantId, minRole, opts);
}

// ---------- staf per outlet (kelola: khusus OWNER) ----------

export function serializeMerchantStaff(row) {
  if (!row) return null;
  return {
    id: row.id,
    merchant_id: row.merchant_id,
    user_id: row.user_id,
    name: row.user_name ?? row.name ?? null,
    phone: row.user_phone ?? row.phone ?? null,
    email: row.user_email ?? row.email ?? null,
    role: row.role,
    status: row.status,
    invited_by: row.invited_by ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
    revoked_at: row.revoked_at ?? null,
  };
}

const STAFF_SELECT = `
  SELECT s.*, u.name AS user_name, u.phone AS user_phone,
         u.email AS user_email, u.role AS user_role,
         m.owner_user_id AS merchant_owner_user_id,
         m.nama AS merchant_nama, m.status AS merchant_status
    FROM tinulung_merchant_staff s
    JOIN tinulung_users u ON u.id = s.user_id
    JOIN tinulung_food_merchants m ON m.id = s.merchant_id`;

// Staf aktif satu outlet, terlama dulu (daftar kelola pemilik).
export async function listMerchantStaff(merchantId, { queryFn = query } = {}) {
  if (!UUID_RE.test(String(merchantId ?? ""))) return [];
  const { rows } = await queryFn(
    `/*ma:staff-list*/ ${STAFF_SELECT}
      WHERE s.merchant_id = $1 AND s.status = 'ACTIVE'
      ORDER BY s.created_at ASC`,
    [merchantId],
  );
  return rows;
}

// Satu baris akses staf (untuk ubah peran/cabut) + pemilik outletnya
// supaya route bisa memeriksa sesi = OWNER outlet itu.
export async function getMerchantStaffById(staffId, { queryFn = query } = {}) {
  if (!UUID_RE.test(String(staffId ?? ""))) return null;
  const { rows } = await queryFn(
    `/*ma:staff-by-id*/ ${STAFF_SELECT} WHERE s.id = $1 LIMIT 1`,
    [staffId],
  );
  return rows[0] ?? null;
}

// Beri/ubah akses aktif (undangan ulang orang yang sudah staf aktif
// = peran diperbarui, bukan baris dobel — indeks unik parsial 039).
export async function grantMerchantStaffAccess(
  { merchantId, userId, role, invitedBy },
  { queryFn = query } = {},
) {
  const { rows } = await queryFn(
    `/*ma:staff-grant*/ INSERT INTO tinulung_merchant_staff
       (merchant_id, user_id, role, status, invited_by)
     VALUES ($1, $2, $3, 'ACTIVE', $4)
     ON CONFLICT (merchant_id, user_id) WHERE status = 'ACTIVE'
     DO UPDATE SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by
     RETURNING *`,
    [merchantId, userId, role, invitedBy ?? null],
  );
  return rows[0] ?? null;
}

export async function updateMerchantStaffRole(staffId, role, { queryFn = query } = {}) {
  const { rows } = await queryFn(
    `/*ma:staff-role*/ UPDATE tinulung_merchant_staff
        SET role = $2
      WHERE id = $1 AND status = 'ACTIVE'
      RETURNING *`,
    [staffId, role],
  );
  return rows[0] ?? null;
}

// Cabut akses: status REVOKED (baris dipertahankan). Karena akses
// dicek ke tabel tiap request, request berikutnya staf itu langsung
// ditolak. null = baris tidak ada / sudah dicabut.
export async function revokeMerchantStaffAccess(staffId, revokedBy, { queryFn = query } = {}) {
  const { rows } = await queryFn(
    `/*ma:staff-revoke*/ UPDATE tinulung_merchant_staff
        SET status = 'REVOKED', revoked_at = now(), revoked_by = $2
      WHERE id = $1 AND status = 'ACTIVE'
      RETURNING *`,
    [staffId, revokedBy ?? null],
  );
  return rows[0] ?? null;
}

// ---------- undangan staf pending (persetujuan pemilik nomor) ----------
//
// Desain (perbaikan bug 5): undangan TIDAK membuat akun dan TIDAK
// memberi akses seketika. Pemilik membuat baris undangan PENDING
// untuk nomor HP (tinulung_merchant_staff_invitations, migrasi 048);
// akses baru aktif setelah pemilik nomor menerima undangan dengan
// membuktikan kepemilikan nomor lewat OTP WhatsApp (endpoint terima
// undangan). Akun MERCHANT baru hanya dibuat pada saat penerimaan
// itu (dengan nama yang diisi penerima sendiri). Respons undang
// seragam untuk semua keadaan nomor (belum terdaftar / merchant /
// pelanggan / driver / pemilik sendiri / sudah staf) supaya tidak
// bisa dipakai mengintip peran/nama/email pemilik nomor.
export const STAFF_INVITE_EXPIRY_DAYS = 7;
// Batas anti-spam per outlet: maks undangan pending bersamaan dan
// maks undangan dibuat per 24 jam (termasuk yang sudah diterima/
// dicabut/kedaluwarsa, supaya cabut-buat ulang tidak menghindar).
export const STAFF_INVITE_MAX_PENDING = 20;
export const STAFF_INVITE_MAX_PER_DAY = 20;

export function staffInviteLimitReached({ pendingCount, createdLastDay }) {
  return (
    Number(pendingCount ?? 0) >= STAFF_INVITE_MAX_PENDING ||
    Number(createdLastDay ?? 0) >= STAFF_INVITE_MAX_PER_DAY
  );
}

// Validasi undangan staf { phone, role }. Nama TIDAK diminta dari
// pengundang lagi: nama akun diisi penerima saat menerima undangan.
export function validateStaffInvite(body) {
  const phone = normalizePhone(body?.phone);
  if (!phone) {
    return { error: { key: "srv.merchant.phone_invalid", code: "INVALID_PHONE", status: 400 } };
  }
  const role = String(body?.role ?? "").trim().toUpperCase();
  if (!MERCHANT_STAFF_ROLES.includes(role)) {
    return { error: { key: "srv.merchant.staff_role_invalid", code: "INVALID_ROLE", status: 400 } };
  }
  return { value: { phone, role } };
}

// Keputusan saat undangan DITERIMA (sesudah OTP terbukti), bukan
// saat diundang: tidak ada akun -> "create" (akun MERCHANT baru
// dengan persetujuan pemilik nomor), akun MERCHANT -> "grant",
// peran lain -> "conflict" (satu nomor satu peran; ditolak generik
// ke penerima yang sudah membuktikan nomornya).
export function staffInviteDecision(existingUser) {
  if (!existingUser) return "create";
  return existingUser.role === "MERCHANT" ? "grant" : "conflict";
}

// Serialisasi undangan untuk pemilik: hanya data yang ia kirim
// sendiri (nomor + peran) + status/kedaluwarsa. TIDAK PERNAH nama/
// email akun pemilik nomor (anti-enumerasi).
export function serializeStaffInvitation(row) {
  if (!row) return null;
  return {
    id: row.id,
    merchant_id: row.merchant_id,
    phone: row.phone,
    role: row.role,
    status: row.status,
    expires_at: row.expires_at ?? null,
    created_at: row.created_at ?? null,
  };
}

// Undangan pending yang belum kedaluwarsa untuk satu outlet.
export async function listPendingStaffInvitations(merchantId, { queryFn = query } = {}) {
  if (!UUID_RE.test(String(merchantId ?? ""))) return [];
  const { rows } = await queryFn(
    `/*ma:invite-list*/ SELECT * FROM tinulung_merchant_staff_invitations
      WHERE merchant_id = $1 AND status = 'PENDING' AND expires_at > now()
      ORDER BY created_at ASC`,
    [merchantId],
  );
  return rows;
}

// ---------- cabang baru (khusus OWNER outlet APPROVED) ----------

function cleanText(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function truthy(value) {
  return value === true || value === "true" || value === "1" || value === 1;
}

function fieldError(key, code) {
  return { error: { key, code, status: 400 } };
}

// Validasi isian cabang baru (multipart string atau JSON).
// Rekening: copy_bank=true menyalin rekening outlet induk, selain
// itu bank_name/account_number/account_holder wajib lengkap (aturan
// sama seperti pendaftaran). Jam: copy_hours=true menyalin
// jam_operasional induk; jam_operasional (objek/string JSON) boleh
// dikirim sendiri; kosong = belum diatur (checklist belum lengkap).
// parent_merchant_id opsional = outlet induk pilihan pemilik;
// kosong = outlet APPROVED pertama miliknya (dipilih route).
export function validateBranchInput(input) {
  const nama = cleanText(input?.nama, 121);
  if (!nama) return fieldError("srv.merchant.name_required", "INVALID_BODY");
  if (nama.length > 120) return fieldError("srv.merchant.name_too_long", "INVALID_BODY");

  const alamat = cleanText(input?.alamat, 500);
  if (!alamat) return fieldError("srv.merchant.address_required", "INVALID_BODY");

  let telepon = null;
  const teleponRaw = String(input?.telepon ?? "").trim();
  if (teleponRaw) {
    telepon = normalizePhone(teleponRaw);
    if (!telepon && /^\+?[\d\s\-()]{6,30}$/.test(teleponRaw)) telepon = teleponRaw;
    if (!telepon) return fieldError("srv.merchant.telepon_invalid", "INVALID_PHONE");
  }

  const hasLat = String(input?.latitude ?? "").trim() !== "";
  const hasLng = String(input?.longitude ?? "").trim() !== "";
  let latitude = null;
  let longitude = null;
  if (hasLat || hasLng) {
    latitude = Number(input.latitude);
    longitude = Number(input.longitude);
    if (
      !hasLat || !hasLng ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
    ) {
      return fieldError("srv.merchant.location_invalid", "INVALID_LOCATION");
    }
  }

  const copyBank = truthy(input?.copy_bank);
  let bankName = null;
  let accountNumber = null;
  let accountHolder = null;
  if (!copyBank) {
    bankName = cleanText(input?.bank_name, 100);
    if (!bankName) return fieldError("srv.merchant.bank_required", "INVALID_BODY");
    accountNumber = String(input?.account_number ?? "").replace(/[\s\-]/g, "");
    if (!/^\d{5,30}$/.test(accountNumber)) {
      return fieldError("srv.merchant.account_number_invalid", "INVALID_ACCOUNT");
    }
    accountHolder = cleanText(input?.account_holder, 100);
    if (!accountHolder) {
      return fieldError("srv.merchant.account_holder_required", "INVALID_BODY");
    }
  }

  const copyHours = truthy(input?.copy_hours);
  let jamOperasional = null;
  if (!copyHours && input?.jam_operasional != null && input.jam_operasional !== "") {
    let parsed = input.jam_operasional;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        return fieldError("srv.merchant.jam_operasional_invalid", "INVALID_BODY");
      }
    }
    const check = validateJamOperasional(parsed);
    if (!check.ok) {
      return fieldError("srv.merchant.jam_operasional_invalid", "INVALID_BODY");
    }
    jamOperasional = check.value;
  }

  const parentMerchantId = String(input?.parent_merchant_id ?? "").trim() || null;
  if (parentMerchantId && !UUID_RE.test(parentMerchantId)) {
    return fieldError("srv.merchant.not_found", "NOT_FOUND");
  }

  return {
    value: {
      nama,
      alamat,
      telepon,
      latitude,
      longitude,
      copyBank,
      bankName,
      accountNumber,
      accountHolder,
      copyHours,
      jamOperasional,
      parentMerchantId,
    },
  };
}
