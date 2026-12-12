// POST /api/tinulung/sos — buat SOS alert (tombol darurat).
// GET  /api/tinulung/sos — status SOS milik sendiri.
// Identitas (user_id + user_role) diambil dari SESI backend — klien tidak
// lagi mengirim identitas yang bisa dipalsukan. Body POST: { lat?, lng?,
// order_id? }; field lama user_id/user_role bila ikut dikirim harus sama
// dengan sesi (bila tidak, 403). Admin menindaklanjuti lewat
// GET /api/tinulung/admin/sos dan POST /admin/sos/[id]/resolve.
//
// FALLBACK LOKASI + KEPEMILIKAN + THROTTLE (inspeksi 11 Des 2026
// temuan 19): SOS tidak boleh gagal total hanya karena GPS ditolak.
// Bila lat/lng tidak valid tetapi order_id milik pengirim, server
// memakai titik jemput order (atau tujuan bila jemput kosong) dari
// DB — bukan koordinat karangan klien — dan mencatat sumbernya di
// note + respons location_source ("gps" | "pickup" | "destination" |
// "none"). Order tanpa koordinat sama sekali tetap membuat alert
// (lat/lng null) supaya admin tetap menerima sinyal. order_id yang
// bukan milik pengirim ditolak 404 (sama seperti tidak ditemukan).
// Throttle: alert OPEN yang sama (pengguna + order) dalam 60 detik
// dikembalikan apa adanya (deduplicated: true), bukan baris baru;
// lebih dari 20 alert per pengguna per jam -> 429.
import { ok, fail, readJson, pagination, pageMeta, isValidLatLng, dbErrorResponse } from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { requireCustomerOrDriver } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";
import { sendMail } from "../../../lib/tinulung-mail.js";
import { DRIVER_CS_EMAIL } from "../../../lib/tinulung-driver-status.js";

