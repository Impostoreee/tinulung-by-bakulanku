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
export function validatePlaceFields(body, mode = "create") {
  const values = {};
  const present = (key) => body[key] !== undefined && body[key] !== null;

  if (mode === "create" || present("type")) {
    const type = String(body.type ?? "PERSONAL").trim().toUpperCase();
    if (!PLACE_TYPES.includes(type)) {
      return {
        error: fail("Jenis alamat hanya boleh PERSONAL atau BUSINESS.", 400, "INVALID_TYPE"),
      };
    }
    values.type = type;
  }

  if (mode === "create" || present("name")) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return { error: fail("Nama alamat wajib diisi.", 400, "INVALID_NAME") };
    }
    if (name.length > PLACE_NAME_MAX) {
      return {
        error: fail(`Nama alamat maksimal ${PLACE_NAME_MAX} karakter.`, 400, "INVALID_NAME"),
      };
    }
    values.name = name;
  }

  if (mode === "create" || present("address")) {
    const address = typeof body.address === "string" ? body.address.trim() : "";
    if (!address) {
      return { error: fail("Alamat wajib diisi.", 400, "INVALID_ADDRESS") };
    }
    values.address = address;
  }

  if (present("lat") || present("lng")) {
    const lat = present("lat") ? (body.lat === "" ? null : Number(body.lat)) : null;
    const lng = present("lng") ? (body.lng === "" ? null : Number(body.lng)) : null;
    if (present("lat") && lat != null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
      return {
        error: fail("Latitude harus angka antara -90 dan 90.", 400, "INVALID_LATLNG"),
      };
    }
    if (present("lng") && lng != null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
      return {
        error: fail("Longitude harus angka antara -180 dan 180.", 400, "INVALID_LATLNG"),
      };
    }
    // lat tanpa lng (atau sebaliknya) tidak lengkap — tolak, supaya
    // koordinat yang tersimpan selalu sepasang atau kosong.
    if ((lat == null) !== (lng == null)) {
      return {
        error: fail("Latitude dan longitude harus diisi berpasangan.", 400, "INVALID_LATLNG"),
      };
    }
    values.lat = lat;
    values.lng = lng;
  }

  if (present("category")) {
    const category = typeof body.category === "string" ? body.category.trim() : "";
    if (category && category.length > PLACE_CATEGORY_MAX) {
      return {
        error: fail(`Kategori maksimal ${PLACE_CATEGORY_MAX} karakter.`, 400, "INVALID_CATEGORY"),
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

function placesUnavailable() {
  return fail("Alamat tersimpan belum tersedia.", 503, "PLACES_NOT_AVAILABLE");
}

// ---------------------------------------------------------------------------
// GET — daftar alamat tersimpan milik sendiri, terbaru dulu.
// ---------------------------------------------------------------------------

export async function GET(request) {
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
    if (isMissingTableError(err)) return placesUnavailable();
    return dbErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST — tambah alamat tersimpan baru. Body:
//   { type?, name, address, lat?, lng?, category? }
//   type default PERSONAL. lat/lng opsional, harus sepasang bila diisi.
// ---------------------------------------------------------------------------

export async function POST(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const { values, error } = validatePlaceFields(body, "create");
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
    if (isMissingTableError(err)) return placesUnavailable();
    return dbErrorResponse(err);
  }
}
