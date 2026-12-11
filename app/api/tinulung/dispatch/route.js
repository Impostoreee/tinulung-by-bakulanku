// POST /api/tinulung/dispatch — cari driver untuk order SEARCHING.
// Body: { order_id }. Dipanggil setelah order dibuat (oleh pelanggan pemilik
// order atau admin). Mencari driver layak, radius melebar 1500 -> 3000 ->
// 5000 m, ranking ETA -> jarak -> kesegaran GPS -> lama idle -> driver id.
// Menulis dispatch_attempts OFFERED (offer 30 detik, expires_at di respons).
// Tidak ada kandidat -> order TETAP SEARCHING (bukan dibatalkan).
import { ok, fail, dbErrorResponse } from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { requireCustomerOrDriver, getCustomer, isAdmin } from "../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../lib/tinulung-db.js";
import { offerNextCandidate, OFFER_TIMEOUT_SECONDS } from "../../../lib/tinulung-dispatch.js";
import { notifyNewOffer } from "../../../lib/tinulung-push.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => ({}));
  const orderId = body.order_id;
  if (!orderId) return fail(serverErr(lang, "srv.order.id_required"), 400, "INVALID_BODY");
  try {
    // Baris order disimpan di luar transaksi supaya push tawaran bisa
    // dikirim SETELAH commit (pengiriman tidak boleh menahan transaksi).
    let offeredOrder = null;
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [orderId],
      );
      const order = rows[0];
      if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
      offeredOrder = order;
      const customer = await getCustomer(request);
      if (customer && order.customer_id !== customer.id && !await isAdmin(request)) {
        return { error: fail(serverErr(lang, "srv.dispatch.only_owner"), 403, "FORBIDDEN") };
      }
      if (order.status !== "SEARCHING") {
        return {
          error: fail(serverErr(lang, "srv.dispatch.wrong_status", { status: order.status }), 409, "INVALID_STATUS"),
        };
      }
      const offer = await offerNextCandidate(client, order);
      if (!offer) {
        return {
          data: {
            order_id: order.id,
            matched: false,
            status: "SEARCHING",
            message: serverErr(lang, "srv.dispatch.no_driver"),
          },
        };
      }
      return {
        data: {
          order_id: order.id,
          matched: true,
          status: "SEARCHING",
          attempt_id: offer.attempt.id,
          driver: offer.driver,
          distance_meters: offer.distance_meters,
          eta_minutes: offer.eta_minutes,
          radius_meters: offer.radius_meters,
          candidates_count: offer.candidates_count,
          expires_at: offer.expires_at,
          offer_timeout_seconds: OFFER_TIMEOUT_SECONDS,
        },
      };
    });
    if (result.error) return result.error;
    // Tawaran baru dibuat: kirim notifikasi push ke driver terpilih
    // (best-effort — gagal/kunci belum diisi = diam, respons tetap ok).
    if (result.data?.matched && result.data?.driver?.id && offeredOrder) {
      await notifyNewOffer({
        driverId: result.data.driver.id,
        order: offeredOrder,
        attempt: { id: result.data.attempt_id },
      });
    }
    return ok(result.data);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
