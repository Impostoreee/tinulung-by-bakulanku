// POST/DELETE /api/tinulung/merchants/me/push/unsubscribe — hapus
// langganan Web Push pemilik merchant (sesi MERCHANT, Batch C).
// Body: { endpoint } — bila endpoint kosong, hapus SEMUA langganan
// akun ini. Selalu ok (idempotent): tidak ada baris pun tetap
// berhasil. Hanya baris milik akun sesi yang dihapus.
import { ok, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { requireMerchant } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";

async function unsubscribe(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => ({}));
  const endpoint = String(body.endpoint || "").trim();
  try {
    const result = endpoint
      ? await query(
          `DELETE FROM tinulung_push_subscriptions
            WHERE user_id = $1 AND endpoint = $2`,
          [auth.user.id, endpoint],
        )
      : await query(
          `DELETE FROM tinulung_push_subscriptions WHERE user_id = $1`,
          [auth.user.id],
        );
    return ok({ subscribed: false, removed: result.rowCount ?? 0 });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  return unsubscribe(request);
}

export async function DELETE(request) {
  return unsubscribe(request);
}
