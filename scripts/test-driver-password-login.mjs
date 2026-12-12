// Uji lokal resolusi identitas login kata sandi driver + rencana
// penanganan 401 portal — tanpa DB.
// Jalankan: node scripts/test-driver-password-login.mjs
// Fake query meniru query inti app/lib/tinulung-driver-login.js
// (penanda /*dl:...*/ di SQL). Hash/verify scrypt format sama
// dengan tinulung-auth.js (scrypt$salt$hash); verify menghitung
// panggilan untuk membuktikan jalur email selalu 2x verifikasi
// (anti-enumerasi waktu). DATABASE_URL sengaja dikosongkan.
delete process.env.DATABASE_URL;

import crypto from "crypto";

const { resolveDriverPasswordLogin } = await import(
  "../app/lib/tinulung-driver-login.js"
);
const { sessionExpiredPlan } = await import("../app/lib/tinulung-api.js");

let total = 0;
let gagal = 0;
function cek(nama, aktual, harap) {
  total += 1;
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(
    `${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`,
  );
  if (!ok) gagal += 1;
}

// ---------- hash/verify seperti tinulung-auth.js ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}
const DUMMY_HASH = hashPassword(crypto.randomBytes(24).toString("hex"));
let verifyCalls = 0;
function verifyPasswordOrDummy(password, stored) {
  verifyCalls += 1;
  const target = stored || DUMMY_HASH;
  const [, salt, hash] = String(target).split("$");
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, "hex");
  const cocok =
    derived.length === expected.length &&
    crypto.timingSafeEqual(derived, expected);
  return stored ? cocok : false;
}

// ---------- fake DB ----------
let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

function fakeDb() {
  const db = { users: [], drivers: [] };
  const user = (over = {}) => {
    const u = {
      id: uid(), role: "CUSTOMER", name: "Uji", email: null, phone: null,
      phone_verified: false, password_hash: null, ...over,
    };
    db.users.push(u);
    return u;
  };
  const driver = (over = {}) => {
    const d = {
      id: uid(), user_id: null, email: null, phone: null,
      created_at: new Date(2026, 11, 12, 9, seq), ...over,
    };
    db.drivers.push(d);
    return d;
  };
  const queryFn = async (text, params) => {
    if (text.includes("/*dl:by-user-email*/")) {
      const u = db.users.find(
        (x) => x.email && x.email.toLowerCase() === params[0],
      );
      return { rows: u ? [{ ...u }] : [] };
    }
    if (text.includes("/*dl:by-driver-email*/")) {
      const d = db.drivers
        .filter((x) => x.email && x.email.toLowerCase() === params[0])
        .sort((a, b) => a.created_at - b.created_at)[0];
      const u = d && db.users.find((x) => x.id === d.user_id);
      return { rows: u ? [{ ...u, _driver_id: d.id }] : [] };
    }
    if (text.includes("/*dl:by-phone*/")) {
      const u = db.users.find((x) => x.phone === params[0]);
      return { rows: u ? [{ ...u }] : [] };
    }
    throw new Error(`fake query tidak dikenal: ${text}`);
  };
  return { db, user, driver, queryFn };
}

async function login(db, identifier, password) {
  verifyCalls = 0;
  const r = await resolveDriverPasswordLogin(identifier, password, {
    verify: verifyPasswordOrDummy,
    queryFn: db.queryFn,
  });
  return { r, verifyCalls };
}
const ringkas = (r) => (r ? { userId: r.user.id, driverId: r.driverId } : null);

