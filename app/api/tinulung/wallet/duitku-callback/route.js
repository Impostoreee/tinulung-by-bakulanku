// POST /api/tinulung/wallet/duitku-callback — callback pembayaran Duitku
// untuk top-up saldo Tinulung DAN tip driver via QRIS.
// Duitku mengirim callback sebagai application/x-www-form-urlencoded
// (bukan JSON) — pola backend Bakulanku (routes/orders.js
// /duitku-callback + lib/duitku.js verifyCallback):
//   signature = MD5(merchantCode + amount + merchantOrderId + apiKey)
//   resultCode '00' = sukses dibayar.
// Urutan WAJIB: verifikasi signature DULU, baru kredit. Callback dengan
// signature tidak sah ditolak 403 dan TIDAK PERNAH mengubah saldo.
// Idempotency: creditGatewayTopup() hanya mengkredit bila baris masih
// PENDING; creditGatewayTip() memutuskan dari keadaan rating — tip yang
// sudah lunas lewat Saldo/invoice lain atau sudah dibatalkan tidak
// mengkredit driver lagi, jumlahnya kembali ke Saldo pelanggan
// (ITEM 16). Callback ganda tidak menambah saldo dua kali.
// Yang dikredit selalu amount yang tercatat di database, bukan angka dari
// callback. Callback untuk kode yang tidak dikenal tetap dijawab 200
// (supaya Duitku tidak retry tanpa henti) dan dicatat di log server.
// Pembedaan tip vs top-up lewat awalan merchantOrderId: TIP- = tip driver
// (kredit 100% ke DRIVER_PAYABLE + tandai tip_paid), selain itu top-up.
// Toleran bila migrasi 005 belum dijalankan: tabel belum ada -> 503
// GATEWAY_TOPUP_TABLE_MISSING (bukan crash).
// URL ini didaftarkan sebagai callbackUrl saat membuat invoice Duitku.
import { fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";
import {
  verifyDuitkuCallback,
  creditGatewayTopup,
  markGatewayTopupFailed,
  creditGatewayTip,
  markGatewayTipFailed,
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
  const isTip = merchantOrderId.startsWith("TIP-");

  console.log(`[duitku] callback ${isTip ? "tip" : "top-up"} diterima`, merchantOrderId || "-", "resultCode=", resultCode || "-");

  if (!verifyDuitkuCallback({ merchantCode, amount, merchantOrderId, signature })) {
    console.error(`[duitku] callback ${isTip ? "tip" : "top-up"} ditolak: signature tidak valid`, merchantOrderId || "-");
    return fail("Signature tidak valid.", 403, "INVALID_SIGNATURE");
  }

  try {
    const result = await withTransaction(async (client) => {
      if (resultCode === "00") {
        if (isTip) {
          return await creditGatewayTip(client, merchantOrderId, {
            payload: { gateway: "duitku", resultCode, amount: Number(amount) || null },
          });
        }
        return await creditGatewayTopup(client, merchantOrderId, {
          payload: { gateway: "duitku", resultCode, amount: Number(amount) || null },
        });
      }
      if (resultCode === "02") {
        if (isTip) {
          const marked = await markGatewayTipFailed(client, merchantOrderId, "FAILED", {
            gateway: "duitku", resultCode,
          });
          return { failed: true, marked: Boolean(marked) };
        }
        const marked = await markGatewayTopupFailed(client, merchantOrderId, "FAILED", {
          gateway: "duitku", resultCode,
        });
        return { failed: true, marked: Boolean(marked) };
      }
      // resultCode '01' (menunggu) atau lainnya: belum ada aksi saldo.
      return { pending: true, resultCode };
    });
    if (result === null) {
      console.warn(`[duitku] callback ${isTip ? "tip" : "top-up"} tanpa baris`, merchantOrderId);
    } else if (result.already) {
      console.log(`[duitku] callback ${isTip ? "tip" : "top-up"} sudah diproses sebelumnya`, merchantOrderId);
    } else if (!result.pending && !result.failed) {
      if (isTip && result.refunded) {
        // Invoice dibayar setelah tip diselesaikan lewat Saldo/invoice
        // lain atau dibatalkan — jumlahnya kembali ke Saldo pelanggan,
        // driver tidak dikredit dua kali (ITEM 16).
        console.log(`[duitku] callback tip dikembalikan ke Saldo pelanggan`, merchantOrderId, `+Rp${result.amount} ke pelanggan ${result.customer_id}`);
      } else if (isTip) {
        console.log(`[duitku] callback tip diproses`, merchantOrderId, `tip +Rp${result.amount} ke driver ${result.driver_id}`);
      } else {
        console.log(`[duitku] callback top-up diproses`, merchantOrderId, `saldo +Rp${result.amount}`);
      }
    }
    return Response.json({ ok: true });
  } catch (err) {
    if (isMissingTableError(err)) {
      console.error(`[duitku] callback ${isTip ? "tip" : "top-up"}: tabel gateway belum ada (migrasi ${isTip ? "025" : "005"} belum dijalankan)`);
      return fail(
        `Tabel ${isTip ? "tip" : "top-up"} gateway belum dibuat (migrasi ${isTip ? "025" : "005"} belum dijalankan). Callback tercatat di log, saldo belum dikredit.`,
        503,
        isTip ? "GATEWAY_TIP_TABLE_MISSING" : "GATEWAY_TOPUP_TABLE_MISSING",
      );
    }
    return dbErrorResponse(err);
  }
}
