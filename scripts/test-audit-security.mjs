// Uji klaster keamanan/dokumen audit T Driver 2, 3, 10, 11, 12 — tanpa DB.
// Jalankan: node scripts/test-audit-security.mjs
import { readFileSync } from "node:fs";
delete process.env.DATABASE_URL;

const {
  validateDocExpiry,
  docExpiryState,
  docRequiresExpiry,
  jakartaToday,
  DOC_EXPIRY_ELIGIBLE_SQL,
} = await import("../app/lib/tinulung-doc-expiry.js");
const { isRegistrationProofToken, registrationProofTokenHash } =
  await import("../app/lib/tinulung-otp.js");
const { driverDict } = await import("../app/lib/i18n/driver.js");
const { serverErrorDict } = await import("../app/lib/i18n/server-errors.js");
const { adminDict } = await import("../app/lib/i18n/admin.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---- 2. token bukti pendaftaran ----
const token = "A".repeat(43);
cek("token 43 char base64url sah", isRegistrationProofToken(token), true);
cek("token kosong ditolak", isRegistrationProofToken(""), false);
cek("token pendek ditolak", isRegistrationProofToken("abc"), false);
cek("hash token deterministik 64 hex", /^[0-9a-f]{64}$/.test(registrationProofTokenHash(token)), true);
cek("hash token beda untuk token beda",
  registrationProofTokenHash(token) !== registrationProofTokenHash("B".repeat(43)), true);
const otpLib = read("app/lib/tinulung-otp.js");
cek("verify REGISTRATION menerbitkan token acak 32 byte",
  otpLib.includes('crypto.randomBytes(32).toString("base64url")'), true);
cek("konsumsi atomik terikat nomor+purpose+belum dipakai+belum kedaluwarsa",
  otpLib.includes("proof_consumed_at IS NULL") &&
  otpLib.includes("purpose = 'REGISTRATION'") &&
  otpLib.includes("expires_at > now()"), true);
const driversRoute = read("app/api/tinulung/drivers/route.js");
cek("POST /drivers wajib registration_token",
  driversRoute.includes("isRegistrationProofToken(registrationToken)"), true);
cek("konsumsi token dalam transaksi pembuatan driver",
  driversRoute.includes("withTransaction") &&
  driversRoute.includes("consumeRegistrationProof(client"), true);
cek("POST /drivers tidak lagi memakai bukti nomor saja",
  driversRoute.includes("hasRecentVerifiedOtp"), false);
const daftar = read("app/driver/daftar/page.jsx");
cek("formulir daftar mengirim registration_token",
  daftar.includes("registration_token: registrationToken"), true);
const migration = read("db/migrations/052_tinulung_audit_security_docs.sql");
cek("migrasi 052 kolom hash token + tenggang 30 hari",
  migration.includes("proof_token_hash") &&
  migration.includes("expiry_grace_until") &&
  migration.includes("CURRENT_DATE + 30"), true);

// ---- 3. sinyal perangkat di PATCH profil ----
cek("PATCH profil mengizinkan-mengabaikan device_id/device_fingerprint",
  driversRoute.includes('"device_id", "device_fingerprint"'), true);
const { buildApiBody } = await import("../app/lib/tinulung-api.js");
const clientBody = buildApiBody("PATCH",
  { email: "baru@email.com", email_otp_code: "123456" },
  { device_id: "dev-1", device_fingerprint: "fp-1" });
cek("body PATCH klien membawa sinyal perangkat + field profil",
  Object.keys(clientBody).sort(),
  ["device_fingerprint", "device_id", "email", "email_otp_code"]);
const allowedBlock = /const ALLOWED = new Set\(\[([\s\S]*?)\]\);/.exec(driversRoute)[1];
cek("semua kunci body klien diterima server PATCH profil",
  Object.keys(clientBody).every((k) => allowedBlock.includes(`"${k}"`)), true);
const apiClient = read("app/lib/tinulung-api.js");
cek("apiFetch memang menyisipkan sinyal perangkat (sumber bug 3)",
  apiClient.includes("getDeviceSignals()"), true);
cek("field profil lain tetap ditolak",
  driversRoute.includes("srv.driver.edit_not_allowed"), true);

// ---- 10. bukti nomor lama + notifikasi + cabut sesi lain ----
const profileLib = read("app/lib/tinulung-driver-profile.js");
cek("ganti nomor wajib OTP nomor lama ATAU kata sandi",
  profileLib.includes("OLD_PHONE_PROOF_REQUIRED") &&
  profileLib.includes("verifyOtp(driver.phone, oldCode"), true);
cek("sesi lain dicabut, sesi sekarang dipertahankan",
  profileLib.includes("revokeOtherSessions") &&
  profileLib.includes("id <> $2"), true);
cek("notifikasi kontak lama jujur (email + WA teks)",
  profileLib.includes("notifyOldContact") &&
  profileLib.includes("old_contact_notified"), true);
cek("cabut sesi di ganti nomor/email/kata sandi (3 pemanggil)",
  (profileLib.match(/revokeOtherSessions\(/g) || []).length >= 4, true);
const phoneOtpRoute = read("app/api/tinulung/drivers/me/phone-otp/route.js");
cek("route phone-otp bisa kirim kode ke nomor lama",
  phoneOtpRoute.includes('body.target === "old"'), true);
const dashboard = read("app/driver/dashboard/page.jsx");
cek("UI Edit Profil punya kode nomor lama + kata sandi",
  dashboard.includes("phone_old_otp_code") &&
  dashboard.includes("requestEditPhoneOldCode"), true);

// ---- 11. masa berlaku SIM/STNK ----
const now = new Date("2026-12-12T05:00:00Z"); // 12:00 WIB
cek("hari ini WIB", jakartaToday(now), "2026-12-12");
cek("SIM wajib tanggal", validateDocExpiry("SIM", "", { now }).code, "EXPIRY_REQUIRED");
cek("STNK wajib tanggal", validateDocExpiry("STNK", null, { now }).code, "EXPIRY_REQUIRED");
cek("KTP boleh tanpa tanggal", validateDocExpiry("KTP", "", { now }), { ok: true, expiresAt: null });
cek("tanggal lampau ditolak", validateDocExpiry("SIM", "2026-12-11", { now }).code, "EXPIRY_PAST");
cek("tanggal hari ini diterima (inklusif)",
  validateDocExpiry("SIM", "2026-12-12", { now }), { ok: true, expiresAt: "2026-12-12" });
cek("tanggal ngawur ditolak", validateDocExpiry("SIM", "2026-02-30", { now }).code, "EXPIRY_INVALID");
cek("SIM/STNK saja yang wajib", [docRequiresExpiry("SIM"), docRequiresExpiry("STNK"), docRequiresExpiry("KTP")], [true, true, false]);
cek("dokumen lewat masa berlaku tidak layak",
  docExpiryState({ doc_type: "SIM", expires_at: "2026-12-01" }, { now }).eligible, false);
cek("dokumen 10 hari lagi layak + pengingat",
  docExpiryState({ doc_type: "STNK", expires_at: "2026-12-22" }, { now }).state, "expiring");
cek("dokumen lama NULL dalam tenggang tetap layak (TL-0001 tidak mati)",
  docExpiryState({ doc_type: "SIM", expires_at: null, expiry_grace_until: "2027-01-11" }, { now }),
  { state: "missing", eligible: true, daysLeft: null, expiresAt: null, graceUntil: "2027-01-11" });
cek("dokumen lama NULL sesudah tenggang tidak layak",
  docExpiryState({ doc_type: "SIM", expires_at: null, expiry_grace_until: "2026-12-01" }, { now }).eligible, false);
cek("SQL dispatch/accept memakai tenggang + inklusif hari ini WIB",
  DOC_EXPIRY_ELIGIBLE_SQL.includes("expiry_grace_until") &&
  DOC_EXPIRY_ELIGIBLE_SQL.includes("Asia/Jakarta"), true);
const docsRoute = read("app/api/tinulung/drivers/[id]/documents/route.js");
cek("unggah menegakkan masa berlaku", docsRoute.includes("validateDocExpiry(docType"), true);
const reviewRoute = read("app/api/tinulung/admin/drivers/[id]/documents/[docId]/review/route.js");
cek("review admin menegakkan masa berlaku saat APPROVED",
  reviewRoute.includes("validateDocExpiry(current.doc_type"), true);
cek("dispatch memakai SQL kelayakan bersama",
  read("app/lib/tinulung-dispatch.js").includes("DOC_EXPIRY_ELIGIBLE_SQL"), true);
cek("accept memakai SQL kelayakan bersama",
  read("app/api/tinulung/dispatch/[attemptId]/respond/route.js").includes("DOC_EXPIRY_ELIGIBLE_SQL"), true);
const dokumenUi = read("app/driver/dokumen/page.jsx");
cek("UI Dokumen input tanggal + pengingat",
  dokumenUi.includes('type="date"') && dokumenUi.includes("docExpiryState"), true);
cek("UI Akun pengingat masa berlaku", dashboard.includes("docExpiryState(doc)"), true);

// ---- 12. JSON file_url dimatikan untuk driver ----
cek("JSON file_url ditolak untuk non-admin",
  docsRoute.includes('authz.role !== "ADMIN"') &&
  docsRoute.includes("DOC_FILE_UPLOAD_REQUIRED"), true);
cek("admin tetap lihat file lama (GET admin + file_url lama)",
  read("app/api/tinulung/admin/drivers/[id]/documents/route.js").includes("serializeDriverDocument"), true);

// ---- i18n paritas ----
for (const [nama, dict] of [["driver", driverDict], ["server-errors", serverErrorDict], ["admin", adminDict]]) {
  const id = Object.keys(dict.id);
  const en = Object.keys(dict.en);
  cek(`i18n ${nama} paritas id/en (${id.length} kunci)`,
    [id.filter((k) => !en.includes(k)), en.filter((k) => !id.includes(k))], [[], []]);
}
for (const key of ["srv.driver.expires_required", "srv.driver.expires_past", "srv.driver.doc_file_upload_required", "srv.driver.old_phone_proof_required"]) {
  cek(`i18n ${key} id+en`, Boolean(serverErrorDict.id[key] && serverErrorDict.en[key]), true);
}

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
