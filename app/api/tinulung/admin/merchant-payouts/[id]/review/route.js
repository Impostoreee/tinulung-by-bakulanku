// POST /api/tinulung/admin/merchant-payouts/[id]/review — admin
// only (Batch E). Body { action: "PAID"|"FAILED", note? }.
//   PAID = transfer bank SUDAH dilakukan admin secara manual di luar
//     aplikasi; di sini admin menandai dibayar: dalam satu transaksi
//     saldo ledger MERCHANT_PAYABLE:<merchant_id> didebit sebesar
//     amount (ref_type PAYOUT, idempotency merchant-payout:<id>:paid)
//     dan payout dicatat paid_at/paid_by dari sesi admin. Klik PAID
//     ulang pada payout yang sudah PAID = sukses idempoten
//     (already_paid: true) tanpa debit kedua. Saldo tidak cukup ->
//     409 INSUFFICIENT_BALANCE, status tidak berubah.
//   FAILED = transfer gagal, alasan wajib min. 3 karakter, tanpa
//     debit; jumlahnya tersedia lagi untuk generate berikutnya.
//     Klik FAILED ulang idempoten (already_failed: true).
//   Transisi silang PAID<->FAILED -> 409 PAYOUT_CONFLICT.
// Respons { payout: full account + merchant_name/merchant_status,
// already_paid, already_failed, balance }.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../../lib/tinulung-db.js";
import { UUID_RE } from "../../../../../../lib/tinulung-merchant.js";
import {
  getMerchantPayoutById,
  reviewMerchantPayout,
  serializeMerchantPayoutAdmin,
} from "../../../../../../lib/tinulung-merchant-payouts.js";

const ERROR_MAP = {
  PAYOUT_NOT_FOUND: [404, "Pencairan tidak ditemukan."],
  INVALID_ACTION: [400, "Aksi review tidak valid. Pilihan: PAID, FAILED."],
  REASON_REQUIRED: [400, "Alasan kegagalan transfer wajib diisi (min. 3 karakter)."],
  PAYOUT_CONFLICT: [409, null], // pesan spesifik dari lib
  INSUFFICIENT_BALANCE: [409, "Saldo merchant tidak cukup untuk pencairan ini."],
};

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const payoutId = params?.id;
  if (!UUID_RE.test(String(payoutId ?? ""))) {
    return fail("Pencairan tidak ditemukan.", 404, "PAYOUT_NOT_FOUND");
  }
  const body = await readJson(request);
  try {
    const result = await withTransaction((client) =>
      reviewMerchantPayout(client, {
        payoutId,
        action: body?.action,
        note: body?.note,
        adminId: auth.user.id,
      }),
    );
    const full = await getMerchantPayoutById({ query }, payoutId);
    return ok({
      payout: serializeMerchantPayoutAdmin(full ?? result.payout),
      already_paid: result.already_paid,
      already_failed: result.already_failed,
      balance: result.balance,
    });
  } catch (err) {
    const mapped = ERROR_MAP[err.code];
    if (mapped) return fail(mapped[1] || err.message, mapped[0], err.code);
    return dbErrorResponse(err, lang);
  }
}
