// POST /api/tinulung/gateway-tips/resolve — jalan keluar tip QRIS yang
// belum lunas (ITEM 16, 11 Des 2026). Layar selesai-trip
// (PostTripSummary) menampilkan tiga pilihan saat rating tercatat dengan
// tip_method='QRIS' dan tip_paid=false (invoice Duitku tidak dibayar /
// kedaluwarsa):
//   action='RETRY_QRIS'  — buat invoice QRIS BARU untuk nominal tip yang
//                          sama (nominal SELALU dari rating di DB, tidak
//                          pernah dari klien); invoice PENDING lama
//                          ditandai FAILED (superseded).
//   action='PAY_BALANCE' — potong Saldo pelanggan, kredit 100% ke driver
//                          (kunci ledger sama seperti tip Saldo di
//                          ratings/route.js: debit `tip:<order_id>`,
//                          kredit `tip:<order_id>:driver`).
//   action='CANCEL'      — tip dihapus (tip=0, tip_paid=true); banner
//                          menunggu pembayaran hilang.
// Body: { order_id, action }.
//
// ATURAN UANG (wajib):
//   * Driver dikreditkan tepat satu kali; pelanggan tidak ditagih dua
//     kali. Kunci baris rating (FOR UPDATE) menyerialkan endpoint ini
//     dengan callback Duitku (creditGatewayTip di tinulung-gateway.js
//     mengunci baris tip lalu rating; di sini urutannya order -> baris
//     tip -> rating, konsisten tip-sebelum-rating supaya tidak deadlock).
//   * Bila pelanggan beralih ke Saldo / membatalkan lalu invoice QRIS
//     lama ternyata tetap dibayar, callback belakangan TIDAK mengkredit
//     driver lagi — jumlahnya kembali ke Saldo pelanggan (lihat
//     creditGatewayTip: keputusan berdasarkan keadaan rating, bukan
//     status baris invoice; status FAILED di sini hanya berarti
//     "invoice ini tidak lagi ditagih", bukan "uang yang terlanjur
//     masuk hangus").
//   * Saldo tidak cukup -> 402 INSUFFICIENT_BALANCE, tip tetap belum
//     lunas, tidak ada potongan sebagian (cek saldo sebelum menulis apa
//     pun — withTransaction hanya rollback bila throw).
//   * Idempoten: bila tip ternyata sudah lunas / sudah dibatalkan
//     (mis. klik ganda, atau callback lunas duluan), jawab ok
//     { already: true, rating } tanpa memindahkan uang lagi.
// Anti-IDOR: hanya pelanggan pemilik order COMPLETED itu; order milik
// orang lain dijawab 404 yang sama seperti order tidak ada.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
  ledgerBalance,
  insertLedger,
  lockCustomerWallet,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../lib/tinulung-db.js";
import {
  getDuitkuConfig,
  duitkuCreateInvoice,
  newTipMerchantOrderId,
  isMissingTableError,
} from "../../../../lib/tinulung-gateway.js";

const ACTIONS = ["RETRY_QRIS", "PAY_BALANCE", "CANCEL"];

