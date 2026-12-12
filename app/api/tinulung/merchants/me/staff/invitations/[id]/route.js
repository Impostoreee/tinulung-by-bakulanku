// DELETE /api/tinulung/merchants/me/staff/invitations/[id] — OWNER
// outlet itu mencabut undangan staf yang masih PENDING (bug 5).
// Anti-IDOR: undangan outlet bukan milik sesi / sudah diterima /
// sudah dicabut -> 404 seragam. Outlet SUSPENDED/REJECTED ditolak
// 403 (hanya lihat). Respons { revoked: true, invitation } —
// invitation hanya nomor+peran yang dikirim pemilik sendiri.
import { ok, fail, dbErrorResponse } from "../../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../../lib/tinulung-db.js";
import { UUID_RE } from "../../../../../../../lib/tinulung-merchant.js";
import {
  merchantLockedError,
  serializeStaffInvitation,
} from "../../../../../../../lib/tinulung-merchant-access.js";

export async function DELETE(request, context) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!UUID_RE.test(String(id ?? ""))) {
    return fail(serverErr(lang, "srv.merchant.staff_not_found"), 404, "NOT_FOUND");
  }
  try {
    const { rows } = await query(
      `SELECT i.*, m.owner_user_id AS merchant_owner_user_id,
              m.status AS merchant_status
         FROM tinulung_merchant_staff_invitations i
         JOIN tinulung_food_merchants m ON m.id = i.merchant_id
        WHERE i.id = $1 AND i.status = 'PENDING'
        LIMIT 1`,
      [id],
    );
    const invite = rows[0] ?? null;
    if (
      !invite ||
      String(invite.merchant_owner_user_id) !== String(auth.user.id)
    ) {
      return fail(serverErr(lang, "srv.merchant.staff_not_found"), 404, "NOT_FOUND");
    }
    const locked = merchantLockedError(lang, invite.merchant_status);
    if (locked) return locked;
    const { rows: updated } = await query(
      `UPDATE tinulung_merchant_staff_invitations
          SET status = 'REVOKED', revoked_by = $2, revoked_at = now()
        WHERE id = $1 AND status = 'PENDING'
        RETURNING *`,
      [id, auth.user.id],
    );
    if (!updated[0]) {
      return fail(serverErr(lang, "srv.merchant.staff_not_found"), 404, "NOT_FOUND");
    }
    return ok({
      revoked: true,
      invitation: serializeStaffInvitation(updated[0]),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
