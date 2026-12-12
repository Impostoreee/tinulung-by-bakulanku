// PATCH /api/tinulung/food/merchants/[id] — admin only: ubah merchant.
//       Field lama (nama, alamat, jam_buka, jam_tutup, aktif) +
//       Batch B (jam_operasional, tutup_sementara_sampai,
//       tutup_sementara_alasan, is_open, telepon, latitude,
//       longitude) divalidasi validator yang sama dengan PATCH
//       pemilik. Respons { merchant } baris merchant + status_efektif
//       + checklist + menus (aditif dari bentuk lama).
// DELETE — admin only: hapus merchant (menu + foto ikut terhapus,
//       CASCADE). DITOLAK 409 bila saldo ledger != 0, ada payout
//       PENDING, ada order aktif, atau ada riwayat payout beruang
//       (bug 6 — payout tidak boleh ikut terhapus CASCADE; FK
//       payout juga RESTRICT sejak migrasi 048). Pemeriksaan +
//       hapus dalam satu transaksi berkunci baris merchant.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  serializeMerchantWithShop,
  listMenusForMerchant,
  validateMerchantUpdate,
  merchantDeleteBlockers,
  UUID_RE,
} from "../../../../../lib/tinulung-merchant.js";

const BATCH_B_FIELDS = [
  "jam_operasional",
  "tutup_sementara_sampai",
  "tutup_sementara_alasan",
  "is_open",
  "telepon",
  "latitude",
  "longitude",
];

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!UUID_RE.test(String(id ?? ""))) {
    return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
  }
  const body = await readJson(request);
  const sets = [];
  const values = [];
  const push = (col, val) => {
    values.push(val);
    sets.push(`${col} = $${values.length}`);
  };
  if (body.nama != null) {
    const nama = String(body.nama).trim();
    if (!nama) return fail(serverErr(lang, "srv.food.merchant_name_required"), 400, "INVALID_BODY");
    if (nama.length > 120) return fail(serverErr(lang, "srv.food.merchant_name_too_long"), 400, "INVALID_BODY");
    push("nama", nama);
  }
  if (body.alamat != null) push("alamat", String(body.alamat).trim());
  if (body.jam_buka != null) push("jam_buka", String(body.jam_buka).trim());
  if (body.jam_tutup != null) push("jam_tutup", String(body.jam_tutup).trim());
  if (body.aktif != null) push("aktif", body.aktif === true);
  const extra = {};
  for (const key of BATCH_B_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, key)) extra[key] = body[key];
  }
  const check = validateMerchantUpdate(extra);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  for (const [col, val] of Object.entries(check.value)) push(col, val);
  if (sets.length === 0) {
    return fail(serverErr(lang, "srv.merchant.no_changes"), 400, "INVALID_BODY");
  }
  try {
    values.push(id);
    const { rows } = await query(
      `UPDATE tinulung_food_merchants SET ${sets.join(", ")} WHERE id = $${values.length} RETURNING *`,
      values,
    );
    if (rows.length === 0) {
      return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
    }
    const menus = await listMenusForMerchant(rows[0].id);
    return ok({
      merchant: {
        ...rows[0],
        ...serializeMerchantWithShop(rows[0], menus, { admin: true }),
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function DELETE(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!UUID_RE.test(String(id ?? ""))) {
    return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows: merchantRows } = await client.query(
        "SELECT id FROM tinulung_food_merchants WHERE id = $1 FOR UPDATE",
        [id],
      );
      if (merchantRows.length === 0) return { notFound: true };
      const { rows: checks } = await client.query(
        `SELECT
           (SELECT COALESCE(SUM(credit - debit), 0)::bigint
              FROM tinulung_ledger_entries
             WHERE account = $2) AS balance,
           (SELECT COUNT(*)::int FROM tinulung_merchant_payouts
             WHERE merchant_id = $1 AND status = 'PENDING')
             AS pending_payouts,
           (SELECT COUNT(*)::int FROM tinulung_merchant_payouts
             WHERE merchant_id = $1 AND amount > 0)
             AS payouts_with_amount,
           (SELECT COUNT(*)::int FROM tinulung_orders
             WHERE merchant_id = $1
               AND status NOT IN ('COMPLETED', 'CANCELLED'))
             AS active_orders`,
        [id, `MERCHANT_PAYABLE:${id}`],
      );
      const blockers = merchantDeleteBlockers({
        balance: Number(checks[0].balance),
        pendingPayouts: checks[0].pending_payouts,
        activeOrders: checks[0].active_orders,
        payoutsWithAmount: checks[0].payouts_with_amount,
      });
      if (blockers.length > 0) {
        return {
          blockers,
          balance: Number(checks[0].balance),
          pending_payouts: checks[0].pending_payouts,
          active_orders: checks[0].active_orders,
        };
      }
      await client.query(
        "DELETE FROM tinulung_food_merchants WHERE id = $1",
        [id],
      );
      return { deleted: true };
    });
    if (result.notFound) {
      return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
    }
    if (result.blockers) {
      return fail(
        serverErr(lang, "srv.merchant.delete_blocked"),
        409,
        "MERCHANT_DELETE_BLOCKED",
        {
          blockers: result.blockers,
          balance: result.balance,
          pending_payouts: result.pending_payouts,
          active_orders: result.active_orders,
        },
      );
    }
    return ok({ deleted: true });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
