// Admin — buka blokir anti fake-order, wajib alasan (koreksi
// laporan keliru). Menonaktifkan semua entri aktif akun yang sama
// dan memulihkan akunnya.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { unblockAccount } from "../../../../../../lib/tinulung-fake-order.js";

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await params;
  const body = await readJson(request);
  try {
    const { alreadyUnblocked } = await unblockAccount({
      blocklistId: id,
      adminLabel: auth.user.email || auth.user.name || "admin",
      reason: body.reason,
    });
    return ok({ unblocked: true, already_unblocked: alreadyUnblocked });
  } catch (err) {
    if (err.code === "INVALID_REASON") {
      return fail(serverErr(lang, "srv.fake_order.unblock_reason_required"), 400, "INVALID_REASON");
    }
    if (err.code === "BLOCKLIST_NOT_FOUND") {
      return fail(serverErr(lang, "srv.fake_order.blocklist_not_found"), 404, "BLOCKLIST_NOT_FOUND");
    }
    return dbErrorResponse(err, lang);
  }
}
