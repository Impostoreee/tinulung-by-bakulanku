// Kirim email lewat Resend HTTP API (11 Des 2026 — verifikasi email driver).
//
// Pengaturan dibaca dari tabel `settings` (kunci 'smtp_settings'),
// tempat yang sama dengan backend Bakulanku: host smtp.resend.com,
// password = kunci API Resend (re_...), from_address = alamat
// terverifikasi (noreply@mail.bakulanku.web.id), from_name opsional.
// Bila pengaturan belum lengkap, pengiriman GAGAL dengan alasan
// EMAIL_NOT_CONFIGURED — tidak pernah berpura-pura terkirim, dan
// tidak pernah ada status "terkirim" palsu di UI.
//
// Catatan: SMTP port 465/587 diblokir dari server Render (teramati
// 2 Des 2026 di backend Bakulanku) — karena itu kirim lewat HTTP API
// api.resend.com, bukan SMTP.
import { query } from "./tinulung-db.js";

export async function getSmtpSettings() {
  try {
    const { rows } = await query(
      "SELECT value FROM settings WHERE key = $1 LIMIT 1",
      ["smtp_settings"],
    );
    const v = rows[0]?.value;
    if (!v || typeof v !== "object") return null;
    return v;
  } catch {
    return null;
  }
}

export function resendConfigured(settings) {
  return Boolean(
    settings?.host &&
      String(settings.host).includes("resend.com") &&
      settings?.password &&
      settings?.from_address,
  );
}

// Kirim satu email. Mengembalikan { ok: true, messageId } atau
// { ok: false, reason, detail } — pemanggil yang memutuskan pesan
// ke pengguna; JANGAN menampilkan "terkirim" bila ok:false.
export async function sendMail({ to, subject, text, html }) {
  const settings = await getSmtpSettings();
  if (!resendConfigured(settings)) {
    return { ok: false, reason: "EMAIL_NOT_CONFIGURED" };
  }
  const fromName = settings.from_name || "Tinulung";
  const from = settings.from_address;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.password}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `"${fromName}" <${from}>`,
        to: [to],
        subject,
        text,
        html,
      }),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        reason: "EMAIL_SEND_FAILED",
        detail: data.message || `Resend gagal (${res.status})`,
      };
    }
    return { ok: true, messageId: data.id };
  } catch (err) {
    return { ok: false, reason: "EMAIL_SEND_FAILED", detail: err.message };
  } finally {
    clearTimeout(timer);
  }
}
