// POST /api/tinulung/admin/drivers/[id]/approve — admin only.
// Driver PENDING -> APPROVED. (Dokumen tetap diverifikasi per dokumen;
// dispatch mensyaratkan keempat dokumen wajib APPROVED.)
import { ok, fail, serializeDriver, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";

export async function POST(request, context) {
  const auth = requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const { rows } = await query(
      `UPDATE tinulung_drivers
          SET status = 'APPROVED', updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id],
    );
    if (!rows.length) return fail("Driver tidak ditemukan.", 404, "NOT_FOUND");
    return ok({ driver: serializeDriver(rows[0], { selfOrAdmin: true }) });
  } catch (err) {
    return dbErrorResponse(err);
  }
}
