// GET /api/tinulung/places — daftar alamat tersimpan pelanggan sendiri.
//      POST /api/tinulung/places — tambah alamat tersimpan baru.
//      Anti-IDOR: semua query menyaring user_id = pengguna sesi, jadi
//      pelanggan hanya melihat/menambah alamat miliknya sendiri.
//      Bila tabel alamat tersimpan (migrasi 014) belum ada -> 503
//      PLACES_NOT_AVAILABLE ("Alamat tersimpan belum tersedia."),
//      bukan crash.
import {
  fail,
  readJson,
  dbErrorResponse,
} from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../lib/tinulung-gateway.js";

// ---------------------------------------------------------------------------
// Validasi & serialisasi (dipakai juga route [id])
// ---------------------------------------------------------------------------

export const PLACE_TYPES = ["PERSONAL", "BUSINESS"];
export const PLACE_NAME_MAX = 100;
export const PLACE_CATEGORY_MAX = 50;

// Validasi field alamat. mode 'create': name + address wajib.
// mode 'update': hanya field yang dikirim yang divalidasi (boleh sebagian).
// Mengembalikan { values } bila valid, atau { error } (respons fail).
export function validatePlaceFields(body, mode = "create", lang = "id") {
  const values = {};
  const present = (key) => body[key] !== undefined && body[key] !== null;

  if (mode === "create" || present("type")) {
    const type = String(body.type ?? "PERSONAL").trim().toUpperCase();
    if (!PLACE_TYPES.includes(type)) {
      return {
        error: fail(serverErr(lang, "srv.place.type_invalid"), 400, "INVALID_TYPE"),
      };
    }
    values.type = type;
  }

  if (mode === "create" || present("name")) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return { error: fail(serverErr(lang, "srv.place.name_required"), 400, "INVALID_NAME") };
    }
    if (name.length > PLACE_NAME_MAX) {
      return {
        error: fail(serverErr(lang, "srv.place.name_too_long", { max: PLACE_NAME_MAX }), 400, "INVALID_NAME"),
      };
    }
    values.name = name;
  }

  if (mode === "create" || present("address")) {
    const address = typeof body.address === "string" ? body.address.trim() : "";
    if (!address) {
      return { error: fail(serverErr(lang, "srv.place.address_required"), 400, "INVALID_ADDRESS") };
    }
    values.address = address;
  }

  if (present("lat") || present("lng")) {
    const lat = present("lat") ? (body.lat === "" ? null : Number(body.lat)) : null;
    const lng = present("lng") ? (body.lng === "" ? null : Number(body.lng)) : null;
    if (present("lat") && lat != null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
      return {
        error: fail(serverErr(lang, "srv.place.lat_invalid"), 400, "INVALID_LATLNG"),
      };
    }
    if (present("lng") && lng != null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
      return {
        error: fail(serverErr(lang, "srv.place.lng_invalid"), 400, "INVALID_LATLNG"),
      };
    }
    // lat tanpa lng (atau sebaliknya) tidak lengkap — tolak, supaya
    // koordinat yang tersimpan selalu sepasang atau kosong.
    if ((lat == null) !== (lng == null)) {
      return {
        error: fail(serverErr(lang, "srv.place.latlng_pair"), 400, "INVALID_LATLNG"),
      };
    }
    values.lat = lat;
    values.lng = lng;
  }

  if (present("category")) {
    const category = typeof body.category === "string" ? body.category.trim() : "";
    if (category && category.length > PLACE_CATEGORY_MAX) {
      return {
        error: fail(serverErr(lang, "srv.place.category_too_long", { max: PLACE_CATEGORY_MAX }), 400, "INVALID_CATEGORY"),
      };
    }
    values.category = category || null;
  }

  return { values };
}

export function serializePlace(row) {
  if (!row) return null;
  return {
    id: row.id,
    type: row.type ?? null,
    name: row.name ?? null,
    address: row.address ?? null,
    lat: row.lat != null ? Number(row.lat) : null,
    lng: row.lng != null ? Number(row.lng) : null,
    category: row.category ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

const PLACE_COLUMNS = "id, type, name, address, lat, lng, category, created_at, updated_at";

function placesUnavailable(lang) {
  return fail(serverErr(lang, "srv.place.unavailable"), 503, "PLACES_NOT_AVAILABLE");
}

// ---------------------------------------------------------------------------
// GET — daftar alamat tersimpan milik sendiri, terbaru dulu.
// ---------------------------------------------------------------------------

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT ${PLACE_COLUMNS}
         FROM tinulung_saved_places
        WHERE user_id = $1
        ORDER BY created_at DESC`,
      [auth.customer.id],
    );
    return Response.json(
      { ok: true, places: rows.map(serializePlace) },
      { status: 200 },
    );
  } catch (err) {
    if (isMissingTableError(err)) return placesUnavailable(lang);
    return dbErrorResponse(err, lang);
  }
}

// ---------------------------------------------------------------------------
// POST — tambah alamat tersimpan baru. Body:
//   { type?, name, address, lat?, lng?, category? }
//   type default PERSONAL. lat/lng opsional, harus sepasang bila diisi.
// ---------------------------------------------------------------------------

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const { values, error } = validatePlaceFields(body, "create", lang);
  if (error) return error;
  try {
    const { rows } = await query(
      `INSERT INTO tinulung_saved_places
         (user_id, type, name, address, lat, lng, category)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${PLACE_COLUMNS}`,
      [
        auth.customer.id,
        values.type,
        values.name,
        values.address,
        values.lat ?? null,
        values.lng ?? null,
        values.category ?? null,
      ],
    );
    return Response.json(
      { ok: true, place: serializePlace(rows[0]) },
      { status: 201 },
    );
  } catch (err) {
    if (isMissingTableError(err)) return placesUnavailable(lang);
    return dbErrorResponse(err, lang);
  }
}
