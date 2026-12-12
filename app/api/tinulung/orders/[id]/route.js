// GET /api/tinulung/orders/[id] — detail order.
// PATCH /api/tinulung/orders/[id] — transisi status (optimistic locking).
//
// Anti-IDOR: GET hanya untuk customer pemilik, driver yang ditugaskan,
// atau admin; yang lain 403. Nomor HP termasker, pendapatan driver
// disembunyikan (tidak ada field pendapatan di serialisasi).
// Field yang belum ada bernilai null (bukan data palsu).
// Detail menyertakan `driver_location` (posisi terakhir driver +
// kesegaran GPS) — untuk pelanggan hanya saat trip aktif
// (ASSIGNED/ARRIVED/IN_TRIP); driver yang ditugaskan & admin selalu.
//
// PATCH: body { to_status, version }. Matriks per peran (Paket B
// #2, app/lib/tinulung-order-guard.js) — pemanggil nyata hanya
// dashboard driver; pelanggan batal lewat POST /cancel, merchant
// lewat /merchants/me/orders/[id]/action, ADMIN/MERCHANT ditolak
// requireCustomerOrDriver (403) sebelum sampai sini:
//   CUSTOMER pemilik      : CANCELLED dari SCHEDULED/SEARCHING/
//                           ASSIGNED/ARRIVED saja.
//   DRIVER yang ditugaskan: ARRIVED (dari ASSIGNED), IN_TRIP
//                           (dari ARRIVED), COMPLETED (dari IN_TRIP).
// Target di luar kewenangan peran -> 403 FORBIDDEN_TRANSITION;
// status asal salah -> 409 INVALID_TRANSITION. version WAJIB cocok
// untuk semua transisi termasuk CANCELLED (sebelumnya batal
// melewati cek version) -> mismatch 409. Setiap transisi ditulis ke order_state_logs
// dan diterbitkan sebagai event realtime `order:status` (best-effort;
// gagal publish tidak menggagalkan transisi).
// Transisi ke COMPLETED memberi poin ke pelanggan (+1 per Rp1.000 total
// tarif, idempotent per order) di dalam SAVEPOINT: gagal catat poin
// tidak menggagalkan transisi DAN tidak membatalkan transaksi
// (settle/log tetap jalan). Poin yang terlewat tidak hilang —
// GET /points merekonsiliasi order COMPLETED tanpa entri poin
// (inspeksi 22).
// Catatan: PATCH ke CANCELLED memakai cancelOrderInTx yang sama
// dengan POST /orders/[id]/cancel, jadi refund Saldo + voucher
// kembali berlaku juga di sini (komentar lama yang bilang tidak
// me-refund sudah tidak sesuai kode).
//
// CHAT OTOMATIS DRIVER SAMPAI (Andrea 11 Des 2026): transisi
// ASSIGNED -> ARRIVED mengirim pesan chat dari driver ke customer
// "Saya sudah sampai di titik jemput." SEKALI per order (idempoten:
// pesan DRIVER berteks persis itu yang sudah ada = tidak kirim lagi,
// jadi retry/transisi ulang tidak menggandakan). Best-effort di dalam
// transaksi yang sama lewat SAVEPOINT — gagal kirim chat tidak
// menggagalkan transisi ARRIVED. Pesan diterbitkan sebagai event
// realtime chat:message setelah commit, sama seperti chat manual.
// Push ke customer TIDAK dibangun di sini: langganan push customer
// belum ada (tinulung_push_subscriptions hanya driver + pemilik
// merchant; tidak ada route subscribe customer) — pekerjaan terpisah.
import {
  ok,
  fail,
  readJson,
  serializeOrder,
  serializeOrderPhoto,
  serializeChatMessage,
  orderNeedsPhotos,
  writeStateLog,
  cancelOrderInTx,
  awardOrderPoints,
  settleOrderPayment,
  readCashCommission,
  driverLocationPayload,
  CHAT_ACTIVE_STATUSES,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomerOrDriver, getSessionUser, isAdmin } from "../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../lib/tinulung-realtime.js";
