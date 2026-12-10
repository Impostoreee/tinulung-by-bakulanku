// POST /api/tinulung/auth/password-reset/confirm — langkah 3 reset kata sandi.
// Body: { reset_token, password, password_confirm }.
// Token reset dicek (hash, belum dipakai, belum kedaluwarsa — 15 menit);
// kata sandi baru divalidasi di SERVER (min 8 karakter, cocok dengan
// konfirmasi, tidak sama dengan kata sandi lama), lalu password_hash
// diganti (scrypt) dan SEMUA sesi akun itu dicabut — pemilik harus masuk
// lagi di semua perangkat. Token ditandai terpakai dalam transaksi yang
// sama, jadi tidak bisa dipakai ulang. TIDAK ada sesi baru yang dibuat di
// sini; pengguna masuk lagi lewat /masuk.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { confirmPasswordReset } from "../../../../../lib/tinulung-password-reset.js";

export async function POST(request) {
  const body = await readJson(request);
  try {
    await confirmPasswordReset(body.reset_token, body.password, body.password_confirm);
    return ok({
      message:
        "Kata sandi berhasil diubah. Semua perangkat lain keluar otomatis — masuk lagi dengan kata sandi baru.",
    });
  } catch (err) {
    if (err.code === "INVALID_TOKEN") return fail(err.message, 400, err.code);
    if (err.code === "PASSWORD_TOO_SHORT") return fail(err.message, 400, err.code);
    if (err.code === "PASSWORD_TOO_LONG") return fail(err.message, 400, err.code);
    if (err.code === "PASSWORD_MISMATCH") return fail(err.message, 400, err.code);
    if (err.code === "PASSWORD_SAME_AS_OLD") return fail(err.message, 400, err.code);
    return dbErrorResponse(err);
  }
}
