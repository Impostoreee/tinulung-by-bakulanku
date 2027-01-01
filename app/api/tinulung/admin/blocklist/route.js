// Admin — daftar blokir + antrean review fake-order hybrid (054).
// GET: entri blokir + akun pelaku + pelapor + order + alasan +
// device/IP. Hanya admin; info ini tidak pernah tampil ke
// pelanggan/driver lain.
import { ok, fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT b.id, b.user_id, b.device_id, b.fingerprint, b.ip_address,
              b.active, b.created_at, b.unblocked_at, b.unblock_reason,
              u.name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
              u.blocked_at,
              r.order_id, r.reason, r.note, r.created_at AS reported_at,
              d.name AS driver_name
         FROM tinulung_blocklist b
         LEFT JOIN tinulung_users u ON u.id = b.user_id
         LEFT JOIN tinulung_fake_order_reports r ON r.id = b.report_id
         LEFT JOIN tinulung_drivers d ON d.id = r.driver_id
        ORDER BY b.active DESC, b.created_at DESC
        LIMIT 200`,
    );
    // Antrean review laporan PENDING (+ riwayat terakhir). Bila
    // migrasi 054 belum jalan, antrean kosong — daftar blokir tetap
    // tampil apa adanya.
    let reports = [];
    try {
      const r = await query(
        `SELECT r.id, r.order_id, r.reason, r.note, r.created_at,
                r.review_status, r.reviewed_at, r.reviewed_by, r.review_reason,
                r.restriction_until,
                u.name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
                u.order_restricted_until,
                d.name AS driver_name
           FROM tinulung_fake_order_reports r
           LEFT JOIN tinulung_users u ON u.id = r.customer_id
           LEFT JOIN tinulung_drivers d ON d.id = r.driver_id
          ORDER BY (r.review_status = 'PENDING') DESC, r.created_at DESC
          LIMIT 200`,
      );
      reports = r.rows;
    } catch (err) {
      if (err.code !== "42P01" && err.code !== "42703") throw err;
    }
    return ok({ blocklist: rows, reports });
  } catch (err) {
    if (err.code === "42P01" || err.code === "42703") {
      return fail(serverErr(lang, "srv.fake_order.unavailable"), 503, "FAKE_ORDER_UNAVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}