import {
  expireMerchantPending,
  isMerchantPendingExpired,
} from "../../../../lib/tinulung-merchant-orders.js";
import {
  checkRoleTransition,
  customerCancelBlockedByMerchant,
} from "../../../../lib/tinulung-order-guard.js";
import {
  ARRIVED_AUTO_MESSAGE,
  shouldSendArrivedAutoMessage,
} from "../../../../lib/tinulung-chat-retention.js";
import { maybeSweepSearching } from "../../../../lib/tinulung-searching-sweep.js";
import { moderateChatMessage } from "../../../../lib/tinulung-chat-moderation.js";

async function loadOrder(id) {
  const { rows } = await query(
    `SELECT o.*, d.last_lat AS driver_last_lat, d.last_lng AS driver_last_lng,
            d.last_location_at AS driver_last_location_at,
            d.last_bearing AS driver_last_bearing,
            d.name AS driver_name,
            d.vehicle_type AS driver_vehicle_type,
            d.vehicle_brand AS driver_vehicle_brand,
            d.vehicle_plate AS driver_vehicle_plate,
            d.rating_avg AS driver_rating_avg,
            d.rating_count AS driver_rating_count,
            (SELECT d2.id FROM tinulung_driver_documents d2
               WHERE d2.driver_id = o.driver_id
                 AND d2.doc_type = 'FOTO_WAJAH'
                 AND d2.status = 'APPROVED'
               ORDER BY d2.updated_at DESC, d2.created_at DESC LIMIT 1) AS driver_photo_document_id
       FROM tinulung_orders o
       LEFT JOIN tinulung_drivers d ON d.id = o.driver_id
      WHERE o.id = $1 LIMIT 1`,
    [id],
  );
  return rows[0] ?? null;
}

async function loadOrderPhotos(orderId) {
  const { rows } = await query(
    `SELECT id, order_id, photo_type, file_name, created_at
       FROM tinulung_order_photos WHERE order_id = $1 ORDER BY photo_type`,
    [orderId],
  );
  return rows.map((r) => serializeOrderPhoto(r, orderId));
}