// Id + peran dari sesi: pelanggan = user id, driver = driver id (uuid).
function sessionIdentity(auth) {
  if (auth.customer) return { id: auth.customer.id, role: "CUSTOMER" };
  return { id: auth.driver.id, role: "DRIVER" };
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const self = sessionIdentity(auth);
  // Kompatibilitas klien lama yang masih mengirim user_id/user_role:
  // bila dikirim, harus sama dengan sesi.
  if (body.user_id && String(body.user_id) !== self.id) {
    return fail(serverErr(lang, "srv.sos.user_id_mismatch"), 403, "FORBIDDEN");
  }
  if (body.user_role && String(body.user_role).toUpperCase() !== self.role) {
    return fail(serverErr(lang, "srv.sos.user_role_mismatch"), 403, "FORBIDDEN");
  }
  const gpsLat = Number(body.lat);
  const gpsLng = Number(body.lng);
  const hasGps = body.lat != null && body.lng != null && isValidLatLng(gpsLat, gpsLng);
  try {
    // Order (bila disebut) harus milik pengirim: pelanggan pemilik
    // atau driver yang ditugaskan. Selain itu 404, sama seperti
    // order tidak ada — tidak membocorkan keberadaan order orang lain.
    let order = null;
    if (body.order_id) {
      const { rows } = await query(
        `SELECT id, customer_id, driver_id, pickup_lat, pickup_lng,
                destination_lat, destination_lng
           FROM tinulung_orders WHERE id = $1 LIMIT 1`,
        [body.order_id],
      );
      order = rows[0] || null;
      const owned =
        order &&
        ((self.role === "CUSTOMER" && order.customer_id === self.id) ||
          (self.role === "DRIVER" && order.driver_id === self.id));
      if (!owned) return fail(serverErr(lang, "srv.sos.order_not_found"), 404, "NOT_FOUND");
    }
    // Tentukan titik alert: GPS pengirim, else fallback titik order
    // dari DB, else tanpa titik (alert tetap dibuat bila ada order).
    let lat = null;
    let lng = null;
    let locationSource = "none";
    if (hasGps) {
      lat = gpsLat;
      lng = gpsLng;
      locationSource = "gps";
    } else if (
      order &&
      order.pickup_lat != null &&
      order.pickup_lng != null &&
      isValidLatLng(Number(order.pickup_lat), Number(order.pickup_lng))
    ) {
      lat = Number(order.pickup_lat);
      lng = Number(order.pickup_lng);
      locationSource = "pickup";
    } else if (
      order &&
      order.destination_lat != null &&
      order.destination_lng != null &&
      isValidLatLng(Number(order.destination_lat), Number(order.destination_lng))
    ) {
      lat = Number(order.destination_lat);
      lng = Number(order.destination_lng);
      locationSource = "destination";
    }
    if (locationSource === "none" && !order) {
      return fail(serverErr(lang, "srv.driver.location_invalid"), 400, "INVALID_LOCATION");
    }
    // Throttle per pengguna/order: ketukan berulang dalam 60 detik
    // untuk order yang sama mengembalikan alert OPEN yang sudah ada.
    const recent = await query(
      `SELECT * FROM tinulung_sos_alerts
        WHERE user_id = $1 AND status = 'OPEN'
          AND order_id IS NOT DISTINCT FROM $2
          AND created_at > now() - interval '60 seconds'
        ORDER BY created_at DESC
        LIMIT 1`,
      [self.id, body.order_id ?? null],
    );
    if (recent.rows.length) {
      return ok(
        {
          sos_alert: recent.rows[0],
          location_source: locationSource,
          deduplicated: true,
          note: serverErr(lang, "srv.sos.recorded_note"),
        },
        200,
      );
    }
    const hourly = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_sos_alerts
        WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
      [self.id],
    );
    if ((hourly.rows[0]?.total ?? 0) >= 20) {
      return fail(serverErr(lang, "srv.sos.throttled"), 429, "RATE_LIMITED");
    }
    const accuracyRaw = Number(body.accuracy_meters);
    const accuracyNote =
      locationSource === "gps" && Number.isFinite(accuracyRaw) && accuracyRaw > 0
        ? `Akurasi GPS ±${Math.round(accuracyRaw)} m.`
        : null;
    const sourceNote =
      locationSource === "pickup"
        ? "Lokasi fallback: titik jemput order (GPS pengirim tidak tersedia)."
        : locationSource === "destination"
          ? "Lokasi fallback: titik tujuan order (GPS pengirim tidak tersedia)."
          : locationSource === "none"
            ? "Tanpa titik lokasi: GPS pengirim tidak tersedia dan order tanpa koordinat."
            : accuracyNote;
    const { rows } = await query(
      `INSERT INTO tinulung_sos_alerts
         (user_id, user_role, order_id, lat, lng, status, note)
       VALUES ($1,$2,$3,$4,$5,'OPEN',$6)
       RETURNING *`,
      [self.id, self.role, body.order_id ?? null, lat, lng, sourceNote],
    );
    // Beri tahu admin SEKETIKA lewat email CS (audit 12 Des 2026:
    // sebelumnya SOS hanya baris DB — tidak ada yang tahu sampai
    // admin membuka panel). Best-effort: alert sudah tersimpan,
    // email gagal tidak menggagalkan SOS; hasil dicatat di respons
    // secara jujur (admin_notified) tanpa mengklaim terkirim palsu.
    let adminNotified = false;
    try {
      const who = self.role === "DRIVER" ? "Driver" : "Penumpang";
      const maps = lat != null && lng != null
        ? `https://www.google.com/maps?q=${lat},${lng}`
        : "tanpa titik lokasi";
      const mail = await sendMail({
        to: DRIVER_CS_EMAIL,
        subject: `[SOS Tinulung] ${who} butuh bantuan${body.order_id ? " — order aktif" : ""}`,
        text: [
          `SOS baru dari ${who} (id ${self.id}).`,
          body.order_id ? `Order: ${body.order_id}` : "Tanpa order aktif.",
          `Lokasi (${locationSource}): ${maps}`,
          sourceNote || "",
          "Tindak lanjuti di panel Admin > SOS.",
        ].filter(Boolean).join("\n"),
      });
      adminNotified = mail?.ok === true;
    } catch { adminNotified = false; }
    return ok(
      {
        sos_alert: rows[0],
        location_source: locationSource,
        admin_notified: adminNotified,
        note: serverErr(lang, "srv.sos.recorded_note"),
      },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const self = sessionIdentity(auth);
  // ?user_id= opsional (kompat klien lama); bila diisi harus sama sesi.
  const userId = params.get("user_id") || self.id;
  if (userId !== self.id) {
    return fail(serverErr(lang, "srv.sos.forbidden_view"), 403, "FORBIDDEN");
  }
  const { page, limit, offset } = pagination(params);
  try {
    const totalRes = await query(
      "SELECT COUNT(*)::int AS total FROM tinulung_sos_alerts WHERE user_id = $1",
      [userId],
    );
    const { rows } = await query(
      `SELECT * FROM tinulung_sos_alerts
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );
    return ok({
      sos_alerts: rows,
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
