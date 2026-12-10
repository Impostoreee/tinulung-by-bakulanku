// GET  /api/tinulung/wallet?customer_id= — saldo pelanggan dari ledger
//      (SUM credit - debit akun CUSTOMER_WALLET:<customer_id>).
// POST /api/tinulung/wallet — top-up.
//      PENTING: gateway produksi (Duitku/DANA/QRIS) BELUM terhubung. Top-up
//      hanya dicatat sebagai niat (idempotency_key klien, entri ledger
//      net-nol) dan menjawab status PENDING_GATEWAY. Saldo TIDAK bertambah
//      dan respons TIDAK PERNAH mengklaim pembayaran berhasil.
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

const TOPUP_MIN = 10000;
const TOPUP_MAX = 500000;

export async function GET(request) {
  const auth = requireCustomer(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const customerId = params.get("customer_id") || auth.customer.id;
  if (customerId !== auth.customer.id && !isAdmin(request)) {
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
  const auth = requireCustomer(request);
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
      // memproses pembayaran. Jangan ubah ini tanpa integrasi gateway.
      const entry = await insertLedger(client, {
        account: `CUSTOMER_WALLET:${customerId}`,
        ref_type: "TOPUP",
        ref_id: null,
        debit: 0,
        credit: 0,
        idempotency_key: idempotencyKey,
        description: `Top-up Rp${amount.toLocaleString("id-ID")} — PENDING_GATEWAY (gateway belum terhubung)`,
      });
      return { duplicate: false, entry };
    });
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
        message:
          "Top-up dicatat sebagai PENDING_GATEWAY. Gateway pembayaran produksi belum terhubung, jadi saldo belum bertambah dan pembayaran belum diproses. Jangan klaim top-up berhasil sampai gateway live.",
      },
      result.duplicate ? 200 : 202,
    );
  } catch (err) {
    return dbErrorResponse(err);
  }
}
