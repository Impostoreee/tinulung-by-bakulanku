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
// Paginasi (bug T-Merchant 12 Des 2026): tiap bagian dibatasi
// limit (bawaan 100, maks 1000 per bagian untuk
// "muat lagi" UI yang menaikkan jendela) dan offset (umum atau
// <bagian>_offset). Respons membawa counts = TOTAL tiap bagian
// (bukan hanya yang terkirim) + pagination.<bagian> { offset,
// limit, total, returned, truncated, has_more, next_offset }
// supaya antrean >100 tidak terpotong diam-diam.
// Respons: { server_now, merchants: [{ id, nama, status }],
//   pending: [...], active: [...], history: [...],
//   counts: { pending, active, history }, pagination: {...} }
// pending = menunggu respons (deadline terdekat dulu; order
// terjadwal yang jendelanya belum dibuka ikut di sini dengan
// can_respond=false + respond_opens_at), active = ACCEPTED/
// PREPARING/READY yang belum selesai/batal, history = REJECTED/
// EXPIRED/COMPLETED/CANCELLED hari ini (Asia/Jakarta).
// Tiap order bentuk serializeMerchantOrder: item, catatan, total
// makanan, cara bayar, nama pelanggan — tanpa HP/email/alamat
// tujuan/ongkir/komisi. Hitung mundur UI: merchant_respond_deadline
// dikurangi selisih jam klien terhadap server_now.
import { ok, fail, dbErrorResponse, offsetLimit, offsetPageMeta } from "../../../../../lib/tinulung-helpers.js";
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
  const searchParams = new URL(request.url).searchParams;
  const merchantIdParam = searchParams.get("merchant_id");
  // Jendela per bagian: offset/limit umum, ditimpa
  // <bagian>_offset/<bagian>_limit bila dikirim.
  const windows = {
    pending: offsetLimit(searchParams, { prefix: "pending", maxLimit: 1000 }),
    active: offsetLimit(searchParams, { prefix: "active", maxLimit: 1000 }),
    history: offsetLimit(searchParams, { prefix: "history", maxLimit: 1000 }),
  };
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
        pagination: {
          pending: offsetPageMeta(windows.pending.offset, windows.pending.limit, 0, 0),
          active: offsetPageMeta(windows.active.offset, windows.active.limit, 0, 0),
          history: offsetPageMeta(windows.history.offset, windows.history.limit, 0, 0),
        },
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
    const sections = {
      pending: {
        where: `AND merchant_status = 'PENDING'
            AND status IN ('SEARCHING', 'SCHEDULED')`,
        order: "merchant_respond_deadline ASC NULLS LAST, created_at ASC",
      },
      active: {
        where: `AND merchant_status IN ('ACCEPTED', 'PREPARING', 'READY')
            AND status NOT IN ('COMPLETED', 'CANCELLED')`,
        order: "created_at ASC",
      },
      history: {
        where: `AND (merchant_status IN ('REJECTED', 'EXPIRED')
                 OR status IN ('COMPLETED', 'CANCELLED'))
            AND ((created_at AT TIME ZONE 'Asia/Jakarta')::date
                   = (now() AT TIME ZONE 'Asia/Jakarta')::date
                 OR (updated_at AT TIME ZONE 'Asia/Jakarta')::date
                   = (now() AT TIME ZONE 'Asia/Jakarta')::date)`,
        order: "updated_at DESC",
      },
    };
    // Komisi/bersih/owner_name hanya OWNER outlet order itu (bug 9):
    // peran sesi per outlet diteruskan ke serializer.
    const roleByMerchant = new Map(selected.map((m) => [m.id, m.access_role]));
    const loaded = {};
    await Promise.all(
      Object.entries(sections).map(async ([name, section]) => {
        const { offset, limit } = windows[name];
        const [rowsRes, totalRes] = await Promise.all([
          query(
            `SELECT * FROM tinulung_orders
              WHERE ${baseWhere} ${section.where}
              ORDER BY ${section.order}
              LIMIT $2 OFFSET $3`,
            [merchantIds, limit, offset],
          ),
          query(
            `SELECT count(*)::int AS total FROM tinulung_orders
              WHERE ${baseWhere} ${section.where}`,
            [merchantIds],
          ),
        ]);
        loaded[name] = {
          orders: rowsRes.rows.map((r) =>
            serializeMerchantOrder(r, { now, accessRole: roleByMerchant.get(r.merchant_id) })),
          meta: offsetPageMeta(
            offset,
            limit,
            totalRes.rows[0]?.total ?? 0,
            rowsRes.rows.length,
          ),
        };
      }),
    );
    return ok({
      server_now: now.toISOString(),
      merchants: selected.map((m) => ({
        id: m.id,
        nama: m.nama ?? null,
        status: m.status ?? null,
        access_role: m.access_role ?? null,
      })),
      pending: loaded.pending.orders,
      active: loaded.active.orders,
      history: loaded.history.orders,
      counts: {
        pending: loaded.pending.meta.total,
        active: loaded.active.meta.total,
        history: loaded.history.meta.total,
      },
      pagination: {
        pending: loaded.pending.meta,
        active: loaded.active.meta,
        history: loaded.history.meta,
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
