// GET /api/tinulung/admin/customers/export — admin only.
// Unduh daftar pelanggan sebagai CSV (text/csv, attachment).
// Menghormati pencarian yang aktif: ?search= (nama/HP/email,
// ILIKE — sama seperti daftar). Semua baris yang cocok (tanpa
// paginasi), terbaru dulu. HP sudah tersensor (maskPhone), sama
// seperti yang tampil di UI. Tanggal ISO supaya gampang diolah.
import {
  maskPhone,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

function todayWib() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

// Sel CSV: bungkus tanda kutip bila ada koma/kutip/baris baru.
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Timestamp -> tanggal ISO (YYYY-MM-DD), kosong bila null.
function isoDate(v) {
  if (!v) return "";
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const search = (params.get("search") || "").trim();
  const searchSql = search
    ? `AND (u.name ILIKE $1 OR u.phone ILIKE $1 OR u.email ILIKE $1)`
    : "";
  const searchVal = search ? [`%${search}%`] : [];
  try {
    const { rows } = await query(
      `SELECT u.id, u.name, u.email, u.phone, u.created_at,
              COALESCE((
                SELECT SUM(credit - debit) FROM tinulung_ledger_entries
                 WHERE account = 'CUSTOMER_WALLET:' || u.id
              ), 0)::bigint AS wallet_balance,
              COALESCE((
                SELECT COUNT(*) FROM tinulung_orders o
                 WHERE o.customer_id = u.id::text
              ), 0)::int AS orders_count,
              COALESCE((
                SELECT SUM(total_fare) FROM tinulung_orders o
                 WHERE o.customer_id = u.id::text AND o.status = 'COMPLETED'
              ), 0)::bigint AS total_spent,
              (SELECT MAX(created_at) FROM tinulung_orders o
                WHERE o.customer_id = u.id::text) AS last_order_at
         FROM tinulung_users u
        WHERE u.role = 'CUSTOMER' ${searchSql}
        ORDER BY u.created_at DESC`,
      searchVal,
    );
    const lines = ["Nama,HP,Email,Saldo dompet (Rp),Jumlah order,Total belanja (Rp),Tanggal daftar,Order terakhir"];
    for (const r of rows) {
      lines.push(
        [
          csvCell(r.name || ""),
          csvCell(maskPhone(r.phone)),
          csvCell(r.email || ""),
          Number(r.wallet_balance) || 0,
          Number(r.orders_count) || 0,
          Number(r.total_spent) || 0,
          csvCell(isoDate(r.created_at)),
          csvCell(isoDate(r.last_order_at)),
        ].join(","),
      );
    }
    const csv = lines.join("\n") + "\n";
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pelanggan-tinulung-${todayWib()}.csv"`,
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
