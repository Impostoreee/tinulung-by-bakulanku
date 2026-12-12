// POST /api/tinulung/ratings — beri rating pasca-perjalanan.
// GET  /api/tinulung/ratings?driver_id= — PUBLIK, agregat saja:
//      rata-rata + jumlah ulasan. Komentar/tags/tip per ulasan TIDAK
//      dikembalikan: komentar belum punya moderasi, dan jumlah/metode/
//      status lunas tip adalah data transaksi pihak lain (inspeksi
//      #20). Rincian per order hanya lewat ?order_id= oleh pihak order.
// Aturan: hanya order COMPLETED; satu reviewer satu rating per order;
// tidak boleh menilai diri sendiri; stars 1–5; tags + comment + tip opsional.
// Rating driver di tabel drivers dihitung ulang dari tabel ratings.
// Perbaikan 11 Des 2026: kolom penilai adalah reviewed_id (bukan
// reviewee_id — rute sempat memakai nama yang salah sehingga rating tidak
// pernah bisa tersimpan). Tip punya cara bayar tip_method (CASH/BALANCE);
// tip Saldo dipotong dari Saldo pelanggan dan 100% ke driver.
import {
  ok,
  fail,
  readJson,
  pagination,
  pageMeta,
  dbErrorResponse,
  ledgerBalance,
  insertLedger,
  lockCustomerWallet,
} from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { requireCustomerOrDriver, getCustomer, getDriver } from "../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../lib/tinulung-db.js";
import {
  getDuitkuConfig,
  duitkuCreateInvoice,
  newTipMerchantOrderId,
  isMissingTableError,
} from "../../../lib/tinulung-gateway.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const orderId = body.order_id;
  const stars = Number(body.stars);
  if (!orderId) return fail(serverErr(lang, "srv.order.id_required"), 400, "INVALID_BODY");
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return fail(serverErr(lang, "srv.rating.stars_invalid"), 400, "INVALID_STARS");
  }
  const tags = Array.isArray(body.tags) ? body.tags.map(String).slice(0, 10) : [];
  const comment = body.comment ? String(body.comment).slice(0, 1000) : null;
  const tip = body.tip != null ? Math.max(0, Math.round(Number(body.tip))) : 0;
  if (body.tip != null && !Number.isFinite(Number(body.tip))) {
    return fail(serverErr(lang, "srv.rating.tip_invalid"), 400, "INVALID_TIP");
  }
  // Cara bayar tip (kartu tip layar selesai-trip, 11 Des 2026; Tunai
  // DIHAPUS atas keputusan Andrea 11 Des 10:55 WIB — hanya Saldo + QRIS):
  // BALANCE = dipotong dari Saldo pelanggan, 100% ke driver tanpa
  // potongan komisi (langsung lunas). QRIS = invoice Duitku; 100% ke
  // driver setelah callback terverifikasi diterima (tip_paid=false
  // sampai lunas).
  const tipMethod = body.tip_method === "QRIS" ? "QRIS" : "BALANCE";

  const reviewer = auth.customer
    ? { id: auth.customer.id, role: "CUSTOMER" }
    : { id: auth.driver.id, role: "DRIVER" };

  // Tip QRIS: buat invoice Duitku DULU (di luar transaksi) — bila gateway
  // belum terkonfigurasi / invoice gagal, rating TIDAK disimpan sama
  // sekali (pelanggan bisa kirim ulang dengan Saldo). Pra-cek order di
  // luar transaksi supaya tidak membuat invoice untuk order yang jelas
  // tidak layak; transaksi di bawah tetap memeriksa ulang dengan kunci
  // baris (otoritas akhir). Invoice yang terlanjur dibuat lalu transaksi
  // gagal tidak memindahkan uang (kedaluwarsa tanpa dibayar).
  let qrisInvoice = null;
  let qrisMerchantOrderId = null;
  if (tip > 0 && tipMethod === "QRIS" && reviewer.role === "CUSTOMER") {
    try {
      const { rows: preRows } = await query("SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1", [orderId]);
      const preOrder = preRows[0];
      if (!preOrder) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
      if (preOrder.status !== "COMPLETED") {
        return fail(serverErr(lang, "srv.rating.only_completed"), 409, "INVALID_STATUS");
      }
      if (preOrder.customer_id !== reviewer.id) {
        return fail(serverErr(lang, "srv.rating.only_owner"), 403, "FORBIDDEN");
      }
      if (!preOrder.driver_id) {
        return fail(serverErr(lang, "srv.rating.no_reviewee"), 409, "NO_REVIEWEE");
      }
      const { rows: dupRows } = await query(
        "SELECT id FROM tinulung_ratings WHERE order_id = $1 AND reviewer_id = $2 LIMIT 1",
        [orderId, reviewer.id],
      );
      if (dupRows.length > 0) {
        return fail(serverErr(lang, "srv.rating.duplicate"), 409, "DUPLICATE_RATING");
      }
    } catch (err) {
      return dbErrorResponse(err, lang);
    }
    if (!getDuitkuConfig()) {
      return fail(serverErr(lang, "srv.rating.tip_gateway_not_configured"), 503, "GATEWAY_NOT_CONFIGURED");
    }
    const origin = new URL(request.url).origin;
    qrisMerchantOrderId = newTipMerchantOrderId();
    try {
      qrisInvoice = await duitkuCreateInvoice({
        amount: tip,
        merchantOrderId: qrisMerchantOrderId,
        productDetails: `Tip driver Tinulung order ${orderId}`,
        email: String(auth.customer?.email ?? ""),
        callbackUrl: `${origin}/api/tinulung/wallet/duitku-callback`,
        returnUrl: `${origin}/dashboard/aktivitas?tip=${qrisMerchantOrderId}`,
        paymentMethod: "SP", // kanal QRIS Duitku
      });
    } catch {
      return fail(serverErr(lang, "srv.rating.tip_gateway_invoice_failed"), 503, "GATEWAY_INVOICE_FAILED");
    }
    if (!qrisInvoice?.paymentUrl) {
      return fail(serverErr(lang, "srv.rating.tip_gateway_invoice_failed"), 503, "GATEWAY_INVOICE_FAILED");
    }
    // Probe tabel tip SEBELUM transaksi — withTransaction hanya rollback
    // bila throw, jadi gagal insert baris tip di tengah transaksi akan
    // menyimpan rating walau dilaporkan gagal.
    try {
      await query("SELECT 1 FROM tinulung_gateway_tips LIMIT 1");
    } catch (err) {
      if (isMissingTableError(err)) {
        return fail(serverErr(lang, "srv.rating.tip_table_missing"), 503, "GATEWAY_TIP_TABLE_MISSING");
      }
      throw err;
    }
  }

  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [orderId],
      );
      const order = rows[0];
      if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
      if (order.status !== "COMPLETED") {
        return { error: fail(serverErr(lang, "srv.rating.only_completed"), 409, "INVALID_STATUS") };
      }
      let revieweeId;
      if (reviewer.role === "CUSTOMER") {
        if (order.customer_id !== reviewer.id) {
          return { error: fail(serverErr(lang, "srv.rating.only_owner"), 403, "FORBIDDEN") };
        }
        revieweeId = order.driver_id;
      } else {
        if (order.driver_id !== reviewer.id) {
          return { error: fail(serverErr(lang, "srv.rating.only_driver"), 403, "FORBIDDEN") };
        }
        revieweeId = order.customer_id;
      }
      if (!revieweeId) return { error: fail(serverErr(lang, "srv.rating.no_reviewee"), 409, "NO_REVIEWEE") };
      if (revieweeId === reviewer.id) {
        return { error: fail(serverErr(lang, "srv.rating.self"), 400, "SELF_RATING") };
      }
      const dup = await client.query(
        "SELECT id FROM tinulung_ratings WHERE order_id = $1 AND reviewer_id = $2 LIMIT 1",
        [orderId, reviewer.id],
      );
      if (dup.rows.length > 0) {
        return { error: fail(serverErr(lang, "srv.rating.duplicate"), 409, "DUPLICATE_RATING") };
      }
      // Tip via Saldo (hanya bila penilai adalah pelanggan): cek saldo
      // SEBELUM insert — withTransaction hanya rollback bila throw, jadi
      // cek saldo setelah insert akan menyimpan rating walau gagal bayar.
      if (tip > 0 && tipMethod === "BALANCE" && reviewer.role === "CUSTOMER") {
        // Kunci Saldo pelanggan sebelum cek (audit 6): tip vs order/
        // penarikan bersamaan tidak boleh sama-sama lolos cek saldo
        // yang sama sampai saldo minus. Kunci advisory transaksi ini
        // ditahan sampai debit tip di bawah ikut ter-commit.
        await lockCustomerWallet(client, reviewer.id);
        const balance = await ledgerBalance(client, `CUSTOMER_WALLET:${reviewer.id}`);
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
      // tip_paid: Saldo langsung lunas; QRIS lunas saat callback; tanpa
      // tip selalu true (tidak ada yang dibayar).
      const tipPaid = tip <= 0 || tipMethod === "BALANCE";
      const { rows: inserted } = await client.query(
        `INSERT INTO tinulung_ratings
           (order_id, reviewer_id, reviewer_role, reviewed_id, stars, tags, comment, tip, tip_method, tip_paid)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [orderId, reviewer.id, reviewer.role, revieweeId, stars, tags, comment, tip, tipMethod, tipPaid],
      );
      // Catat invoice tip QRIS (PENDING) dalam transaksi yang sama dengan
      // rating — bila insert ini gagal, rating ikut batal (transaksi).
      // Tabel sudah di-probe sebelum transaksi (lihat di atas).
      if (tip > 0 && tipMethod === "QRIS" && reviewer.role === "CUSTOMER") {
        await client.query(
          `INSERT INTO tinulung_gateway_tips
             (order_id, customer_id, driver_id, gateway, merchant_order_id, amount, status, payment_url, gateway_reference)
           VALUES ($1,$2,$3,'duitku',$4,$5,'PENDING',$6,$7)`,
          [orderId, reviewer.id, revieweeId, qrisMerchantOrderId, tip, qrisInvoice.paymentUrl, qrisInvoice.reference ?? null],
        );
      }
      // Pergerakan uang tip Saldo: potong Saldo pelanggan, kreditkan 100%
      // ke DRIVER_PAYABLE (tanpa komisi). Idempotency key per order —
      // rating tidak bisa dua kali, jadi tip tidak bisa ganda.
      if (tip > 0 && tipMethod === "BALANCE" && reviewer.role === "CUSTOMER") {
        await insertLedger(client, {
          account: `CUSTOMER_WALLET:${reviewer.id}`,
          ref_type: "TIP",
          ref_id: orderId,
          debit: tip,
          idempotency_key: `tip:${orderId}`,
          description: `Tip order ${orderId} dari Saldo`,
        });
        await insertLedger(client, {
          account: `DRIVER_PAYABLE:${revieweeId}`,
          ref_type: "TIP",
          ref_id: orderId,
          credit: tip,
          idempotency_key: `tip:${orderId}:driver`,
          description: `Tip order ${orderId} (100% untuk driver)`,
        });
      }
      // Agregasi rating driver (hanya bila yang dinilai adalah driver).
      if (reviewer.role === "CUSTOMER") {
        await client.query(
          `UPDATE tinulung_drivers d
              SET rating_avg = sub.avg, rating_count = sub.cnt
             FROM (
               SELECT AVG(stars)::numeric(3,2) AS avg, COUNT(*)::int AS cnt
                 FROM tinulung_ratings WHERE reviewed_id = $1
             ) sub
            WHERE d.id = $1`,
          [revieweeId],
        );
      }
      return { data: { rating: inserted[0], payment_url: qrisInvoice?.paymentUrl ?? null } };
    });
    if (result.error) return result.error;
    return ok(result.data, 201);
  } catch (err) {
    if (err.code === "23505") return fail(serverErr(lang, "srv.rating.duplicate"), 409, "DUPLICATE_RATING");
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request) {
  const lang = await getServerLang();
  const params = new URL(request.url).searchParams;
  const driverId = params.get("driver_id");
  const orderId = params.get("order_id");
  if (!driverId && !orderId) {
    return fail(serverErr(lang, "srv.rating.params_required"), 400, "INVALID_BODY");
  }
  const { page, limit, offset } = pagination(params);
  try {
    if (driverId) {
      const agg = await query(
        `SELECT COALESCE(AVG(stars), 0)::numeric(3,2) AS rating_avg,
                COUNT(*)::int AS rating_count
           FROM tinulung_ratings WHERE reviewed_id = $1`,
        [driverId],
      );
      // Agregat saja (inspeksi #20): tanpa baris ulasan, komentar,
      // tags, maupun tip. ratings: [] + pagination dipertahankan
      // supaya bentuk respons lama tidak pecah di klien.
      return ok({
        driver_id: driverId,
        rating_avg: Number(agg.rows[0]?.rating_avg ?? 0),
        rating_count: agg.rows[0]?.rating_count ?? 0,
        ratings: [],
        pagination: pageMeta(page, limit, agg.rows[0]?.rating_count ?? 0),
      });
    }
    // Riwayat rating satu order — hanya pihak order itu.
    const auth = await requireCustomerOrDriver(request);
    if (auth.error) return auth.error;
    const { rows: orders } = await query("SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1", [orderId]);
    const order = orders[0];
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    const customer = await getCustomer(request);
    const driver = await getDriver(request);
    const allowed =
      (customer && order.customer_id === customer.id) ||
      (driver && order.driver_id === driver.id);
    if (!allowed) return fail(serverErr(lang, "srv.rating.forbidden_view"), 403, "FORBIDDEN");
    const { rows } = await query(
      `SELECT reviewer_role, stars, tags, comment, tip, tip_method, tip_paid, created_at
         FROM tinulung_ratings WHERE order_id = $1 ORDER BY created_at ASC`,
      [orderId],
    );
    return ok({ order_id: orderId, ratings: rows });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
