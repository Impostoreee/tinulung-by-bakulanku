// GET  /api/tinulung/wallet — saldo pelanggan dari ledger (customer_id
//      diambil dari sesi; ?customer_id= hanya untuk admin).
//      (SUM credit - debit akun CUSTOMER_WALLET:<customer_id>).
// POST /api/tinulung/wallet — top-up.
//      Body: { amount, idempotency_key, gateway?: 'duitku'|'dana',
//              payment_method?: kode kanal Duitku (mis. 'SP' QRIS),
//              email? }.
//      Tanpa `gateway`: perilaku lama — hanya dicatat sebagai niat
//      (idempotency_key klien, entri ledger net-nol) dan menjawab status
//      PENDING_GATEWAY. Saldo TIDAK bertambah dan respons TIDAK PERNAH
//      mengklaim pembayaran berhasil.
//      Dengan `gateway`: dibuat baris tinulung_gateway_topups (migrasi
//      005) + invoice gateway; respons berisi `payment_url` untuk
//      mengarahkan pembeli ke halaman bayar gateway. Saldo tetap TIDAK
//      bertambah sampai callback/notifikasi gateway yang signature-nya
//      terverifikasi diterima (lihat duitku-callback / dana-notify).
//      Bila gateway belum terkonfigurasi (env kredensial kosong) atau
//      tabel migrasi 005 belum ada -> 503 yang jelas, bukan klaim sukses.
//      STATUS (10 Des 2026): Duitku Production D26145 masih Inactive,
//      DANA masih Production Testing — top-up produksi belum bisa jalan
//      sampai aktivasi/kredensial beres.
import {
  ok,
  fail,
  readJson,
  ledgerBalance,
  insertLedger,
  dbErrorResponse,
} from "../../../lib/tinulung-helpers.js";
import { requireCustomer, getCustomer, isAdmin } from "../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../lib/tinulung-db.js";
import {
  getDuitkuConfig,
  getDanaConfig,
  duitkuCreateInvoice,
  danaCreateInvoice,
  newMerchantOrderId,
  isMissingTableError,
  danaNotifyPath,
} from "../../../lib/tinulung-gateway.js";

const TOPUP_MIN = 10000;
const TOPUP_MAX = 500000;

