// Resolusi identitas login kata sandi driver (inspeksi 12 Des 2026).
//
// Masalah: email pendaftaran driver TIDAK selalu tersalin ke akun
// login (tinulung_users.email) — ensureDriverLoginAccount hanya
// menyalinnya bila alamat itu belum dipakai akun lain. Bila email
// yang sama sudah milik akun pelanggan lama (mis. daftar email
// lama, klaim nomornya dilepaskan findOrCreateUserByPhone audit
// #5), akun login driver hasil OTP pendaftaran tidak punya email,
// sedangkan kata sandi pendaftaran ada di akun driver itu. Login
// kata sandi dengan email lalu menemukan akun pelanggan lama
// (bukan DRIVER) dan ditolak, padahal kata sandinya benar untuk
// akun driver. Login dengan nomor HP tetap jalan.
//
// Perbaikan: identifier email diresolusi ke DUA kandidat —
//   1. tinulung_users.email (identitas kanonis), dan
//   2. tinulung_drivers.email -> user_id tertaut (email yang
//      ditulis saat pendaftaran driver).
// Kata sandi diverifikasi terhadap hash kandidat masing-masing;
// kandidat yang kata sandinya cocok DAN memenuhi syarat driver
// (role DRIVER + phone_verified) yang dipakai, kandidat 1
// didahulukan bila keduanya cocok. Identifier nomor HP tetap
// satu kandidat dari tinulung_users.phone (perilaku lama).
//
// Keamanan email driver belum terverifikasi: tinulung_drivers.email
// hanya dipakai sebagai ALIAS pencarian, bukan bukti kepemilikan
// email. Yang dibuktikan tetap kata sandi milik user tertaut
// (hash di tinulung_users) + phone_verified dari OTP pendaftaran,
// dan sesi yang terbit adalah sesi akun driver itu sendiri —
// tidak pernah sesi pemilik email yang sebenarnya. Driver yang
// menulis email orang lain saat daftar hanya bisa masuk ke akun
// drivernya sendiri dengan kata sandinya sendiri; akun pemilik
// email tidak tersentuh. Sebaliknya pemilik email yang juga
// driver tetap bisa masuk lewat kandidat 1 dengan kata sandinya.
//
// Anti-enumerasi: jalur email SELALU menjalankan dua verifikasi
// scrypt (verifyPasswordOrDummy dari pemanggil — slot kosong /
// kandidat yang sama diisi dummy) dan pemanggil menjawab generik
// yang sama untuk semua kegagalan, jadi keberadaan akun/email
// tidak bocor lewat respons maupun waktu respons. Rate limit
// tetap di route pemanggil.
//
// verify + queryFn diinjeksi supaya bisa diuji node dengan fake
// query (scripts/test-driver-password-login.mjs) —
// tinulung-auth.js tidak bisa diimpor di node (next/headers).
import { query } from "./tinulung-db.js";
import { normalizePhone } from "./tinulung-helpers.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function eligibleDriverUser(user) {
  return Boolean(user) && user.role === "DRIVER" && user.phone_verified === true;
}

// identifier = email ATAU nomor HP. Mengembalikan
// { user, driverId } bila kata sandi cocok untuk akun driver yang
// memenuhi syarat, selain itu null (pemanggil menjawab generik).
// driverId terisi hanya bila resolusi lewat tinulung_drivers.email;
// jalur lain null dan pemanggil mencari baris driver seperti biasa.
export async function resolveDriverPasswordLogin(
  identifier,
  password,
  { verify, queryFn = query } = {},
) {
  const raw = String(identifier ?? "").trim();
  const pw = String(password ?? "");
  if (typeof verify !== "function") {
    throw new Error("resolveDriverPasswordLogin: verify wajib diisi");
  }

  if (!raw.includes("@")) {
    const phone = normalizePhone(raw);
    let user = null;
    if (phone) {
      const { rows } = await queryFn(
        "SELECT /*dl:by-phone*/ * FROM tinulung_users WHERE phone = $1 LIMIT 1",
        [phone],
      );
      user = rows[0] ?? null;
    }
    // verifyOrDummy: akun tidak ada pun scrypt tetap jalan.
    const passwordOk = verify(pw, user?.password_hash);
    if (!eligibleDriverUser(user) || !passwordOk) return null;
    return { user, driverId: null };
  }

  const mail = raw.toLowerCase();
  let byUserEmail = null;
  let byDriverEmail = null;
  let driverId = null;
  if (EMAIL_RE.test(mail)) {
    const a = await queryFn(
      "SELECT /*dl:by-user-email*/ * FROM tinulung_users WHERE lower(email) = $1 LIMIT 1",
      [mail],
    );
    byUserEmail = a.rows[0] ?? null;
    const b = await queryFn(
      `SELECT /*dl:by-driver-email*/ u.*, d.id AS _driver_id
         FROM tinulung_drivers d
         JOIN tinulung_users u ON u.id::text = d.user_id
        WHERE lower(d.email) = $1
        ORDER BY d.created_at ASC, d.id ASC
        LIMIT 1`,
      [mail],
    );
    if (b.rows[0]) {
      const { _driver_id, ...user } = b.rows[0];
      byDriverEmail = user;
      driverId = _driver_id ?? null;
    }
  }
  // Dua verifikasi SELALU (anti-enumerasi waktu): slot kedua
  // di-dummy bila kosong atau user yang sama dengan slot pertama.
  const sameUser =
    byUserEmail && byDriverEmail && byUserEmail.id === byDriverEmail.id;
  const okUserEmail = verify(pw, byUserEmail?.password_hash);
  const okDriverEmail = verify(
    pw,
    sameUser ? null : byDriverEmail?.password_hash,
  );
  if (eligibleDriverUser(byUserEmail) && okUserEmail) {
    return { user: byUserEmail, driverId: sameUser ? driverId : null };
  }
  if (!sameUser && eligibleDriverUser(byDriverEmail) && okDriverEmail) {
    return { user: byDriverEmail, driverId };
  }
  return null;
}
