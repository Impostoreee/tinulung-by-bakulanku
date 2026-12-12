// GET /api/tinulung/merchants/me/orders — antrean order masuk outlet
// yang bisa diakses akun merchant yang sedang masuk (sesi MERCHANT,
// Batch C; Batch F: OWNER/MANAGER/STAFF outlet itu). Query opsional:
// ?merchant_id= untuk satu outlet; tanpa itu semua outlet yang bisa
// diakses sesi digabung (tiap order membawa merchant_id-nya).
// Anti-IDOR: merchant_id tanpa akses sesi -> 404. SUSPENDED tetap
// boleh melihat (hanya aksi yang dikunci).
//
// Sebelum membaca, order PENDING milik warung ini yang deadline
// responsnya lewat di-expire dulu (lazy, dalam transaksi: batal +
// refund + voucher kembali) supaya antrean tidak menampilkan order
// basi yang sebenarnya sudah kedaluwarsa.
//
// Respons: { server_now, merchants: [{ id, nama, status }],
//   pending: [...], active: [...], history: [...],
//   counts: { pending, active, history } }
// pending = menunggu respons (deadline terdekat dulu; order
// terjadwal yang jendelanya belum dibuka ikut di sini dengan
// can_respond=false + respond_opens_at), active = ACCEPTED/
// PREPARING/READY yang belum selesai/batal, history = REJECTED/
// EXPIRED/COMPLETED/CANCELLED hari ini (Asia/Jakarta).
// Tiap order bentuk serializeMerchantOrder: item, catatan, total
// makanan, cara bayar, nama pelanggan — tanpa HP/email/alamat
// tujuan/ongkir/komisi. Hitung mundur UI: merchant_respond_deadline
// dikurangi selisih jam klien terhadap server_now.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import { listAccessibleMerchants } from "../../../../../lib/tinulung-merchant-access.js";
import {
  serializeMerchantOrder,
  expireMerchantPending,
} from "../../../../../lib/tinulung-merchant-orders.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const merchantIdParam = new URL(request.url).searchParams.get("merchant_id");
  try {
    const owned = await listAccessibleMerchants(auth.user);
    const selected = merchantIdParam
      ? owned.filter((m) => m.id === merchantIdParam)
      : owned;
    if (merchantIdParam && selected.length === 0) {
      return fail(serverErr(lang, "srv.merchant.not_found"), 404, "NOT_FOUND");
    }
    const merchantIds = selected.map((m) => m.id);
    const now = new Date();
    if (merchantIds.length === 0) {
      return ok({
        server_now: now.toISOString(),
        merchants: [],
        pending: [],
        active: [],
        history: [],
        counts: { pending: 0, active: 0, history: 0 },
      });
    }
    // Expire lazy per outlet (satu transaksi; balapan dengan aksi
    // warung/cron aman lewat kunci baris di expireMerchantPending).
    await withTransaction(async (client) => {
      for (const merchantId of merchantIds) {
        await expireMerchantPending(client, { merchantId, now });
      }
    });
    const baseWhere = "merchant_id = ANY ($1::uuid[]) AND merchant_status IS NOT NULL";
    const [pendingRes, activeRes, historyRes] = await Promise.all([
      query(
        `SELECT * FROM tinulung_orders
          WHERE ${baseWhere}
            AND merchant_status = 'PENDING'
            AND status IN ('SEARCHING', 'SCHEDULED')
          ORDER BY merchant_respond_deadline ASC NULLS LAST, created_at ASC
          LIMIT 100`,
        [merchantIds],
      ),
      query(
        `SELECT * FROM tinulung_orders
          WHERE ${baseWhere}
            AND merchant_status IN ('ACCEPTED', 'PREPARING', 'READY')
            AND status NOT IN ('COMPLETED', 'CANCELLED')
          ORDER BY created_at ASC
          LIMIT 100`,
        [merchantIds],
      ),
      query(
        `SELECT * FROM tinulung_orders
          WHERE ${baseWhere}
            AND (merchant_status IN ('REJECTED', 'EXPIRED')
                 OR status IN ('COMPLETED', 'CANCELLED'))
            AND ((created_at AT TIME ZONE 'Asia/Jakarta')::date
                   = (now() AT TIME ZONE 'Asia/Jakarta')::date
                 OR (updated_at AT TIME ZONE 'Asia/Jakarta')::date
                   = (now() AT TIME ZONE 'Asia/Jakarta')::date)
          ORDER BY updated_at DESC
          LIMIT 100`,
        [merchantIds],
      ),
    ]);
    // Komisi/bersih/owner_name hanya OWNER outlet order itu (bug 9):
    // peran sesi per outlet diteruskan ke serializer.
    const roleByMerchant = new Map(selected.map((m) => [m.id, m.access_role]));
    const serialize = (r) =>
      serializeMerchantOrder(r, { now, accessRole: roleByMerchant.get(r.merchant_id) });
    const pending = pendingRes.rows.map(serialize);
    const active = activeRes.rows.map(serialize);
    const history = historyRes.rows.map(serialize);
    return ok({
      server_now: now.toISOString(),
      merchants: selected.map((m) => ({
        id: m.id,
        nama: m.nama ?? null,
        status: m.status ?? null,
        access_role: m.access_role ?? null,
      })),
      pending,
      active,
      history,
      counts: {
        pending: pending.length,
        active: active.length,
        history: history.length,
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
