// POST /api/tinulung/dispatch — cari driver untuk order SEARCHING.
// Body: { order_id }. Dipanggil setelah order dibuat. Hanya pihak
// berhak (audit 10, dispatchTriggerDecision): admin, pelanggan
// PEMILIK order, atau merchant outlet order itu — driver mana pun
// (dan pelanggan/merchant lain) 403. Pemicu sistem (sweep SEARCHING,
// cron aktivasi terjadwal, merchant READY, tolak tawaran, requeue)
// internal di server, tidak lewat endpoint ini.
// Mencari driver layak, radius melebar 1500 -> 3000 ->
// 5000 m, ranking ETA -> jarak -> kesegaran GPS -> lama idle -> driver id.
// Menulis dispatch_attempts OFFERED (offer 30 detik, expires_at di respons).
// Tidak ada kandidat -> order TETAP SEARCHING (bukan dibatalkan).
// Gerbang merchant (Batch C): order T-Food yang warungnya belum
// READY TIDAK dicarikan driver — dijawab 200 { matched: false,
// reason: "MERCHANT_NOT_READY" } (BUKAN error: klien pelanggan
// memanggil dispatch segera setelah pesan). PENDING yang deadline
// responsnya lewat di-expire dulu di sini (order batal + refund)
// dan dijawab 200 reason "MERCHANT_TIMEOUT". Order non-food tidak
// berubah perilakunya.
import { ok, fail, dbErrorResponse } from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { requireAuth } from "../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../lib/tinulung-db.js";
import {
  offerNextCandidate,
  dispatchTriggerDecision,
  OFFER_TIMEOUT_SECONDS,
} from "../../../lib/tinulung-dispatch.js";
import { resolveMerchantAccess } from "../../../lib/tinulung-merchant-access.js";
import { notifyNewOffer } from "../../../lib/tinulung-push.js";
import {
  expireMerchantPending,
  isMerchantPendingExpired,
} from "../../../lib/tinulung-merchant-orders.js";
import { publishOrderEvent } from "../../../lib/tinulung-realtime.js";

export async function POST(request) {
  const lang = await getServerLang();
  // DRIVER ikut diterima masuk hanya supaya ditolak 403 eksplisit
  // oleh dispatchTriggerDecision di bawah (bukan lolos diam-diam
  // seperti sebelumnya); ADMIN/MERCHANT yang berhak kini bisa.
  const auth = await requireAuth(request, ["CUSTOMER", "DRIVER", "ADMIN", "MERCHANT"]);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => ({}));
  const orderId = body.order_id;
  if (!orderId) return fail(serverErr(lang, "srv.order.id_required"), 400, "INVALID_BODY");
  try {
    // Baris order disimpan di luar transaksi supaya push tawaran bisa
    // dikirim SETELAH commit (pengiriman tidak boleh menahan transaksi).
    let offeredOrder = null;
    let expiredPublish = null;
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [orderId],
      );
      const order = rows[0];
      if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
      offeredOrder = order;
      // Otorisasi pemicu (audit 10) SEBELUM efek apa pun (expire
      // merchant PENDING / tawaran baru): hanya admin, pemilik
      // order, atau merchant outlet order ini.
      const merchantAccess =
        auth.user?.role === "MERCHANT" && order.merchant_id
          ? await resolveMerchantAccess(auth.user, order.merchant_id, {
              queryFn: (text, params) => client.query(text, params),
            })
          : null;
      const decision = dispatchTriggerDecision(
        { role: auth.user?.role, userId: auth.user?.id, merchantAccess },
        order,
      );
      if (!decision.ok) {
        return { error: fail(serverErr(lang, "srv.dispatch.only_owner"), 403, "FORBIDDEN") };
      }
      // Batch C: PENDING lewat deadline -> expire (batal + refund +
      // voucher kembali) lalu jawab matched:false, bukan error.
      if (isMerchantPendingExpired(order)) {
        const { expired } = await expireMerchantPending(client, {
          orderId: order.id,
        });
        if (expired.length > 0) {
          expiredPublish = {
            status: "CANCELLED",
            merchant_status: "EXPIRED",
            version: expired[0].order?.version ?? null,
          };
          return {
            data: {
              order_id: order.id,
              matched: false,
              status: "CANCELLED",
              merchant_status: "EXPIRED",
              reason: "MERCHANT_TIMEOUT",
              message: serverErr(lang, "srv.dispatch.merchant_timeout"),
            },
          };
        }
      }
      if (order.status !== "SEARCHING") {
        return {
          error: fail(serverErr(lang, "srv.dispatch.wrong_status", { status: order.status }), 409, "INVALID_STATUS"),
        };
      }
      // Batch C: warung belum READY -> tahan dispatch, jawab 200
      // matched:false supaya alur pesan pelanggan tidak gagal.
      // Dispatch sungguhan dipicu aksi ready warung (atau panggilan
      // dispatch berikutnya setelah READY).
      if (order.merchant_status && order.merchant_status !== "READY") {
        return {
          data: {
            order_id: order.id,
            matched: false,
            status: order.status,
            merchant_status: order.merchant_status,
            reason: "MERCHANT_NOT_READY",
            message: serverErr(lang, "srv.dispatch.merchant_not_ready"),
          },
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
    if (expiredPublish) {
      await publishOrderEvent({
        orderId,
        event: "order:status",
        payload: expiredPublish,
      }).catch(() => {});
    }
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
