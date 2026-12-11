// GET /api/tinulung/admin/orders/export — admin only.
// Unduh daftar order sebagai CSV (text/csv, attachment).
// Menghormati filter + pencarian yang sama seperti daftar:
// ?status=LIVE|COMPLETED|CANCELLED|ALL (kosong = LIVE, seperti
// daftar) & ?search= (nama pelanggan / HP / ID order, ILIKE).
// Semua baris yang cocok (tanpa paginasi), terbaru dulu.
// HP pelanggan sudah tersensor (serializeOrder memaskernya), sama
// seperti yang tampil di UI — nomor lengkap tidak pernah keluar.
// Tanggal WIB (YYYY-MM-DD HH:mm) supaya gampang dibaca; tanpa
// alamat jemput/tujuan supaya file tetap ringkas.
import {
  fail,
  serializeOrder,
  dbErrorResponse,
  ACTIVE_ORDER_STATUSES,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

function todayWib() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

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
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const status = (params.get("status") || "").toUpperCase();
  const HISTORY_STATUSES = ["COMPLETED", "CANCELLED"];
  const VALID_STATUSES = [...ACTIVE_ORDER_STATUSES, ...HISTORY_STATUSES, "ALL"];
  // "LIVE" = sama seperti tanpa status (daftar live); nilai lain
  // harus valid seperti di rute daftar.
  if (status && status !== "LIVE" && !VALID_STATUSES.includes(status)) {
    return fail(serverErr(lang, "srv.admin.orders_status_invalid", { statuses: VALID_STATUSES.join(", ") }), 400, "INVALID_STATUS");
  }
  const search = (params.get("search") || "").trim();
  const values = [];
  let where;
  if (status === "ALL") {
    where = "1 = 1";
  } else if (status && status !== "LIVE") {
    values.push(status);
    where = `o.status = $${values.length}`;
  } else {
    values.push(ACTIVE_ORDER_STATUSES);
    where = `o.status = ANY ($1::text[])`;
  }
  if (search) {
    values.push(`%${search}%`);
    const n = values.length;
    where = `(${where}) AND (o.customer_name ILIKE $${n} OR o.customer_phone ILIKE $${n} OR o.id::text ILIKE $${n})`;
  }
  const join = `tinulung_orders o LEFT JOIN tinulung_drivers d ON d.id = o.driver_id`;
  try {
    const { rows } = await query(
      `SELECT o.*, d.name AS driver_name,
              d.vehicle_brand AS driver_vehicle_brand,
              d.vehicle_plate AS driver_vehicle_plate,
              (SELECT d2.id FROM tinulung_driver_documents d2
                WHERE d2.driver_id = o.driver_id
                  AND d2.doc_type = 'FOTO_WAJAH'
                  AND d2.status = 'APPROVED'
                ORDER BY d2.updated_at DESC, d2.created_at DESC LIMIT 1) AS driver_photo_document_id
         FROM ${join}
        WHERE ${where}
        ORDER BY o.created_at DESC`,
      values,
    );
    const orders = rows.map((r) => serializeOrder(r, { admin: true }));
    const lines = ["ID order,Tanggal (WIB),Pelanggan,HP,Layanan,Status,Total (Rp),Driver"];
    for (const o of orders) {
      const service = [o.service_type, o.variant].filter(Boolean).join(" ");
      lines.push(
        [
          csvCell(o.id),
          csvCell(wibDateTime(o.created_at)),
          csvCell(o.customer_name || ""),
          csvCell(o.customer_phone || ""),
          csvCell(service),
          csvCell(o.status || ""),
          Number(o.total_fare) || 0,
          csvCell(o.driver_name || ""),
        ].join(","),
      );
    }
    const csv = lines.join("\n") + "\n";
    const statusSlug = (status || "LIVE").toLowerCase();
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pesanan-tinulung-${statusSlug}-${todayWib()}.csv"`,
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
