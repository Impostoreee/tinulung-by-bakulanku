// POST /api/tinulung/wallet/pay — bayar order dari Saldo Bakulanku.
// Dipanggil setelah order COMPLETED. Double-entry, satu transaksi:
//   - debit  CUSTOMER_WALLET:<customer_id>  sebesar total_fare
//   - credit DRIVER_PAYABLE:<driver_id>      (100 - komisi)% tarif penuh
//     sebelum diskon voucher (dibulatkan)
//   - credit PLATFORM                        komisi% (sisa, tanpa selisih Rp1),
//     bila diskon voucher membuat sisa ini negatif (subsidi Tinulung),
//     dicatat sebagai debit PLATFORM sebesar nilai mutlaknya;
//     ditambah entri terpisah ref_type APP_FEE sebesar biaya jasa
//     (Temuan 2, 11 Des 2026) supaya laporan bisa menampilkan
//     biaya jasa — total PLATFORM tidak berubah.
// Komisi mengikuti layanan: 5% biasa, 10% T-Delivere besar
// (Pickup/Box/Van/Engkel/CDD/Fuso, Andrea 11 Des 2026).
// Bagi hasil dari tarif penuh sebelum diskon voucher; Tinulung
// menanggung 100% potongan voucher (sementara) — Andrea 11 Des 2026
// 11:33 WIB.
// Idempotency: pay:<order_id> — 1 ride = 1 payment; replay mengembalikan
// hasil yang sama tanpa memotong dua kali.
// Respons TIDAK menyertakan bagi hasil driver (disembunyikan dari pelanggan).
import { ok, fail, readJson, ledgerBalance, insertLedger, orderAppFee, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getCommissionPercent, resolveServiceKey, splitDriverShare, orderFullFare } from "../../../../lib/tinulung-fare.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const orderId = body.order_id;
  if (!orderId) return fail(serverErr(lang, "srv.order.id_required"), 400, "INVALID_BODY");
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [orderId],
      );
      const order = rows[0];
      if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
      if (order.customer_id !== auth.customer.id) {
        return { error: fail(serverErr(lang, "srv.wallet.pay_only_owner"), 403, "FORBIDDEN") };
      }
      if (order.status !== "COMPLETED") {
        return {
          error: fail(serverErr(lang, "srv.wallet.pay_wrong_status", { status: order.status }), 409, "INVALID_STATUS"),
        };
      }
      if (!order.driver_id) {
        return { error: fail(serverErr(lang, "srv.wallet.pay_no_driver"), 409, "NO_DRIVER") };
      }
      const total = Number(order.total_fare) || 0;
      if (total <= 0) return { error: fail(serverErr(lang, "srv.wallet.pay_invalid_fare"), 409, "INVALID_FARE") };

      // Idempotency: sudah dibayar -> kembalikan hasil yang sama.
      const existing = await client.query(
        "SELECT * FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
        [`pay:${order.id}`],
      );
      if (existing.rows.length > 0) {
        return { data: { order_id: order.id, total_fare: total, status: "PAID", duplicate: true, currency: "IDR" } };
      }

      const balance = await ledgerBalance(client, `CUSTOMER_WALLET:${order.customer_id}`);
      if (balance < total) {
        return {
          error: fail(
            serverErr(lang, "srv.wallet.pay_insufficient", {
              balance: balance.toLocaleString("id-ID"),
              total: total.toLocaleString("id-ID"),
            }),
            402,
            "INSUFFICIENT_BALANCE",
          ),
        };
      }
      const commissionPct = await getCommissionPercent(resolveServiceKey(order.service_type, order.variant));
      // Bagi hasil dari TARIF PENUH sebelum diskon voucher (Andrea 11 Des
      // 2026 11:33 WIB): driver (100-komisi)% x tarif penuh; Tinulung
      // menanggung 100% potongan voucher (sementara), jadi bagiannya
      // (total - driverShare) bisa negatif bila diskon besar. Biaya jasa
      // aplikasi 100% milik Tinulung dan tidak masuk hitungan driver
      // (sudah di luar tarif penuh). Rumus yang sama dipakai refund
      // pembatalan (splitDriverShare di tinulung-fare.js).
      const { driverShare, platformShare } = splitDriverShare({
        fullFare: orderFullFare(order),
        totalFare: total,
        commissionPct,
      });
      // Bagian Tinulung = komisi + biaya jasa aplikasi; keduanya
      // dicatat sebagai entri PLATFORM terpisah (lihat bawah).
      const appFee = orderAppFee(order);
      const commissionPart = platformShare - appFee;
      await insertLedger(client, {
        account: `CUSTOMER_WALLET:${order.customer_id}`,
        ref_type: "PAYMENT",
        ref_id: order.id,
        debit: total,
        idempotency_key: `pay:${order.id}`,
        description: `Bayar order ${order.id} dari Saldo`,
      });
      await insertLedger(client, {
        account: `DRIVER_PAYABLE:${order.driver_id}`,
        ref_type: "PAYMENT",
        ref_id: order.id,
        credit: driverShare,
        idempotency_key: `pay:${order.id}:driver`,
        description: `Bagi hasil order ${order.id}`,
      });
      await insertLedger(client, {
        account: "PLATFORM",
        ref_type: "PAYMENT",
        ref_id: order.id,
        // Bagian Tinulung dipisah DUA entri supaya laporan bisa
        // menampilkan biaya jasa aplikasi (Temuan 2, 11 Des 2026):
        // komisi (platformShare − appFee) + biaya jasa (APP_FEE).
        // Total PLATFORM tidak berubah; bagi hasil driver dan
        // potongan pelanggan juga tidak berubah. Komisi bisa
        // negatif (subsidi voucher) — dicatat sebagai debit supaya
        // tidak ada entri kredit negatif.
        ...(commissionPart >= 0 ? { credit: commissionPart } : { debit: -commissionPart }),
        idempotency_key: `pay:${order.id}:platform`,
        description: `Komisi platform order ${order.id}`,
      });
      if (appFee > 0) {
        await insertLedger(client, {
          account: "PLATFORM",
          ref_type: "APP_FEE",
          ref_id: order.id,
          credit: appFee,
          idempotency_key: `pay:${order.id}:appfee`,
          description: `Biaya jasa aplikasi order ${order.id}`,
        });
      }
      return {
        data: {
          order_id: order.id,
          total_fare: total,
          status: "PAID",
          duplicate: false,
          currency: "IDR",
          paid_at: new Date().toISOString(),
        },
      };
    });
    if (result.error) return result.error;
    return ok(result.data);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