// Anti-IDOR dari SATU pembacaan sesi (bukan tiga query terpisah):
// admin semua; pelanggan hanya order miliknya (customer_id = user id sesi);
// driver hanya order yang ditugaskan padanya (driver_id sesi).
async function canView(request, order) {
  const user = await getSessionUser(request);
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.role === "CUSTOMER" && order.customer_id === user.id) return true;
  if (user.role === "DRIVER" && user.driver_id && order.driver_id === user.driver_id) return true;
  return false;
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  try {
    // Sweep SEARCHING oportunistik (temuan kritis 2, ter-throttle
    // ±20 detik/instance, best-effort) SEBELUM order dibaca: order
    // yang lewat batas pencarian sudah CANCELLED NO_DRIVER (+
    // refund) saat detail ini dibaca, bukan SEARCHING basi yang
    // baru berubah pada polling berikutnya.
    await maybeSweepSearching();
    let order = await loadOrder(id);
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    if (!(await canView(request, order))) {
      return fail(serverErr(lang, "srv.order.forbidden_view"), 403, "FORBIDDEN");
    }
    // Batch C expire lazy: order T-Food PENDING yang deadline
    // respons warungnya lewat dibatalkan (+ refund) saat detail
    // dibaca, supaya layar pelanggan tidak menunggu cron berikutnya
    // untuk melihat order batal. Balapan aman (kunci baris di
    // expireMerchantPending).
    if (isMerchantPendingExpired(order)) {
      const { expired } = await withTransaction((client) =>
        expireMerchantPending(client, { orderId: id }),
      );
      if (expired.length > 0) {
        await publishOrderEvent({
          orderId: id,
          event: "order:status",
          payload: {
            status: "CANCELLED",
            merchant_status: "EXPIRED",
            version: expired[0].order?.version ?? null,
          },
        }).catch(() => {});
        order = (await loadOrder(id)) ?? order;
      }
    }
    const user = await getSessionUser(request);
    const admin = user?.role === "ADMIN";
    // Posisi driver terakhir: pelanggan hanya saat trip aktif (privasi —
    // di luar trip, lokasi driver bukan urusan pelanggan); driver yang
    // ditugaskan & admin selalu.
    let driverLocation = null;
    if (order.driver_id && order.driver_last_lat != null) {
      const isAssignedDriver = user?.role === "DRIVER" && user.driver_id === order.driver_id;
      const showToCustomer =
        user?.role === "CUSTOMER" && CHAT_ACTIVE_STATUSES.includes(order.status);
      if (admin || isAssignedDriver || showToCustomer) {
        driverLocation = driverLocationPayload({
          last_lat: order.driver_last_lat,
          last_lng: order.driver_last_lng,
          last_location_at: order.driver_last_location_at,
          last_bearing: order.driver_last_bearing,
        });
      }
    }
    const isAssignedDriver = user?.role === "DRIVER" && user.driver_id === order.driver_id;
    // Sumber potongan Tunai hanya untuk driver yang ditugaskan/admin
    // — pelanggan tidak pernah menerima info saldo/potongan driver.
    const cashCommission =
      admin || isAssignedDriver ? await readCashCommission(query, id) : null;
    return ok({ order: serializeOrder(order, { admin, driverLocation, photos: await loadOrderPhotos(id), driverPhoto: admin || user?.role === "CUSTOMER", driverMoney: isAssignedDriver, cashCommission }) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const toStatus = String(body.to_status ?? "").trim().toUpperCase();
  const version = Number(body.version);
  if (!toStatus || !Number.isInteger(version)) {
    return fail(serverErr(lang, "srv.order.patch_body_invalid"), 400, "INVALID_BODY");
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [id],
      );
      const order = rows[0];
      if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
      // Kepemilikan + peran dari sesi yang sama (bukan canView yang
      // membaca sesi lagi): pelanggan hanya order miliknya, driver
      // hanya order yang ditugaskan padanya. ADMIN/MERCHANT sudah
      // ditolak requireCustomerOrDriver di atas.
      const actor = auth.customer
        ? { id: auth.customer.id, role: "CUSTOMER" }
        : { id: auth.driver?.id ?? null, role: "DRIVER" };
      const isParty =
        actor.role === "CUSTOMER"
          ? order.customer_id === actor.id
          : actor.id != null && order.driver_id === actor.id;
      if (!isParty) {
        return { error: fail(serverErr(lang, "srv.order.forbidden_edit"), 403, "FORBIDDEN") };
      }
      // Matriks transisi per peran (Paket B #2): pelanggan tidak
      // bisa lagi mendorong trip-nya sendiri sampai COMPLETED.
      const guard = checkRoleTransition(actor.role, order.status, toStatus);
      if (!guard.ok && guard.reason === "ROLE") {
        return {
          error: fail(
            serverErr(lang, "srv.order.transition_forbidden_role", { to: toStatus }),
            403,
            "FORBIDDEN_TRANSITION",
          ),
        };
      }
      if (!guard.ok) {
        return {
          error: fail(
            toStatus === "CANCELLED"
              ? serverErr(lang, "srv.order.cannot_cancel_status", { status: order.status })
              : serverErr(lang, "srv.order.transition_invalid", { from: order.status, to: toStatus }),
            409,
            "INVALID_TRANSITION",
          ),
        };
      }
      if (toStatus === "CANCELLED") {
        // Keputusan Andrea 12 Des 2026 (Jalur A #3): pelanggan
        // tidak batal sendiri sesudah warung menerima order
        // T-Food (ACCEPTED/PREPARING/READY) — lewat CS/admin
        // (POST /cancel sebagai admin). Sama seperti POST /cancel.
        if (actor.role === "CUSTOMER" && customerCancelBlockedByMerchant(order)) {
          return {
            error: fail(
              serverErr(lang, "srv.order.cannot_cancel_merchant_accepted"),
              409,
              "MERCHANT_ALREADY_ACCEPTED",
            ),
          };
        }
        // Batal via PATCH: cancelOrderInTx yang sama dengan
        // POST /cancel (refund Saldo + voucher kembali). version
        // wajib cocok — sebelumnya batal melewati cek ini.
        if (order.version !== version) {
          return {
            error: fail(
              serverErr(lang, "srv.order.version_conflict_send", { version: order.version }),
              409,
              "VERSION_CONFLICT",
            ),
          };
        }
        const { order: updated } = await cancelOrderInTx(client, order, actor);
        return { data: { order: serializeOrder(updated, { admin: await isAdmin(request) }) } };
      }
      // Foto bukti wajib (aturan Andrea 11 Des 2026, migrasi 018):
      // layanan antar/belanja/makanan harus punya foto PICKUP sebelum
      // mulai perjalanan (IN_TRIP) dan foto DELIVERY sebelum selesai
      // (COMPLETED). Layanan penumpang tidak wajib foto.
      if (
        orderNeedsPhotos(order.service_type) &&
        (toStatus === "IN_TRIP" || toStatus === "COMPLETED")
      ) {
        const needType = toStatus === "IN_TRIP" ? "PICKUP" : "DELIVERY";
        const has = await client.query(
          "SELECT 1 FROM tinulung_order_photos WHERE order_id = $1 AND photo_type = $2 LIMIT 1",
          [id, needType],
        );
        if (has.rows.length === 0) {
          return {
            error: fail(
              serverErr(
                lang,
                needType === "PICKUP"
                  ? "srv.order.photo_pickup_required"
                  : "srv.order.photo_delivery_required",
                { service: order.service_type },
              ),
              409,
              needType === "PICKUP" ? "PHOTO_PICKUP_REQUIRED" : "PHOTO_DELIVERY_REQUIRED",
            ),
          };
        }
      }
      // Harga barang sebenarnya wajib diisi driver sebelum order
      // selesai (ITEM 6, 11 Des 2026): bila ada tahan perkiraan barang
      // (Saldo + T-Mart/T-Shop + perkiraan > 0), settle butuh
      // fare_snapshot.goods_actual — tanpa itu trip tidak bisa selesai
      // (settleOrderPayment juga melempar GOODS_PRICE_REQUIRED sebagai
      // jaring pengaman). Order lama tanpa tahan barang lolos begitu
      // saja (tidak ada yang di-settle).
      if (toStatus === "COMPLETED") {
        const shopping = order.service_type === "T-Mart" || order.service_type === "T-Shop";
        if (shopping && order.payment_method === "Saldo" && (Number(order.goods_estimate) || 0) > 0) {
          const goodsHold = await client.query(
            "SELECT 1 FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
            [`pay:${id}:goods:hold`],
          );
          if (goodsHold.rows.length > 0) {
            let snap = order.fare_snapshot;
            if (typeof snap === "string") {
              try {
                snap = JSON.parse(snap);
              } catch {
                snap = null;
              }
            }
            if (snap?.goods_actual == null) {
              return {
                error: fail(serverErr(lang, "srv.order.goods_price_required"), 409, "GOODS_PRICE_REQUIRED"),
              };
            }
          }
        }
      }
      if (order.version !== version) {
        return {
          error: fail(
            serverErr(lang, "srv.order.version_conflict_send", { version: order.version }),
            409,
            "VERSION_CONFLICT",
          ),
        };
      }
      const updated = await client.query(
        `UPDATE tinulung_orders
            SET status = $1, version = version + 1, updated_at = now()
          WHERE id = $2 AND version = $3
          RETURNING *`,
        [toStatus, id, version],
      );
      if (updated.rows.length === 0) {
        return {
          error: fail(serverErr(lang, "srv.order.version_conflict"), 409, "VERSION_CONFLICT"),
        };
      }
      // Order SELESAI -> beri poin ke pelanggan di dalam SAVEPOINT
      // (inspeksi 22): tanpa savepoint, error DB saat catat poin
      // membatalkan SELURUH transaksi Postgres sehingga settle/log
      // sesudahnya ikut gagal; error non-DB sebaliknya hilang
      // diam-diam. Dengan savepoint transisi tetap sah, dan poin
      // yang terlewat dicatat ulang oleh rekonsiliasi GET /points
      // (idempoten per order) — tidak hilang, tidak dobel.
      if (toStatus === "COMPLETED") {
        await client.query("SAVEPOINT award_order_points");
        try {
          await awardOrderPoints(client, updated.rows[0]);
          await client.query("RELEASE SAVEPOINT award_order_points");
        } catch (err) {
          await client.query("ROLLBACK TO SAVEPOINT award_order_points").catch(() => {});
          await client.query("RELEASE SAVEPOINT award_order_points").catch(() => {});
          console.error("[tinulung] gagal memberi poin order, direkonsiliasi GET /points", id, err.message);
        }
      }
      // Order SELESAI + bayar Saldo di awal (Andrea 11 Des 2026): pelanggan
      // sudah dipotong saat pesan; di sini sistem otomatis membagi tarif
      // ke driver + Tinulung. Gagal settle = transisi gagal (order tetap
      // IN_TRIP, driver bisa coba lagi) — lebih aman daripada trip selesai
      // tanpa driver dibayar.
      let cashCommission = null;
      if (toStatus === "COMPLETED") {
        const settled = await settleOrderPayment(client, updated.rows[0]);
        cashCommission = settled?.cash_commission ?? null;
      }
      await writeStateLog(client, {
        order_id: id,
        from_status: order.status,
        to_status: toStatus,
        actor_id: actor.id,
        actor_role: actor.role,
      });
      // Chat otomatis driver sampai (lihat header): sekali per order,
      // best-effort via SAVEPOINT supaya kegagalannya tidak
      // menggagalkan transisi ARRIVED yang sudah sah.
      let arrivedChatMessage = null;
      const updatedOrder = updated.rows[0];
      if (
        order.status === "ASSIGNED" &&
        toStatus === "ARRIVED" &&
        updatedOrder.driver_id &&
        updatedOrder.customer_id &&
        moderateChatMessage(ARRIVED_AUTO_MESSAGE).ok
      ) {
        await client.query("SAVEPOINT arrived_auto_chat");
        try {
          const existing = await client.query(
            `SELECT COUNT(*)::int AS total FROM tinulung_chat_messages
              WHERE order_id = $1 AND sender_role = 'DRIVER' AND message = $2`,
            [id, ARRIVED_AUTO_MESSAGE],
          );
          if (
            shouldSendArrivedAutoMessage({
              fromStatus: order.status,
              toStatus,
              existingAutoCount: existing.rows[0]?.total ?? 0,
            })
          ) {
            const inserted = await client.query(
              `INSERT INTO tinulung_chat_messages
                 (order_id, sender_id, sender_role, receiver_id, message, is_read)
               VALUES ($1, $2, 'DRIVER', $3, $4, false)
               RETURNING id, order_id, sender_id, sender_role, message,
                         is_read, attachment_type, attachment_name,
                         attachment_mime, attachment_size_bytes, created_at`,
              [id, updatedOrder.driver_id, updatedOrder.customer_id, ARRIVED_AUTO_MESSAGE],
            );
            arrivedChatMessage = serializeChatMessage(inserted.rows[0], id);
          }
          await client.query("RELEASE SAVEPOINT arrived_auto_chat");
        } catch (err) {
          await client.query("ROLLBACK TO SAVEPOINT arrived_auto_chat").catch(() => {});
          await client.query("RELEASE SAVEPOINT arrived_auto_chat").catch(() => {});
          console.error("[tinulung] gagal kirim chat otomatis sampai order", id, err.message);
        }
      }
      return {
        data: {
          order: serializeOrder(updated.rows[0], {
            admin: await isAdmin(request),
            driverMoney: actor.role === "DRIVER",
            cashCommission,
          }),
          // Sumber potongan Tunai untuk ringkasan selesai-trip driver
          // (null untuk Saldo/QRIS — tidak dipotong dari saldo).
          cash_commission: cashCommission,
        },
        arrivedChatMessage,
      };
    });
    if (result.error) return result.error;
    // Transisi berhasil dicatat -> beri tahu kedua pihak lewat realtime
    // (best-effort; publish gagal tidak membatalkan transisi yang sah).
    const changed = result.data?.order;
    if (changed) {
      await publishOrderEvent({
        orderId: id,
        event: "order:status",
        payload: {
          status: changed.status,
          version: changed.version ?? null,
          updated_at: changed.updated_at ?? null,
        },
      });
    }
    // Pesan otomatis "sudah sampai" diteruskan ke customer lewat
    // realtime yang sama seperti chat manual (best-effort; pesan
    // sudah tersimpan dan terbaca lewat GET chat / polling /events).
    if (result.arrivedChatMessage) {
      await publishOrderEvent({
        orderId: id,
        event: "chat:message",
        payload: { message: result.arrivedChatMessage },
      });
    }
    return ok(result.data);
  } catch (err) {
    if (err.code === "GOODS_PRICE_REQUIRED") {
      return fail(serverErr(lang, "srv.order.goods_price_required"), 409, "GOODS_PRICE_REQUIRED");
    }
    if (err.code === "INVALID_TRANSITION" || err.code === "VERSION_CONFLICT") {
      return fail(
        serverErr(
          lang,
          err.code === "VERSION_CONFLICT"
            ? "srv.order.changed_retry"
            : "srv.order.cannot_cancel",
        ),
        409,
        err.code,
      );
    }
    return dbErrorResponse(err, lang);
  }
}