// Tip QRIS yang masih menunggu pembayaran pada rating pelanggan ini.
function isPendingQrisTip(rating) {
  return Boolean(
    rating &&
      Number(rating.tip) > 0 &&
      rating.tip_method === "QRIS" &&
      rating.tip_paid === false,
  );
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const orderId = body.order_id;
  const action = body.action;
  if (!orderId) return fail(serverErr(lang, "srv.order.id_required"), 400, "INVALID_BODY");
  if (!ACTIONS.includes(action)) {
    return fail(serverErr(lang, "srv.rating.tip_action_invalid"), 400, "INVALID_ACTION");
  }
  const customerId = auth.customer.id;

  // RETRY_QRIS: buat invoice Duitku DULU di luar transaksi (pola
  // ratings/route.js) — pra-cek order + rating supaya tidak membuat
  // invoice untuk tip yang jelas tidak menunggu pembayaran; transaksi
  // di bawah memeriksa ulang dengan kunci baris (otoritas akhir).
  // Invoice yang terlanjur dibuat lalu transaksi menolak tidak pernah
  // diberikan URL-nya ke pelanggan, jadi tidak bisa dibayar.
  let qrisInvoice = null;
  let qrisMerchantOrderId = null;
  if (action === "RETRY_QRIS") {
    let preRating;
    try {
      const { rows: preOrders } = await query(
        "SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1",
        [orderId],
      );
      const preOrder = preOrders[0];
      if (!preOrder || preOrder.customer_id !== customerId) {
        return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
      }
      if (preOrder.status !== "COMPLETED") {
        return fail(serverErr(lang, "srv.rating.only_completed"), 409, "INVALID_STATUS");
      }
      const { rows: preRatings } = await query(
        `SELECT * FROM tinulung_ratings
          WHERE order_id = $1 AND reviewer_id = $2 AND reviewer_role = 'CUSTOMER'
          LIMIT 1`,
        [orderId, customerId],
      );
      preRating = preRatings[0];
      if (!preRating) {
        return fail(serverErr(lang, "srv.rating.tip_not_pending"), 409, "TIP_NOT_PENDING");
      }
      if (!isPendingQrisTip(preRating)) {
        // Sudah lunas / dibatalkan — idempoten, tanpa invoice baru.
        return ok({ already: true, rating: preRating });
      }
      // Probe tabel tip sebelum membuat invoice (migrasi 025).
      await query("SELECT 1 FROM tinulung_gateway_tips LIMIT 1");
    } catch (err) {
      if (isMissingTableError(err)) {
        return fail(serverErr(lang, "srv.rating.tip_table_missing"), 503, "GATEWAY_TIP_TABLE_MISSING");
      }
      return dbErrorResponse(err, lang);
    }
    if (!getDuitkuConfig()) {
      return fail(
        serverErr(lang, "srv.rating.tip_retry_gateway_not_configured"),
        503,
        "GATEWAY_NOT_CONFIGURED",
      );
    }
    const origin = new URL(request.url).origin;
    qrisMerchantOrderId = newTipMerchantOrderId();
    try {
      qrisInvoice = await duitkuCreateInvoice({
        amount: Number(preRating.tip),
        merchantOrderId: qrisMerchantOrderId,
        productDetails: `Tip driver Tinulung order ${orderId}`,
        email: String(auth.customer?.email ?? ""),
        callbackUrl: `${origin}/api/tinulung/wallet/duitku-callback`,
        returnUrl: `${origin}/dashboard/aktivitas?tip=${qrisMerchantOrderId}`,
        paymentMethod: "SP", // kanal QRIS Duitku
      });
    } catch {
      return fail(
        serverErr(lang, "srv.rating.tip_retry_invoice_failed"),
        503,
        "GATEWAY_INVOICE_FAILED",
      );
    }
    if (!qrisInvoice?.paymentUrl) {
      return fail(
        serverErr(lang, "srv.rating.tip_retry_invoice_failed"),
        503,
        "GATEWAY_INVOICE_FAILED",
      );
    }
  }

  try {
    const result = await withTransaction(async (client) => {
      const { rows: orderRows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [orderId],
      );
      const order = orderRows[0];
      if (!order || order.customer_id !== customerId) {
        return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
      }
      if (order.status !== "COMPLETED") {
        return { error: fail(serverErr(lang, "srv.rating.only_completed"), 409, "INVALID_STATUS") };
      }
      // Kunci baris-baris invoice tip order ini SEBELUM rating — urutan
      // kunci yang sama dengan callback Duitku (tip -> rating).
      // Tabel bisa belum ada (migrasi 025) untuk PAY_BALANCE/CANCEL:
      // tip QRIS tidak mungkin tercatat tanpa tabel itu, jadi rating
      // yang menunggu pembayaran pun tidak ada; biarkan query melempar
      // dan ditangani sebagai 503 di bawah.
      await client.query(
        "SELECT id FROM tinulung_gateway_tips WHERE order_id = $1 FOR UPDATE",
        [orderId],
      );
      const { rows: ratingRows } = await client.query(
        `SELECT * FROM tinulung_ratings
          WHERE order_id = $1 AND reviewer_id = $2 AND reviewer_role = 'CUSTOMER'
          FOR UPDATE`,
        [orderId, customerId],
      );
      const rating = ratingRows[0];
      if (!rating) {
        return { error: fail(serverErr(lang, "srv.rating.tip_not_pending"), 409, "TIP_NOT_PENDING") };
      }
      if (!isPendingQrisTip(rating)) {
        // Sudah lunas (Saldo/QRIS) atau sudah dibatalkan — jangan
        // pindahkan uang lagi; kembalikan rating terkini supaya UI
        // bisa memperbarui banner.
        return { data: { already: true, rating } };
      }
      const tip = Number(rating.tip);
      const driverId = rating.reviewed_id;

      // Cek Saldo SEBELUM menulis apa pun (tidak ada potongan sebagian).
      if (action === "PAY_BALANCE") {
        // Kunci Saldo pelanggan sebelum cek (audit 6) — pola yang
        // sama dengan charge order/tip/penarikan: cek + debit tip
        // terserialisasi per pelanggan, saldo tidak bisa minus.
        // Diambil sesudah kunci order/tip/rating, kunci terakhir.
        await lockCustomerWallet(client, customerId);
        const balance = await ledgerBalance(client, `CUSTOMER_WALLET:${customerId}`);
        if (balance < tip) {
          return {
            error: fail(
              serverErr(lang, "srv.wallet.pay_insufficient", {
                balance: balance.toLocaleString("id-ID"),
                total: tip.toLocaleString("id-ID"),
              }),
              402,
              "INSUFFICIENT_BALANCE",
            ),
          };
        }
      }

      // Invoice PENDING lama tidak lagi ditagih, apa pun jalan keluarnya.
      // Status FAILED di sini = superseded/dibatalkan pelanggan; bila
      // invoice itu ternyata tetap dibayar, callback mengembalikan
      // jumlahnya ke Saldo pelanggan (creditGatewayTip).
      await client.query(
        `UPDATE tinulung_gateway_tips
            SET status = 'FAILED',
                gateway_payload = gateway_payload || jsonb_build_object('superseded_by', $2::text)
          WHERE order_id = $1 AND status = 'PENDING'`,
        [orderId, action],
      );

      if (action === "RETRY_QRIS") {
        await client.query(
          `INSERT INTO tinulung_gateway_tips
             (order_id, customer_id, driver_id, gateway, merchant_order_id, amount, status, payment_url, gateway_reference)
           VALUES ($1,$2,$3,'duitku',$4,$5,'PENDING',$6,$7)`,
          [orderId, customerId, driverId, qrisMerchantOrderId, tip, qrisInvoice.paymentUrl, qrisInvoice.reference ?? null],
        );
        return { data: { rating, payment_url: qrisInvoice.paymentUrl } };
      }

      if (action === "PAY_BALANCE") {
        await insertLedger(client, {
          account: `CUSTOMER_WALLET:${customerId}`,
          ref_type: "TIP",
          ref_id: orderId,
          debit: tip,
          idempotency_key: `tip:${orderId}`,
          description: `Tip order ${orderId} dari Saldo`,
        });
        await insertLedger(client, {
          account: `DRIVER_PAYABLE:${driverId}`,
          ref_type: "TIP",
          ref_id: orderId,
          credit: tip,
          idempotency_key: `tip:${orderId}:driver`,
          description: `Tip order ${orderId} (100% untuk driver)`,
        });
        const { rows: updated } = await client.query(
          `UPDATE tinulung_ratings
              SET tip_method = 'BALANCE', tip_paid = true
            WHERE id = $1
            RETURNING *`,
          [rating.id],
        );
        return { data: { rating: updated[0] } };
      }

      // CANCEL — kembali ke keadaan "tanpa tip" seperti rating tanpa tip.
      const { rows: updated } = await client.query(
        `UPDATE tinulung_ratings
            SET tip = 0, tip_method = 'BALANCE', tip_paid = true
          WHERE id = $1
          RETURNING *`,
        [rating.id],
      );
      return { data: { rating: updated[0] } };
    });
    if (result.error) return result.error;
    return ok(result.data);
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail(serverErr(lang, "srv.rating.tip_table_missing"), 503, "GATEWAY_TIP_TABLE_MISSING");
    }
    return dbErrorResponse(err, lang);
  }
}