export async function GET(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const customerId = params.get("customer_id") || auth.customer.id;
  if (customerId !== auth.customer.id && !await isAdmin(request)) {
    return fail("Hanya boleh melihat saldo sendiri.", 403, "FORBIDDEN");
  }
  try {
    const balance = await ledgerBalance(query, `CUSTOMER_WALLET:${customerId}`);
    return ok({ customer_id: customerId, balance, currency: "IDR" });
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function POST(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const customerId = body.customer_id || auth.customer.id;
  if (customerId !== auth.customer.id) {
    return fail("Top-up hanya untuk akun sendiri.", 403, "FORBIDDEN");
  }
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < TOPUP_MIN || amount > TOPUP_MAX) {
    return fail(`amount harus Rp${TOPUP_MIN.toLocaleString("id-ID")}–Rp${TOPUP_MAX.toLocaleString("id-ID")}.`, 400, "INVALID_AMOUNT");
  }
  const idempotencyKey = String(body.idempotency_key ?? "").trim();
  if (!idempotencyKey) {
    return fail("idempotency_key wajib diisi (dari klien, unik per percobaan top-up).", 400, "INVALID_BODY");
  }
  const gateway = String(body.gateway ?? "").trim().toLowerCase();
  if (gateway && gateway !== "duitku" && gateway !== "dana") {
    return fail("gateway harus 'duitku' atau 'dana'.", 400, "INVALID_GATEWAY");
  }
  try {
    const result = await withTransaction(async (client) => {
      const existing = await client.query(
        "SELECT * FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
        [idempotencyKey],
      );
      if (existing.rows.length > 0) {
        return { duplicate: true, entry: existing.rows[0] };
      }
      // Entri net-nol: saldo TIDAK bertambah sampai gateway benar-benar
      // memproses pembayaran dan callback terverifikasi diterima.
      const entry = await insertLedger(client, {
        account: `CUSTOMER_WALLET:${customerId}`,
        ref_type: "TOPUP",
        ref_id: null,
        debit: 0,
        credit: 0,
        idempotency_key: idempotencyKey,
        description: `Top-up Rp${amount.toLocaleString("id-ID")} — PENDING_GATEWAY${gateway ? ` via ${gateway}` : " (gateway belum terhubung)"}`,
      });
      return { duplicate: false, entry };
    });

    // Tanpa gateway: perilaku lama (niat saja, tanpa invoice).
    if (!gateway || result.duplicate) {
      const balance = await ledgerBalance(query, `CUSTOMER_WALLET:${customerId}`);
      return ok(
        {
          status: "PENDING_GATEWAY",
          customer_id: customerId,
          amount,
          balance,
          currency: "IDR",
          idempotency_key: idempotencyKey,
          duplicate: result.duplicate,
          message: result.duplicate
            ? "Top-up ini sudah pernah dicatat (idempotency_key sama). Saldo belum bertambah; pembayaran belum diproses."
            : "Top-up dicatat sebagai PENDING_GATEWAY. Gateway pembayaran produksi belum terhubung, jadi saldo belum bertambah dan pembayaran belum diproses. Jangan klaim top-up berhasil sampai gateway live.",
        },
        result.duplicate ? 200 : 202,
      );
    }

    // Dengan gateway: buat invoice. Kredensial dibaca dari env; tanpa
    // kredensial lengkap -> 503 (niat tetap tercatat di atas).
    const configured = gateway === "duitku" ? getDuitkuConfig() : getDanaConfig();
    if (!configured) {
      const balance = await ledgerBalance(query, `CUSTOMER_WALLET:${customerId}`);
      return fail(
        `Gateway ${gateway} belum terkonfigurasi (kredensial env belum diisi). Top-up hanya tercatat sebagai niat; saldo belum bertambah dan tidak ada halaman bayar.`,
        503,
        "GATEWAY_NOT_CONFIGURED",
      );
    }
    const origin = new URL(request.url).origin;
    const merchantOrderId = newMerchantOrderId();
    const returnUrl = `${origin}/dashboard/dompet?topup=${merchantOrderId}`;
    let topupRow;
    try {
      const { rows } = await query(
        `INSERT INTO tinulung_gateway_topups
           (customer_id, gateway, merchant_order_id, amount, status)
         VALUES ($1, $2, $3, $4, 'PENDING') RETURNING *`,
        [customerId, gateway, merchantOrderId, amount],
      );
      topupRow = rows[0];
    } catch (err) {
      if (isMissingTableError(err)) {
        return fail(
          "Tabel top-up gateway belum dibuat (migrasi 005 belum dijalankan). Top-up hanya tercatat sebagai niat; saldo belum bertambah.",
          503,
          "GATEWAY_TOPUP_TABLE_MISSING",
        );
      }
      throw err;
    }
    try {
      const invoice = gateway === "duitku"
        ? await duitkuCreateInvoice({
            amount,
            merchantOrderId,
            productDetails: `Top up Saldo Tinulung Rp${amount.toLocaleString("id-ID")}`,
            email: String(body.email ?? auth.customer.email ?? ""),
            callbackUrl: `${origin}/api/tinulung/wallet/duitku-callback`,
            returnUrl,
            paymentMethod: String(body.payment_method ?? "").trim() || undefined,
          })
        : await danaCreateInvoice({
            amount,
            merchantOrderId,
            productDetails: `Top up Saldo Tinulung Rp${amount.toLocaleString("id-ID")}`,
            callbackUrl: `${origin}${danaNotifyPath()}`,
            returnUrl,
          });
      if (!invoice.configured) {
        throw new Error(`Gateway ${gateway} tidak terkonfigurasi.`);
      }
      await query(
        "UPDATE tinulung_gateway_topups SET payment_url = $2, gateway_reference = $3 WHERE id = $1",
        [topupRow.id, invoice.paymentUrl, invoice.reference ?? null],
      );
      const balance = await ledgerBalance(query, `CUSTOMER_WALLET:${customerId}`);
      return ok(
        {
          status: "PENDING_GATEWAY",
          gateway,
          merchant_order_id: merchantOrderId,
          payment_url: invoice.paymentUrl,
          customer_id: customerId,
          amount,
          balance,
          currency: "IDR",
          idempotency_key: idempotencyKey,
          duplicate: false,
          message:
            "Invoice gateway dibuat. Saldo baru bertambah setelah pembayaran di gateway selesai dan callback terverifikasi diterima.",
        },
        202,
      );
    } catch (err) {
      // Invoice gagal dibuat: tandai FAILED supaya tidak menggantung PENDING.
      await query(
        "UPDATE tinulung_gateway_topups SET status = 'FAILED' WHERE id = $1 AND status = 'PENDING'",
        [topupRow.id],
      ).catch(() => {});
      console.error(`[tinulung] gagal membuat invoice ${gateway}`, merchantOrderId, err.message);
      return fail(`Gateway ${gateway} gagal membuat halaman pembayaran: ${err.message}`, 502, "GATEWAY_ERROR");
    }
  } catch (err) {
    return dbErrorResponse(err);
  }
}