// ---------- skenario inspeksi: email milik akun pelanggan lama ----------
// Akun pelanggan lama memegang email (+ kata sandi lamanya); akun
// login driver hasil OTP pendaftaran tidak punya email, kata sandi
// pendaftaran ada di akun driver; drivers.email = email pendaftaran.
{
  const f = fakeDb();
  const pelangganLama = f.user({
    email: "fajar@example.com", password_hash: hashPassword("sandi-lama-123"),
  });
  const akunDriver = f.user({
    role: "DRIVER", phone: "+628551866686", phone_verified: true,
    password_hash: hashPassword("sandi-daftar-456"),
  });
  const drv = f.driver({
    user_id: akunDriver.id, email: "Fajar@Example.com", phone: "+628551866686",
  });
  void pelangganLama;

  let { r, verifyCalls: vc } = await login(f, "fajar@example.com", "sandi-daftar-456");
  cek("email via drivers.email (email dipegang pelanggan lama)",
    ringkas(r), { userId: akunDriver.id, driverId: drv.id });
  cek("jalur email selalu 2x verify", vc, 2);

  ({ r } = await login(f, "FAJAR@EXAMPLE.COM", "sandi-daftar-456"));
  cek("email tidak peka huruf besar/kecil", ringkas(r)?.userId, akunDriver.id);

  ({ r } = await login(f, "08551866686", "sandi-daftar-456"));
  cek("nomor HP 08.. tetap jalan", ringkas(r), { userId: akunDriver.id, driverId: null });

  ({ r } = await login(f, "+62 855-1866-686", "sandi-daftar-456"));
  cek("nomor HP +62 tetap jalan", ringkas(r)?.userId, akunDriver.id);

  ({ r } = await login(f, "fajar@example.com", "sandi-lama-123"));
  cek("kata sandi akun pelanggan lama tidak membuka sesi driver", ringkas(r), null);

  ({ r, verifyCalls: vc } = await login(f, "fajar@example.com", "salah-total-789"));
  cek("kata sandi salah via email ditolak", ringkas(r), null);
  cek("kata sandi salah tetap 2x verify", vc, 2);

  ({ r, verifyCalls: vc } = await login(f, "08551866686", "salah-total-789"));
  cek("kata sandi salah via HP ditolak", ringkas(r), null);
  cek("jalur HP 1x verify", vc, 1);
}

// Kata sandi lama == kata sandi pendaftaran (dipakai ulang):
// kandidat pelanggan tetap tidak memenuhi syarat, driver menang.
{
  const f = fakeDb();
  f.user({ email: "a@example.com", password_hash: hashPassword("sandi-sama-123") });
  const akunDriver = f.user({
    role: "DRIVER", phone: "+628120000001", phone_verified: true,
    password_hash: hashPassword("sandi-sama-123"),
  });
  const drv = f.driver({ user_id: akunDriver.id, email: "a@example.com" });
  const { r } = await login(f, "a@example.com", "sandi-sama-123");
  cek("kata sandi dipakai ulang: tetap akun driver",
    ringkas(r), { userId: akunDriver.id, driverId: drv.id });
}

// ---------- email via users.email (kasus normal, email tersalin) ----------
{
  const f = fakeDb();
  const akunDriver = f.user({
    role: "DRIVER", email: "b@example.com", phone: "+628120000002",
    phone_verified: true, password_hash: hashPassword("sandi-b-12345"),
  });
  f.driver({ user_id: akunDriver.id, email: "b@example.com" });
  const { r } = await login(f, "b@example.com", "sandi-b-12345");
  cek("email via users.email (user sama di kedua kandidat)",
    ringkas(r)?.userId, akunDriver.id);
  cek("driverId terisi dari baris driver", Boolean(r?.driverId), true);
}

// Dua akun DRIVER berbeda berbagi string email di tempat berbeda:
// kata sandi menentukan akun mana; users.email didahulukan bila
// kata sandi cocok untuk keduanya.
{
  const f = fakeDb();
  const driverA = f.user({
    role: "DRIVER", email: "c@example.com", phone: "+628120000003",
    phone_verified: true, password_hash: hashPassword("sandi-a-12345"),
  });
  const driverB = f.user({
    role: "DRIVER", phone: "+628120000004", phone_verified: true,
    password_hash: hashPassword("sandi-b-67890"),
  });
  const drvB = f.driver({ user_id: driverB.id, email: "c@example.com" });
  let { r } = await login(f, "c@example.com", "sandi-a-12345");
  cek("dua driver: kata sandi A -> akun A (users.email)",
    ringkas(r), { userId: driverA.id, driverId: null });
  ({ r } = await login(f, "c@example.com", "sandi-b-67890"));
  cek("dua driver: kata sandi B -> akun B (drivers.email)",
    ringkas(r), { userId: driverB.id, driverId: drvB.id });
}

