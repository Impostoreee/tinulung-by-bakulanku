// Uji perbaikan bug T-Merchant jalur C (12 Des 2026):
// 10 unggah foto (ukuran/otorisasi sebelum buffer penuh, OTP
//    sebelum foto di pendaftaran), 11 OTP pendaftaran sekali-pakai
//    + batas IP kirim, 12 antrean order >100 (offset/limit/total/
//    penanda), 15 katalog publik food (limit + tanpa telepon).
// Logika murni diuji langsung; pengkabelan rute diperiksa dari
// sumbernya (urutan cek di dalam route tidak bisa diuji tanpa DB).
// Jalankan: node scripts/test-merchant-bug-c.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  declaredBodyTooLarge,
  validateMerchantPhotoFile,
  MAX_DOCUMENT_FILE_BYTES,
  MAX_PHOTO_UPLOAD_BODY_BYTES,
} from "../app/lib/tinulung-doc-storage.js";
import { offsetLimit, offsetPageMeta } from "../app/lib/tinulung-helpers.js";
import {
  RATE_LIMIT_POLICIES,
  lockMinutesFor,
} from "../app/lib/tinulung-auth-rate-limit.js";
import { OTP_VERIFIED_WINDOW_MINUTES } from "../app/lib/tinulung-otp.js";
import { merchantDict } from "../app/lib/i18n/merchant.js";

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`OK   ${name}`);
}
const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const headers = (len) => ({
  get: (name) => (name === "content-length" ? len : null),
});

// --- 10: ukuran sebelum buffer -----------------------------------
ok("Content-Length di atas batas body foto ditolak sebelum parse", () => {
  assert.equal(declaredBodyTooLarge(headers(String(MAX_PHOTO_UPLOAD_BODY_BYTES + 1))), true);
  assert.equal(declaredBodyTooLarge(headers(String(MAX_PHOTO_UPLOAD_BODY_BYTES))), false);
  assert.equal(declaredBodyTooLarge(headers(String(MAX_DOCUMENT_FILE_BYTES))), false);
});

ok("Content-Length hilang/tidak sah tidak menolak (chunked tetap jalan)", () => {
  assert.equal(declaredBodyTooLarge(headers(null)), false);
  assert.equal(declaredBodyTooLarge(headers("")), false);
  assert.equal(declaredBodyTooLarge(headers("bukan-angka")), false);
  assert.equal(declaredBodyTooLarge(null), false);
});

ok("metadata foto terlalu besar ketahuan tanpa membaca isi", () => {
  const check = validateMerchantPhotoFile({
    fileName: "warung.jpg",
    mimeType: "image/jpeg",
    sizeBytes: MAX_DOCUMENT_FILE_BYTES + 1,
    buffer: null,
  });
  assert.equal(check.ok, false);
  assert.equal(check.code, "PHOTO_TOO_BIG");
  const fine = validateMerchantPhotoFile({
    fileName: "warung.jpg",
    mimeType: "image/jpeg",
    sizeBytes: 1024,
    buffer: null,
  });
  assert.equal(fine.ok, true);
});

ok("register: OTP dicek sebelum foto dibaca, consume diklaim di transaksi", () => {
  const s = src("app/api/tinulung/merchants/register/route.js");
  assert.ok(s.indexOf("declaredBodyTooLarge") < s.indexOf("request.formData()"));
  assert.ok(s.indexOf("hasRecentVerifiedOtp") < s.indexOf("foto.arrayBuffer()"));
  assert.ok(s.indexOf("consumeVerifiedOtp(v.phone") > s.indexOf("withTransaction"));
  assert.ok(s.includes("consumed === 0"));
});

ok("foto outlet/cabang/menu: otorisasi sebelum arrayBuffer", () => {
  const photo = src("app/api/tinulung/merchants/me/photo/route.js");
  assert.ok(photo.indexOf("declaredBodyTooLarge") < photo.indexOf("request.formData()"));
  assert.ok(photo.indexOf("requireMerchantPermission") < photo.indexOf("foto.arrayBuffer()"));
  const branches = src("app/api/tinulung/merchants/me/branches/route.js");
  assert.ok(branches.indexOf("declaredBodyTooLarge") < branches.indexOf("request.formData()"));
  assert.ok(branches.indexOf("requireMerchantPermission") < branches.indexOf("foto.arrayBuffer()"));
  const menu = src("app/api/tinulung/food/menus/[id]/photo/route.js");
  assert.ok(menu.indexOf("declaredBodyTooLarge") < menu.indexOf("request.formData()"));
  assert.ok(menu.indexOf("merchantRoleAtLeast") < menu.indexOf("foto.arrayBuffer()"));
});

// --- 11: OTP sekali-pakai + batas IP ------------------------------
ok("jendela bukti OTP terverifikasi 10 menit", () => {
  assert.equal(OTP_VERIFIED_WINDOW_MINUTES, 10);
});

ok("hasRecent + consume menegakkan expires_at (consume sungguhan)", () => {
  const s = src("app/lib/tinulung-otp.js");
  const hasRecent = s.slice(s.indexOf("export async function hasRecentVerifiedOtp"));
  assert.ok(hasRecent.slice(0, 900).includes("expires_at > now()"));
  const consume = s.slice(s.indexOf("export async function consumeVerifiedOtp"));
  assert.ok(consume.slice(0, 700).includes("expires_at > now()"));
  // Verify menggeser expires_at ke akhir jendela bukti.
  assert.ok(s.includes("expires_at = now() + ($2 || ' minutes')::interval"));
});

