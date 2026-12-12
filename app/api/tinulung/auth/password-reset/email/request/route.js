// POST /api/tinulung/auth/password-reset/email/request — langkah 1
// reset kata sandi via EMAIL (11 Des 2026). Body: { email }.
// Respons SELALU { message } generik yang sama (200), baik akun ada
// maupun tidak, maupun rate limit / kirim gagal — supaya penyerang
// tidak bisa menebak akun mana yang terdaftar (anti-enumerasi, pola
// yang sama dengan jalur OTP WhatsApp).
// Bila akun CUSTOMER dengan email itu ada dan punya password_hash,
// kode 6 digit dikirim ke email (15 menit, maks 5/jam, cooldown 60
// detik). Akun yang masuknya hanya Google (tanpa password_hash) tidak
// dikirimi kode — tidak ada kata sandi untuk di-reset.
// CATATAN: pesan memakai teks langsung (bukan kunci server-errors) —
// kunci generik yang ada ("srv.reset.request_generic") menyebut
// WhatsApp + 5 menit, dan app/lib/i18n/server-errors.js sedang
// dikerjakan room Admin, jadi kunci baru tidak ditambahkan di sini.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { requestCustomerEmailResetCode } from "../../../../../../lib/tinulung-customer-email-reset.js";
import { clientIp } from "../../../../../../lib/tinulung-auth-rate-limit.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  const generic =
    lang === "en"
      ? "If an account with that email exists and has a password, a reset code was sent to the email. Valid for 15 minutes."
      : "Bila akun dengan email itu ada dan punya kata sandi, kode reset dikirim ke email. Berlaku 15 menit.";
  try {
    await requestCustomerEmailResetCode(body.email, { ip: clientIp(request) });
    return ok({ message: generic, expires_in: 900 });
  } catch (err) {
    // EMAIL_NOT_CONFIGURED / EMAIL_SEND_FAILED: ini keadaan sistem
    // (bukan keberadaan akun), jadi boleh dibalas apa adanya supaya
    // UI bisa bilang pengiriman email belum diatur.
    if (err.code === "EMAIL_NOT_CONFIGURED") {
      return fail(
        lang === "en" ? "Email delivery is not set up yet." : "Pengiriman email belum diatur.",
        503,
        err.code,
      );
    }
    if (err.code === "EMAIL_SEND_FAILED") {
      return fail(
        lang === "en"
          ? "Failed to send the reset code. Please try again shortly."
          : "Gagal mengirim kode reset. Coba lagi sebentar lagi.",
        502,
        err.code,
      );
    }
    return dbErrorResponse(err, lang);
  }
}
