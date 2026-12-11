// GET /api/tinulung/admin/merchant-payouts/export — admin only
// (Batch E). Unduh daftar pencairan merchant sebagai CSV
// (text/csv, attachment, pola export admin orders).
// ?status=PENDING|PAID|FAILED|ALL (bawaan PENDING — antrean transfer
// manual). Semua baris yang cocok (tanpa paginasi), periode terbaru
// dulu. Nomor rekening PENUH hanya di sini + endpoint admin lain
// karena admin membutuhkannya untuk transfer manual; jangan bagikan
// file ini ke pihak lain. Tanggal WIB (YYYY-MM-DD HH:mm).
import { fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import {
  jakartaToday,
  MERCHANT_PAYOUT_STATUSES,
  serializeMerchantPayoutAdmin,
} from "../../../../../lib/tinulung-merchant-payouts.js";

// ISO UTC -> "YYYY-MM-DD HH:mm" WIB.
function wibDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Date(d.getTime() + 7 * 3600 * 1000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
}

// Sel CSV: bungkus tanda kutip bila ada koma/kutip/baris baru.
// Awalan = + - @ dinetralkan supaya tidak dieksekusi sebagai rumus
// spreadsheet (nama merchant/rekening berasal dari isian pengguna).
function csvCell(v) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const status = (
    new URL(request.url).searchParams.get("status") || "PENDING"
  ).toUpperCase();
  if (![...MERCHANT_PAYOUT_STATUSES, "ALL"].includes(status)) {
    return fail(
      "Status pencairan tidak valid. Pilihan: PENDING, PAID, FAILED, ALL.",
      400,
      "INVALID_STATUS",
    );
  }
  const where = status === "ALL" ? "" : "WHERE p.status = $1";
  const values = status === "ALL" ? [] : [status];
  try {
    const { rows } = await query(
      `/*mp:admin-export*/ SELECT p.*, m.nama AS merchant_name,
              m.status AS merchant_status
         FROM tinulung_merchant_payouts p
         JOIN tinulung_food_merchants m ON m.id = p.merchant_id
         ${where}
        ORDER BY p.period_end_date DESC, p.created_at DESC`,
      values,
    );
    const payouts = rows.map(serializeMerchantPayoutAdmin);
    const lines = [
      "ID pencairan,Merchant,Status merchant,Periode mulai,Periode akhir,Jumlah (Rp),Status,Sumber,Bank,Nomor rekening,Nama pemilik rekening,Dibuat (WIB),Dibayar (WIB),Catatan admin,Alasan gagal",
    ];
    for (const p of payouts) {
      lines.push(
        [
          csvCell(p.id),
          csvCell(p.merchant_name || ""),
          csvCell(p.merchant_status || ""),
          csvCell(p.period_start_date || ""),
          csvCell(p.period_end_date || ""),
          Number(p.amount) || 0,
          csvCell(p.status || ""),
          csvCell(p.source || ""),
          csvCell(p.bank_name || ""),
          csvCell(p.account_number || ""),
          csvCell(p.account_holder || ""),
          csvCell(wibDateTime(p.created_at)),
          csvCell(wibDateTime(p.paid_at)),
          csvCell(p.admin_note || ""),
          csvCell(p.failure_reason || ""),
        ].join(","),
      );
    }
    const csv = lines.join("\n") + "\n";
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pencairan-merchant-tinulung-${status.toLowerCase()}-${jakartaToday()}.csv"`,
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