ok("kebijakan batas IP kirim OTP: 30/jendela -> kunci 60 menit", () => {
  const policy = RATE_LIMIT_POLICIES["otp-send"];
  assert.ok(policy);
  assert.equal(policy.account, null);
  assert.equal(lockMinutesFor(29, policy.ip), 0);
  assert.equal(lockMinutesFor(30, policy.ip), 60);
  assert.equal(lockMinutesFor(100, policy.ip), 60);
});

ok("batas IP OTP terpusat di requestOtp, rute meneruskan IP (audit 9)", () => {
  // Sejak audit 9 pemeriksaan + pencatatan batas IP ada di
  // requestOtp (semua purpose, satu ember 'otp-send'); rute
  // pendaftaran + login cukup meneruskan clientIp dan TIDAK
  // memeriksa/mencatat sendiri (jatah tidak terhitung dua kali).
  const otp = src("app/lib/tinulung-otp.js");
  const req = otp.slice(otp.indexOf("export async function requestOtp"));
  assert.ok(req.indexOf("checkOtpSendRateLimit") < req.indexOf("recordOtpSendAttempt"));
  assert.ok(req.indexOf("recordOtpSendAttempt") < req.indexOf("sendOtp"));
  for (const route of [
    "app/api/tinulung/auth/otp/registration/request/route.js",
    "app/api/tinulung/auth/otp/request/route.js",
  ]) {
    const s = src(route);
    assert.ok(s.includes("clientIp(request)"), route);
    assert.ok(!s.includes("recordOtpSendAttempt"), route);
  }
});

// --- 12 + 15: offset/limit/total/penanda --------------------------
ok("offsetLimit: bawaan, jepit maks, nilai rusak, prefix bagian", () => {
  const q = (str) => new URLSearchParams(str);
  assert.deepEqual(offsetLimit(q("")), { offset: 0, limit: 100 });
  assert.deepEqual(offsetLimit(q("limit=500&offset=20")), { offset: 20, limit: 100 });
  assert.deepEqual(offsetLimit(q("limit=0&offset=-5")), { offset: 0, limit: 1 });
  assert.deepEqual(offsetLimit(q("limit=abc&offset=xyz")), { offset: 0, limit: 100 });
  assert.deepEqual(
    offsetLimit(q("limit=50&pending_limit=300&pending_offset=100"), {
      prefix: "pending",
      maxLimit: 1000,
    }),
    { offset: 100, limit: 300 },
  );
  assert.deepEqual(
    offsetLimit(q("limit=50&offset=10"), { prefix: "active", maxLimit: 1000 }),
    { offset: 10, limit: 50 },
  );
});

ok("offsetPageMeta: penanda terpotong + next_offset jujur", () => {
  assert.deepEqual(offsetPageMeta(0, 100, 250, 100), {
    offset: 0, limit: 100, total: 250, returned: 100,
    truncated: true, has_more: true, next_offset: 100,
  });
  assert.deepEqual(offsetPageMeta(200, 100, 250, 50), {
    offset: 200, limit: 100, total: 250, returned: 50,
    truncated: false, has_more: false, next_offset: null,
  });
  assert.equal(offsetPageMeta(0, 100, 0, 0).truncated, false);
  assert.equal(offsetPageMeta(300, 100, 250, 0).has_more, false);
});

ok("antrean merchant: total per bagian + pagination di respons", () => {
  const s = src("app/api/tinulung/merchants/me/orders/route.js");
  assert.ok(s.includes("count(*)::int AS total"));
  assert.ok(s.includes("LIMIT $2 OFFSET $3"));
  assert.ok(s.includes("pagination:"));
  assert.ok(!s.includes("LIMIT 100"));
});

ok("katalog publik: limit + penanda, telepon tidak diserialisasi", () => {
  const s = src("app/api/tinulung/food/merchants/route.js");
  const pub = s.slice(
    s.indexOf("function serializePublicMerchant"),
    s.indexOf("export async function GET"),
  );
  assert.ok(!pub.includes("telepon:"));
  assert.ok(pub.includes("menus_truncated"));
  assert.ok(s.includes("offsetPageMeta(offset, limit, visible.length, page.length)"));
  // Query publik tidak menarik telepon/rekening/pemilik.
  const publicQuery = s.slice(s.indexOf("m.id, m.owner_user_id"));
  assert.ok(!publicQuery.slice(0, 500).includes("telepon"));
  assert.ok(!publicQuery.slice(0, 500).includes("account_number"));
});

// --- i18n paritas kunci baru --------------------------------------
ok("kunci muat-lagi antrean ada di id + en (paritas)", () => {
  for (const key of [
    "mrc.order.showingCount",
    "mrc.order.loadMore",
    "mrc.order.loadingMore",
  ]) {
    assert.ok(merchantDict.id[key], `id ${key}`);
    assert.ok(merchantDict.en[key], `en ${key}`);
  }
  assert.deepEqual(
    Object.keys(merchantDict.id).sort(),
    Object.keys(merchantDict.en).sort(),
  );
});

console.log(`\n${passed} uji lulus.`);
