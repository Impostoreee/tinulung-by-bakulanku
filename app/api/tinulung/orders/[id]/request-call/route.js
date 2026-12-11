// POST / GET /api/tinulung/orders/[id]/request-call — "Minta driver
// menelepon saya" (ITEM 1, 11 Des 2026).
//
// ATURAN BERDIRI: nomor HP driver TIDAK PERNAH ditampilkan ke pelanggan.
// Alur ini justru sebaliknya — pelanggan meminta driver menelepon, dan
// nomor HP PELANGGAN hanya dibuka ke driver yang ditugaskan, hanya
// selama trip aktif (ASSIGNED/ARRIVED/IN_TRIP). Di luar itu nomor tetap
// termasker (serializeOrder) dan endpoint ini menolak.
//
// POST (pelanggan pemilik order):
//   - verifikasi pemilik + trip aktif + driver ditugaskan;
//   - catat permintaan di tinulung_notifications (sudah ada, migrasi
//     001; type=CALL_REQUEST, ref_id=order id, user_id=driver id) —
//     tanpa migrasi baru; throttle 60 detik per order supaya tidak spam;
//   - kirim push per-driver via sendPushToDriver (pola notifyNewOffer,
//     tanpa sistem push baru) + event realtime "order:call_requested"
//     (best-effort, masuk outbox bila Pusher belum dikonfigurasi).
// GET (driver yang ditugaskan):
//   - nomor HP LENGKAP hanya bila pelanggan sudah minta ditelepon
//     (notifikasi CALL_REQUEST ada) selama trip aktif (inspeksi #38);
//     sebelum itu customer_phone = null dan hanya bentuk termasker
//     yang dikirim. guest_phone didahulukan untuk order orang lain.
//   - pelanggan / driver lain / trip tidak aktif -> 403/409.
import { ok, fail, dbErrorResponse, maskPhone } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import {
  requireCustomer,
  requireCustomerOrDriver,
  getDriver,
} from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { sendPushToDriver } from "../../../../../lib/tinulung-push.js";
import { publishOrderEvent } from "../../../../../lib/tinulung-realtime.js";

const ACTIVE_TRIP = ["ASSIGNED", "ARRIVED", "IN_TRIP"];
const CALL_REQUEST_THROTTLE_MS = 60 * 1000;

function isTripActive(status) {
  return ACTIVE_TRIP.includes(String(status || "").toUpperCase());
}

async function loadCallRequest(orderId, driverId) {
  try {
    const { rows } = await query(
      `SELECT created_at FROM tinulung_notifications
        WHERE user_id = $1 AND type = 'CALL_REQUEST' AND ref_id = $2
        ORDER BY created_at DESC LIMIT 1`,
      [driverId, orderId],
    );
    return rows[0]?.created_at ?? null;
  } catch {
    return null; // tabel belum ada — permintaan dianggap belum ada
  }
}

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const { rows } = await query(
      `SELECT id, customer_id, driver_id, status, service_type, variant,
              pickup_address
         FROM tinulung_orders WHERE id = $1`,
      [id],
    );
    const order = rows[0];
    if (!order) {
      return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    }
    if (order.customer_id !== auth.customer.id) {
      return fail(serverErr(lang, "srv.order.forbidden_edit"), 403, "FORBIDDEN");
    }
    if (!isTripActive(order.status) || !order.driver_id) {
      return fail(
        serverErr(lang, "srv.order.changed_retry"),
        409,
        "TRIP_NOT_ACTIVE",
      );
    }
    // Throttle: permintaan yang sama dalam 60 detik terakhir tidak
    // dicatat / di-push ulang — pelanggan cukup menekan sekali.
    const lastRequestedAt = await loadCallRequest(order.id, order.driver_id);
    if (
      lastRequestedAt &&
      Date.now() - new Date(lastRequestedAt).getTime() < CALL_REQUEST_THROTTLE_MS
    ) {
      return ok({
        requested: true,
        already_requested: true,
        requested_at: lastRequestedAt,
      });
    }
    const service = [order.service_type, order.variant]
      .filter(Boolean)
      .join(" ");
    const requestedAt = new Date().toISOString();
    const title = "Penumpang meminta Anda menelepon";
    const body = [
      service || "Tinulung",
      order.pickup_address
        ? `Jemput: ${String(order.pickup_address).slice(0, 80)}`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
    await query(
      `INSERT INTO tinulung_notifications (user_id, title, body, type, ref_id)
       VALUES ($1, $2, $3, 'CALL_REQUEST', $4)`,
      [order.driver_id, title, body, order.id],
    );
    // Push per-driver (best-effort — tidak pernah melempar) + event
    // realtime supaya dashboard driver yang sedang terbuka ikut tahu.
    const push = await sendPushToDriver(order.driver_id, {
      title,
      body: body || "Penumpang meminta Anda menelepon. Buka dashboard driver.",
      url: "/driver/dashboard",
      order_id: order.id,
      type: "call-request",
    });
    await publishOrderEvent({
      orderId: order.id,
      event: "order:call_requested",
      payload: { order_id: order.id, requested_at: requestedAt },
    });
    return ok({
      requested: true,
      already_requested: false,
      push_sent: push.sent ?? 0,
      push_available: !push.skipped,
      requested_at: requestedAt,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const driver = await getDriver(request);
  if (!driver) {
    return fail(serverErr(lang, "srv.auth.forbidden"), 403, "FORBIDDEN");
  }
  const { id } = await context.params;
  try {
    const { rows } = await query(
      `SELECT id, driver_id, status, customer_name, customer_phone,
              guest_name, guest_phone
         FROM tinulung_orders WHERE id = $1`,
      [id],
    );
    const order = rows[0];
    if (!order) {
      return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    }
    if (order.driver_id !== driver.id) {
      return fail(serverErr(lang, "srv.order.forbidden_view"), 403, "FORBIDDEN");
    }
    if (!isTripActive(order.status)) {
      return fail(
        serverErr(lang, "srv.order.changed_retry"),
        409,
        "TRIP_NOT_ACTIVE",
      );
    }
    // Order untuk orang lain: yang dihubungi adalah penumpang (guest),
    // bukan pemilik akun. Nomor LENGKAP hanya untuk driver order ini,
    // hanya selama trip aktif, dan hanya setelah pelanggan minta
    // ditelepon (inspeksi #38) — sebelumnya termasker saja.
    const isGuest = Boolean(order.guest_phone);
    const phone = isGuest ? order.guest_phone : order.customer_phone;
    const name = isGuest
      ? order.guest_name || order.customer_name
      : order.customer_name;
    const requestedAt = await loadCallRequest(order.id, order.driver_id);
    const callRequested = Boolean(requestedAt);
    return ok({
      order_id: order.id,
      customer_name: name ?? null,
      customer_phone: callRequested ? (phone ?? null) : null,
      customer_phone_masked: maskPhone(phone),
      is_guest: isGuest,
      call_requested: callRequested,
      call_requested_at: requestedAt,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
