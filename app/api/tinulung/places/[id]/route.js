// PATCH /api/tinulung/places/[id] — ubah alamat tersimpan milik sendiri.
// DELETE /api/tinulung/places/[id] — hapus alamat tersimpan milik sendiri.
//      Anti-IDOR: UPDATE/DELETE selalu menyaring user_id = pengguna sesi.
//      id yang bukan miliknya -> 404 (keberadaan alamat orang lain tidak
//      dibocorkan). PATCH boleh sebagian; updated_at = now().
//      Bila tabel alamat tersimpan (migrasi 014) belum ada -> 503
//      PLACES_NOT_AVAILABLE ("Alamat tersimpan belum tersedia.").
import {
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../lib/tinulung-gateway.js";
import {
  validatePlaceFields,
  serializePlace,
} from "../route.js";

const PLACE_COLUMNS = "id, type, name, address, lat, lng, category, created_at, updated_at";

function placesUnavailable(lang) {
  return fail(serverErr(lang, "srv.place.unavailable"), 503, "PLACES_NOT_AVAILABLE");
}

function notFound(lang) {
  return fail(serverErr(lang, "srv.place.not_found"), 404, "PLACE_NOT_FOUND");
}

// ---------------------------------------------------------------------------
// PATCH — ubah sebagian field alamat milik sendiri. Body boleh sebagian:
//   { type?, name?, address?, lat?, lng?, category? }
// ---------------------------------------------------------------------------

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const { values, error } = validatePlaceFields(body, "update", lang);
  if (error) return error;
  if (Object.keys(values).length === 0) {
    return fail(serverErr(lang, "srv.place.no_changes"), 400, "INVALID_BODY");
  }
  // SET dinamis dari field yang divalidasi saja (nama kolom sudah
  // divalidasi di validatePlaceFields — bukan dari input mentah).
  const keys = Object.keys(values);
  const setClause = keys.map((key, i) => `${key} = $${i + 3}`).join(", ");
  try {
    const { rows } = await query(
      `UPDATE tinulung_saved_places
          SET ${setClause}, updated_at = now()
        WHERE id = $1 AND user_id = $2
        RETURNING ${PLACE_COLUMNS}`,
      [id, auth.customer.id, ...keys.map((key) => values[key])],
    );
    if (rows.length === 0) return notFound(lang);
    return Response.json(
      { ok: true, place: serializePlace(rows[0]) },
      { status: 200 },
    );
  } catch (err) {
    if (isMissingTableError(err)) return placesUnavailable(lang);
    return dbErrorResponse(err, lang);
  }
}

// ---------------------------------------------------------------------------
// DELETE — hapus alamat tersimpan milik sendiri.
// ---------------------------------------------------------------------------

export async function DELETE(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const { rows } = await query(
      `DELETE FROM tinulung_saved_places
        WHERE id = $1 AND user_id = $2
        RETURNING id`,
      [id, auth.customer.id],
    );
    if (rows.length === 0) return notFound(lang);
    return Response.json({ ok: true }, { status: 200 });
  } catch (err) {
    if (isMissingTableError(err)) return placesUnavailable(lang);
    return dbErrorResponse(err, lang);
  }
}
