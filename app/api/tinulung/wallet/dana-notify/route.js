// POST /api/tinulung/wallet/dana-notify — notifikasi pembayaran DANA
// untuk top-up saldo Tinulung.
// DANA mengirim JSON + signature SNAP asimetris (pola backend Bakulanku
// routes/dana.js + lib/dana.js verifyNotify):
//   stringToSign = POST:<path>:sha256hex(body):X-TIMESTAMP
//   signature    = SHA256withRSA(DANA Public Key) -> Base64, header
//                  X-SIGNATURE / X-TIMESTAMP.
// Body: { originalPartnerReferenceNo (= merchantOrderId kita, kode TP-...),
//         latestTransactionStatus ('00' lunas, '05' batal/kedaluwarsa),
//         amount: { value, currency }, ... }
// Urutan WAJIB: verifikasi signature DULU (atas body MENTAH — request.text()
// tanpa parse/stringify ulang), baru kredit. Notifikasi dengan signature
// tidak sah ditolak 401 { responseCode: '4015600' } dan TIDAK PERNAH
// mengubah saldo.
// Idempotency: creditGatewayTopup() hanya mengkredit bila baris top-up
// masih PENDING; notifikasi ganda tidak menambah saldo dua kali. Yang
// dikredit selalu amount yang tercatat di database, bukan angka dari
// notifikasi. Bila jumlah di notifikasi ADA dan tidak sama dengan amount
// tercatat, top-up TIDAK dikredit (dicatat di log) — sama seperti
// creditDanaTopup() di backend Bakulanku.
// Balasan sukses: HTTP 200 { responseCode: '2005600' }.
// PENTING: path yang ditandatangani DANA adalah path callbackUrl yang
// didaftarkan di dashboard DANA — harus sama persis dengan path route ini
// (/api/tinulung/wallet/dana-notify) atau env DANA_NOTIFY_PATH bila
// didaftarkan beda.
// Toleran bila migrasi 005 belum dijalankan: tabel belum ada -> 500
// { responseCode: '5005601' } + log (bukan crash).
import { withTransaction } from "../../../../lib/tinulung-db.js";
import {
  verifyDanaNotify,
  creditGatewayTopup,
  markGatewayTopupFailed,
  isMissingTableError,
  danaNotifyPath,
} from "../../../../lib/tinulung-gateway.js";

function snapOk() {
  return Response.json({ responseCode: "2005600", responseMessage: "Successful" });
}

function snapFail(status, code, message) {
  return Response.json({ responseCode: code, responseMessage: message }, { status });
}

export async function POST(request) {
  // Body mentah apa adanya — hash signature dihitung dari byte aslinya.
  const raw = await request.text();
  let payload = {};
  try {
    payload = JSON.parse(raw || "{}");
  } catch {
    payload = {};
  }
  const invoice = payload.originalPartnerReferenceNo || null;
  const status = payload.latestTransactionStatus || null;

  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  if (!verifyDanaNotify(raw, headers, danaNotifyPath())) {
    console.error("[dana] notifikasi top-up ditolak: signature tidak valid", invoice || "-", "status=", status || "-");
    return snapFail(401, "4015600", "Invalid Signature");
  }

  try {
    const result = await withTransaction(async (client) => {
      if (status === "00" && invoice) {
        // Jumlah notifikasi (bila ada) harus sama dengan amount tercatat.
        const { rows } = await client.query(
          "SELECT amount FROM tinulung_gateway_topups WHERE merchant_order_id = $1 LIMIT 1",
          [invoice],
        );
        const recorded = rows[0] ? Number(rows[0].amount) : null;
        const notifiedRaw = payload?.amount?.value;
        const notified = notifiedRaw != null ? Number(notifiedRaw) : NaN;
        if (recorded !== null && !Number.isNaN(notified) && notified !== recorded) {
          console.error("[dana] notifikasi top-up jumlah tidak cocok", invoice, "diterima", notified, "harus", recorded);
          return { mismatch: true };
        }
        return await creditGatewayTopup(client, invoice, { payload });
      }
      if ((status === "05" || status === "04" || status === "06" || status === "07") && invoice) {
        const marked = await markGatewayTopupFailed(client, invoice, "FAILED", payload);
        return { failed: true, marked: Boolean(marked) };
      }
      // Status pending (01/02/03) atau tanpa invoice: belum ada aksi saldo.
      return { pending: true, status };
    });
    if (result === null) {
      console.warn("[dana] notifikasi top-up tanpa baris top-up", invoice);
    } else if (result.mismatch) {
      // Tetap 200 supaya DANA tidak retry; penolakan sudah dicatat di log.
    } else if (result.already) {
      console.log("[dana] notifikasi top-up sudah diproses sebelumnya", invoice);
    } else if (!result.pending && !result.failed) {
      console.log("[dana] notifikasi top-up diproses", invoice, `saldo +Rp${result.amount}`);
    }
    return snapOk();
  } catch (err) {
    if (isMissingTableError(err)) {
      console.error("[dana] notifikasi top-up: tabel tinulung_gateway_topups belum ada (migrasi 005 belum dijalankan)");
      return snapFail(500, "5005601", "Internal Server Error");
    }
    console.error("[dana] notifikasi top-up gagal", err.message);
    return snapFail(500, "5005601", "Internal Server Error");
  }
}
