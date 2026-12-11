// GET /api/tinulung/admin/driver-balances/[id]/entries — admin only.
// Riwayat mutasi ledger akun DRIVER_PAYABLE:<id>, terbaru dulu.
// Tiap baris pakai serializeLedgerEntry (amount bertanda: +masuk/-keluar).
// TIDAK ada kolom saldo berjalan — supaya tidak salah hitung lintas halaman.
import {
  ok,
  fail,
  pagination,
  pageMeta,
  serializeLedgerEntry,
  dbErrorResponse,
} from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";

export async function GET(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const driverId = params?.id;
  const searchParams = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(searchParams);
  try {
    const driverRes = await query(
      "SELECT id, name FROM tinulung_drivers WHERE id = $1",
      [driverId],
    );
    if (driverRes.rows.length === 0) {
      return fail(
        serverErr(lang, "srv.admin.topup_driver_not_found"),
        404,
        "DRIVER_NOT_FOUND",
      );
    }
    const account = `DRIVER_PAYABLE:${driverId}`;
    const [rowsRes, totalRes] = await Promise.all([
      query(
        `SELECT * FROM tinulung_ledger_entries
          WHERE account = $1
          ORDER BY created_at DESC
          LIMIT $2 OFFSET $3`,
        [account, limit, offset],
      ),
      query(
        "SELECT COUNT(*)::int AS total FROM tinulung_ledger_entries WHERE account = $1",
        [account],
      ),
    ]);
    return ok({
      driver: {
        id: driverRes.rows[0].id,
        name: driverRes.rows[0].name,
      },
      entries: rowsRes.rows.map(serializeLedgerEntry),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
