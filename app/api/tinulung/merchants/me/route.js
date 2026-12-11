// GET /api/tinulung/merchants/me — profil + outlet milik akun
// merchant yang sedang masuk (sesi MERCHANT). Anti-IDOR: hanya
// merchant dengan owner_user_id = user sesi yang dikembalikan.
// Respons { user, merchants: [...] } (terlama dulu).
import { ok, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireMerchant, publicUser } from "../../../../lib/tinulung-auth.js";
import {
  serializeMerchant,
  listMerchantsForOwner,
} from "../../../../lib/tinulung-merchant.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  try {
    const rows = await listMerchantsForOwner(auth.user.id);
    return ok({
      user: publicUser(auth.user),
      merchants: rows.map((row) => serializeMerchant(row)),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
