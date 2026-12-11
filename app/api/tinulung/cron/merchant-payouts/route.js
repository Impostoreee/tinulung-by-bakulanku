// GET/POST /api/tinulung/cron/merchant-payouts — cron pencairan
// otomatis merchant H+1 (Batch E, 11 Des 2026). Dijadwalkan eksternal
// tiap hari 09.00 WIB (repo tidak punya vercel.json): membuat payout
// PENDING per merchant untuk periode s.d. kemarin (Asia/Jakarta)
// bila saldo bersih belum terjadwal >= Rp10.000 kumulatif. Transfer
// bank tetap manual oleh admin; cron ini hanya membuat antrean.
// Logika + anti-dobel di app/lib/tinulung-merchant-payouts.js
// (generateMerchantPayouts dalam satu transaksi, kunci baris
// merchant, amount = eligible - payout PENDING/PAID, unique parsial
// migrasi 038) — cron terpanggil dua kali tidak membuat dobel.
//
// Otorisasi pola persis cron activate-scheduled: header
// `Authorization: Bearer <TINULUNG_CRON_SECRET>`. Tanpa secret yang
// cocok -> 401; env belum diisi -> 503.
// Respons ringkasan aman (tanpa nomor rekening penuh):
// { period_end_date, source: "CRON", created, created_count,
//   created_total, skipped, skipped_count, missing_bank,
//   missing_bank_count }.
import { ok, fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";
import {
  generateMerchantPayouts,
  jakartaYesterday,
} from "../../../../lib/tinulung-merchant-payouts.js";

function authorized(request) {
  const secret = (process.env.TINULUNG_CRON_SECRET || "").trim();
  if (!secret) return { configured: false };
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  return { configured: true, ok: token.length > 0 && token === secret };
}

export async function GET(request) {
  const auth = authorized(request);
  if (!auth.configured) {
    return fail("Cron belum dikonfigurasi (TINULUNG_CRON_SECRET belum diisi).", 503, "CRON_NOT_CONFIGURED");
  }
  if (!auth.ok) return fail("Tidak diizinkan.", 401, "UNAUTHORIZED");
  try {
    const summary = await withTransaction((client) =>
      generateMerchantPayouts(client, {
        periodEnd: jakartaYesterday(),
        source: "CRON",
      }),
    );
    return ok(summary);
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function POST(request) {
  return GET(request);
}
