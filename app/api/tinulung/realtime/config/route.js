// GET /api/tinulung/realtime/config — konfigurasi realtime untuk klien.
// Sesi apa pun (CUSTOMER/DRIVER/ADMIN). Yang dikembalikan hanya key
// PUBLIK Pusher + cluster — secret tidak pernah keluar dari server.
// Bila Pusher belum dikonfigurasi: { provider: "none", enabled: false }
// dan klien memakai polling cerdas ke /orders/[id]/events.
import { ok, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireAuth } from "../../../../lib/tinulung-auth.js";
import { realtimePublicConfig } from "../../../../lib/tinulung-realtime.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  try {
    return ok(realtimePublicConfig());
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
