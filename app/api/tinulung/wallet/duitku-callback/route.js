// POST /api/tinulung/wallet/duitku-callback — callback pembayaran Duitku
// untuk top-up saldo Tinulung.
// Duitku mengirim callback sebagai application/x-www-form-urlencoded
// (bukan JSON) — pola backend Bakulanku (routes/orders.js
// /duitku-callback + lib/duitku.js verifyCallback):
//   signature = MD5(merchantCode + amount + merchantOrderId + apiKey)
//   resultCode '00' = sukses dibayar.
// Urutan WAJIB: verifikasi signature DULU, baru kredit. Callback dengan
// signature tidak sah ditolak 403 dan TIDAK PERNAH mengubah saldo.
// Idempotency: creditGatewayTopup() hanya mengkredit bila baris top-up
// masih PENDING; callback ganda tidak menambah saldo dua kali. Yang
// dikredit selalu amount yang tercatat di database, bukan angka dari
// callback. Callback untuk kode yang tidak dikenal tetap dijawab 200
// (supaya Duitku tidak retry tanpa henti) dan dicatat di log server.
// Toleran bila migrasi 005 belum dijalankan: tabel belum ada -> 503
// GATEWAY_TOPUP_TABLE_MISSING (bukan crash).
// URL ini didaftarkan sebagai callbackUrl saat membuat invoice Duitku.
import { fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";
import {
  verifyDuitkuCallback,
  creditGatewayTopup,
  markGatewayTopupFailed,
  isMissingTableError,
} from "../../../../lib/tinulung-gateway.js";

export async function POST(request) {
  const raw = await request.text();
  const params = new URLSearchParams(raw);
  const merchantCode = params.get("merchantCode") || "";
  const amount = params.get("amount") || "";
  const merchantOrderId = params.get("merchantOrderId") || "";
  const signature = params.get("signature") || "";
  const resultCode = params.get("resultCode") || "";

  console.log("[duitku] callback top-up diterima", merchantOrderId || "-", "resultCode=", resultCode || "-");

  if (!verifyDuitkuCallback({ merchantCode, amount, merchantOrderId, signature })) {
    console.error("[duitku] callback top-up ditolak: signature tidak valid", merchantOrderId || "-");
    return fail("Signature tidak valid.", 403, "INVALID_SIGNATURE");
  }

  try {
    const result = await withTransaction(async (client) => {
      if (resultCode === "00") {
        return await creditGatewayTopup(client, merchantOrderId, {
          payload: { gateway: "duitku", resultCode, amount: Number(amount) || null },
        });
      }
      if (resultCode === "02") {
        const marked = await markGatewayTopupFailed(client, merchantOrderId, "FAILED", {
          gateway: "duitku", resultCode,
        });
        return { failed: true, marked: Boolean(marked) };
      }
      // resultCode '01' (menunggu) atau lainnya: belum ada aksi saldo.
      return { pending: true, resultCode };
    });
    if (result === null) {
      console.warn("[duitku] callback top-up tanpa baris top-up", merchantOrderId);
    } else if (result.already) {
      console.log("[duitku] callback top-up sudah diproses sebelumnya", merchantOrderId);
    } else if (!result.pending && !result.failed) {
      console.log("[duitku] callback top-up diproses", merchantOrderId, `saldo +Rp${result.amount}`);
    }
    return Response.json({ ok: true });
  } catch (err) {
    if (isMissingTableError(err)) {
      console.error("[duitku] callback top-up: tabel tinulung_gateway_topups belum ada (migrasi 005 belum dijalankan)");
      return fail(
        "Tabel top-up gateway belum dibuat (migrasi 005 belum dijalankan). Callback tercatat di log, saldo belum dikredit.",
        503,
        "GATEWAY_TOPUP_TABLE_MISSING",
      );
    }
    return dbErrorResponse(err);
  }
}