// ---------- penolakan ----------
{
  const f = fakeDb();
  // Bukan driver: pelanggan dengan email + kata sandi benar.
  f.user({ email: "d@example.com", password_hash: hashPassword("sandi-d-12345") });
  let { r, verifyCalls: vc } = await login(f, "d@example.com", "sandi-d-12345");
  cek("akun bukan driver ditolak walau kata sandi benar", ringkas(r), null);
  cek("bukan driver tetap 2x verify", vc, 2);

  // Driver belum phone_verified (belum OTP) via drivers.email.
  const belum = f.user({
    role: "DRIVER", phone: "+628120000005", phone_verified: false,
    password_hash: hashPassword("sandi-e-12345"),
  });
  f.driver({ user_id: belum.id, email: "e@example.com" });
  ({ r } = await login(f, "e@example.com", "sandi-e-12345"));
  cek("driver phone_verified=false ditolak", ringkas(r), null);
  ({ r } = await login(f, "08120000005", "sandi-e-12345"));
  cek("driver phone_verified=false ditolak via HP juga", ringkas(r), null);

  // MERCHANT tertaut baris driver tidak boleh masuk jalur driver.
  const merch = f.user({
    role: "MERCHANT", phone: "+628120000006", phone_verified: true,
    password_hash: hashPassword("sandi-f-12345"),
  });
  f.driver({ user_id: merch.id, email: "f@example.com" });
  ({ r } = await login(f, "f@example.com", "sandi-f-12345"));
  cek("akun MERCHANT ditolak", ringkas(r), null);

  // Driver tanpa kata sandi (hanya OTP).
  const tanpaSandi = f.user({
    role: "DRIVER", phone: "+628120000007", phone_verified: true,
  });
  f.driver({ user_id: tanpaSandi.id, email: "g@example.com" });
  ({ r } = await login(f, "g@example.com", "apa-saja-12345"));
  cek("driver tanpa kata sandi ditolak", ringkas(r), null);

  // Tidak dikenal / format rusak: null + verify tetap jalan.
  ({ r, verifyCalls: vc } = await login(f, "tidak-ada@example.com", "sandi-x-12345"));
  cek("email tidak dikenal ditolak", ringkas(r), null);
  cek("email tidak dikenal tetap 2x verify", vc, 2);
  ({ r, verifyCalls: vc } = await login(f, "bukan-email@", "sandi-x-12345"));
  cek("format email rusak ditolak", ringkas(r), null);
  cek("format email rusak tetap 2x verify", vc, 2);
  ({ r, verifyCalls: vc } = await login(f, "08129999999", "sandi-x-12345"));
  cek("HP tidak dikenal ditolak", ringkas(r), null);
  cek("HP tidak dikenal tetap 1x verify", vc, 1);
  ({ r } = await login(f, "", "sandi-x-12345"));
  cek("identifier kosong ditolak", ringkas(r), null);
}

// ---------- sessionExpiredPlan (401 portal vs domain utama) ----------
{
  const portalDriver = sessionExpiredPlan("driver.tinulung.web.id", "/dokumen");
  cek("portal driver /dokumen: portal", portalDriver.portal, true);
  cek("portal driver: cache driver tidak dihapus",
    portalDriver.clearKeys.includes("tinulung-driver"), false);
  cek("portal driver: cache merchant tidak dihapus",
    portalDriver.clearKeys.includes("tinulung-merchant-outlet"), false);
  cek("portal driver: tidak diarahkan ke /masuk pelanggan",
    portalDriver.redirectTo, null);

  const portalMerchant = sessionExpiredPlan("merchant.tinulung.web.id", "/order");
  cek("portal merchant /order: portal + tanpa redirect",
    [portalMerchant.portal, portalMerchant.redirectTo], [true, null]);
  cek("portal merchant: cache driver tidak dihapus",
    portalMerchant.clearKeys.includes("tinulung-driver"), false);

  const pathDriver = sessionExpiredPlan("tinulung.web.id", "/driver/dokumen");
  cek("path /driver di host utama: portal, tanpa redirect",
    [pathDriver.portal, pathDriver.redirectTo], [true, null]);

  const utama = sessionExpiredPlan("tinulung.web.id", "/pesanan");
  cek("domain utama rute terlindungi: bukan portal", utama.portal, false);
  cek("domain utama: cache driver tetap dibersihkan (perilaku lama)",
    utama.clearKeys.includes("tinulung-driver"), true);
  cek("domain utama rute terlindungi: redirect /masuk",
    utama.redirectTo, "/masuk");

  cek("domain utama beranda publik: tanpa redirect",
    sessionExpiredPlan("tinulung.web.id", "/").redirectTo, null);
  cek("domain utama /masuk: tanpa redirect",
    sessionExpiredPlan("tinulung.web.id", "/masuk").redirectTo, null);
  cek("host pratinjau /merchant/dashboard: portal",
    sessionExpiredPlan("tinulung-abc.vercel.app", "/merchant/dashboard").portal, true);
}

console.log(`\n${total - gagal}/${total} lolos`);
if (gagal > 0) process.exit(1);
