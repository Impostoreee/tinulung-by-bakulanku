// GET  /api/tinulung/food/merchants — publik: merchant AKTIF + menu
//      AKTIF-nya (dipakai wizard T-Food). Bila pemanggil admin (sesi
//      ADMIN), semua merchant + semua menu ikut (dipakai halaman admin).
// POST /api/tinulung/food/merchants — admin only: tambah merchant.
// KOMISI MERCHANT = 0 — BELUM DIPUTUSKAN Andrea: endpoint ini TIDAK
// menerima/menyimpan komisi apa pun; merchant dibayar penuh harga menu.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin, getSessionUser } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

function serializeMerchant(row, menus) {
  return {
    id: row.id,
    nama: row.nama,
    alamat: row.alamat,
    jam_buka: row.jam_buka,
    jam_tutup: row.jam_tutup,
    aktif: row.aktif,
    created_at: row.created_at,
    menus: (menus || []).map((m) => ({
      id: m.id,
      merchant_id: m.merchant_id,
      nama: m.nama,
      harga: Number(m.harga),
      kategori: m.kategori,
      aktif: m.aktif,
      created_at: m.created_at,
    })),
  };
}

export async function GET(request) {
  const lang = await getServerLang();
  let isAdmin = false;
  try {
    const user = await getSessionUser(request);
    isAdmin = user?.role === "ADMIN";
  } catch {
    isAdmin = false;
  }
  try {
    const { rows: merchants } = await query(
      `SELECT id, nama, alamat, jam_buka, jam_tutup, aktif, created_at
         FROM tinulung_food_merchants
        ${isAdmin ? "" : "WHERE aktif = true "}
        ORDER BY nama ASC`,
    );
    const { rows: menus } = await query(
      `SELECT id, merchant_id, nama, harga, kategori, aktif, created_at
         FROM tinulung_food_menus
        ${isAdmin ? "" : "WHERE aktif = true "}
        ORDER BY kategori ASC, nama ASC`,
    );
    const byMerchant = new Map();
    for (const m of menus) {
      if (!byMerchant.has(m.merchant_id)) byMerchant.set(m.merchant_id, []);
      byMerchant.get(m.merchant_id).push(m);
    }
    return ok({
      merchants: merchants.map((r) => serializeMerchant(r, byMerchant.get(r.id) || [])),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const nama = String(body.nama ?? "").trim();
  if (!nama) {
    return fail(serverErr(lang, "srv.food.merchant_name_required"), 400, "INVALID_BODY");
  }
  if (nama.length > 120) {
    return fail(serverErr(lang, "srv.food.merchant_name_too_long"), 400, "INVALID_BODY");
  }
  const alamat = String(body.alamat ?? "").trim();
  const jamBuka = String(body.jam_buka ?? "").trim();
  const jamTutup = String(body.jam_tutup ?? "").trim();
  const aktif = body.aktif !== false;
  try {
    const { rows } = await query(
      `INSERT INTO tinulung_food_merchants (nama, alamat, jam_buka, jam_tutup, aktif)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [nama, alamat, jamBuka, jamTutup, aktif],
    );
    return ok({ merchant: serializeMerchant(rows[0], []) }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
