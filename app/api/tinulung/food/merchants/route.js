// GET  /api/tinulung/food/merchants — publik: merchant APPROVED +
//      AKTIF saja (pendaftar PENDING/REJECTED/SUSPENDED tidak tampil
//      ke pelanggan) + menu AKTIF-nya (dipakai wizard T-Food). Bila
//      pemanggil admin (sesi ADMIN), semua merchant + semua menu ikut
//      (dipakai halaman admin), termasuk data pemilik/rekening
//      tersamar + komisi.
// POST /api/tinulung/food/merchants — admin only: tambah merchant
//      (langsung APPROVED, tanpa akun portal).
// KOMISI MERCHANT = 10% dari harga makanan (keputusan Andrea 11 Des
// 2026, migrasi 034) — commission_percent per merchant bawaan 10.
// Komisi + rekening TIDAK PERNAH masuk serialisasi publik.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin, getSessionUser } from "../../../../lib/tinulung-auth.js";
import { serializeMerchant } from "../../../../lib/tinulung-merchant.js";
import { query } from "../../../../lib/tinulung-db.js";

function serializeMenus(menus) {
  return (menus || []).map((m) => ({
    id: m.id,
    merchant_id: m.merchant_id,
    nama: m.nama,
    harga: Number(m.harga),
    kategori: m.kategori,
    aktif: m.aktif,
    created_at: m.created_at,
  }));
}

// Serialisasi PUBLIK (pelanggan): tanpa komisi, tanpa rekening,
// tanpa data pemilik. foto_url publik disertakan bila ada (route
// fotonya sendiri hanya melayani publik untuk APPROVED + aktif).
function serializePublicMerchant(row, menus) {
  return {
    id: row.id,
    nama: row.nama,
    alamat: row.alamat,
    telepon: row.telepon ?? null,
    foto_url: row.foto_url ?? null,
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    jam_buka: row.jam_buka,
    jam_tutup: row.jam_tutup,
    aktif: row.aktif,
    is_open: row.is_open === true,
    created_at: row.created_at,
    menus: serializeMenus(menus),
  };
}

function serializeAdminMerchant(row, menus) {
  return {
    ...serializeMerchant(row, { admin: true }),
    menus: serializeMenus(menus),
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
      `SELECT m.*, u.name AS owner_name, u.email AS owner_email,
              u.phone AS owner_phone
         FROM tinulung_food_merchants m
         LEFT JOIN tinulung_users u ON u.id = m.owner_user_id
        ${isAdmin ? "" : "WHERE m.aktif = true AND m.status = 'APPROVED' "}
        ORDER BY m.nama ASC`,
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
      merchants: merchants.map((r) =>
        isAdmin
          ? serializeAdminMerchant(r, byMerchant.get(r.id) || [])
          : serializePublicMerchant(r, byMerchant.get(r.id) || []),
      ),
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
    // Merchant buatan admin langsung APPROVED (sudah diverifikasi
    // admin sendiri); is_open mengikuti aktif supaya merchant aktif
    // buatan admin siap jualan seperti sebelum Batch A. Komisi
    // bawaan 10% (keputusan Andrea 11 Des 2026).
    const { rows } = await query(
      `INSERT INTO tinulung_food_merchants
         (nama, alamat, jam_buka, jam_tutup, aktif, status, is_open,
          commission_percent)
       VALUES ($1, $2, $3, $4, $5, 'APPROVED', $5, 10) RETURNING *`,
      [nama, alamat, jamBuka, jamTutup, aktif],
    );
    return ok({ merchant: serializeAdminMerchant(rows[0], []) }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
