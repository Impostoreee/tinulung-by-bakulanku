// GET  /api/tinulung/food/merchants — publik: HANYA merchant yang
//      tampil ke pelanggan (Batch B): APPROVED + aktif + checklist
//      lengkap (foto outlet + jam operasional + menu berfoto;
//      merchant admin lama owner NULL dikecualikan/grandfather)
//      DAN sedang buka efektif (saklar is_open, tidak tutup
//      sementara, di dalam jam operasional Asia/Jakarta). Menu
//      publik hanya aktif + tersedia, urut kategori, urutan, nama.
//      Bila pemanggil admin (sesi ADMIN), semua merchant + semua
//      menu ikut (halaman admin), termasuk pemilik/rekening
//      tersamar + komisi + status_efektif + checklist.
// POST /api/tinulung/food/merchants — admin only: tambah merchant
//      (langsung APPROVED, tanpa akun portal). Field Batch B yang
//      didukung: jam_operasional, is_open, telepon, latitude,
//      longitude (selain nama, alamat, jam_buka, jam_tutup, aktif).
// KOMISI MERCHANT = 10% dari harga makanan (keputusan Andrea 11 Des
// 2026, migrasi 034) — commission_percent per merchant bawaan 10.
// Komisi + rekening + pemilik TIDAK PERNAH masuk serialisasi publik.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin, getSessionUser } from "../../../../lib/tinulung-auth.js";
import {
  serializeMenu,
  serializeMerchantWithShop,
  listMenusByMerchantIds,
  validateMerchantUpdate,
} from "../../../../lib/tinulung-merchant.js";
import {
  parseJamOperasional,
  tampilKePelanggan,
} from "../../../../lib/tinulung-merchant-hours.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  listLiveMerchantPromosByMerchantIds,
  serializePublicMerchantPromo,
} from "../../../../lib/tinulung-merchant-promo.js";
import { merchantReviewSummariesByMerchantIds } from "../../../../lib/tinulung-merchant-reviews.js";

// Serialisasi PUBLIK (pelanggan): tanpa komisi, tanpa rekening,
// tanpa data pemilik. Hanya merchant yang sedang buka yang sampai
// ke sini, jadi buka selalu true + status_efektif BUKA.
function serializePublicMerchant(row, menus, promos = [], reviewSummary = null) {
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
    jam_operasional: parseJamOperasional(row.jam_operasional),
    aktif: row.aktif,
    is_open: row.is_open === true,
    buka: true,
    status_efektif: { buka: true, alasan: "BUKA" },
    created_at: row.created_at,
    menus: menus
      .filter((m) => m.aktif === true && m.tersedia !== false)
      .map(serializeMenu),
    // Promo mandiri warung yang sedang berlaku (Batch F Fase 2):
    // badge persen + syarat min/maks untuk wizard; promo terbaik
    // yang memenuhi min diterapkan otomatis di wizard dan
    // divalidasi ulang server saat order dibuat. Tanpa kuota.
    promos: promos.map(serializePublicMerchantPromo),
    // Ulasan warung (Batch F Fase 3): rata-rata bintang + jumlah
    // dari ulasan asli tidak tersembunyi. Tanpa ulasan =
    // rating_avg null + rating_count 0 (tanpa bintang karangan).
    rating_avg: reviewSummary?.rating_avg ?? null,
    rating_count: reviewSummary?.rating_count ?? 0,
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
    // Semua menu (termasuk habis/nonaktif) dibutuhkan untuk
    // checklist menu berfoto; yang ditampilkan ke publik disaring
    // di serializePublicMerchant.
    const menusByMerchant = await listMenusByMerchantIds(
      merchants.map((m) => m.id),
    );
    const now = new Date();
    const promosByMerchant = await listLiveMerchantPromosByMerchantIds(
      query,
      merchants.map((m) => m.id),
      now,
    );
    // Agregat ulasan warung (Fase 3). Tabel ulasan belum ada
    // (migrasi 041 belum diterapkan) tidak boleh menjatuhkan
    // daftar warung — warung tampil tanpa bintang.
    let reviewsByMerchant = new Map();
    try {
      reviewsByMerchant = await merchantReviewSummariesByMerchantIds(
        query,
        merchants.map((m) => m.id),
      );
    } catch {
      reviewsByMerchant = new Map();
    }
    if (isAdmin) {
      return ok({
        merchants: merchants.map((row) => ({
          ...serializeMerchantWithShop(row, menusByMerchant.get(row.id) || [], {
            admin: true,
            now,
          }),
          promos: (promosByMerchant.get(row.id) || []).map(
            serializePublicMerchantPromo,
          ),
          rating_avg: reviewsByMerchant.get(String(row.id))?.rating_avg ?? null,
          rating_count: reviewsByMerchant.get(String(row.id))?.rating_count ?? 0,
        })),
      });
    }
    return ok({
      merchants: merchants
        .filter((row) =>
          tampilKePelanggan(row, menusByMerchant.get(row.id) || [], now),
        )
        .map((row) =>
          serializePublicMerchant(
            row,
            menusByMerchant.get(row.id) || [],
            promosByMerchant.get(row.id) || [],
            reviewsByMerchant.get(String(row.id)) || null,
          ),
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
  // Field Batch B opsional divalidasi validator yang sama dengan
  // PATCH pemilik (jam_operasional, is_open, telepon, koordinat).
  const extra = {};
  for (const key of ["jam_operasional", "is_open", "telepon", "latitude", "longitude"]) {
    if (Object.prototype.hasOwnProperty.call(body, key)) extra[key] = body[key];
  }
  const check = validateMerchantUpdate(extra);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  try {
    // Merchant buatan admin langsung APPROVED (sudah diverifikasi
    // admin sendiri); is_open mengikuti aktif (kecuali admin
    // mengirim is_open eksplisit) supaya merchant aktif buatan
    // admin siap jualan seperti sebelum Batch A. Komisi bawaan
    // 10% (keputusan Andrea 11 Des 2026).
    const { rows } = await query(
      `INSERT INTO tinulung_food_merchants
         (nama, alamat, jam_buka, jam_tutup, aktif, status, is_open,
          commission_percent, jam_operasional, telepon, latitude, longitude)
       VALUES ($1, $2, $3, $4, $5, 'APPROVED', $6, 10, $7, $8, $9, $10)
       RETURNING *`,
      [
        nama,
        alamat,
        jamBuka,
        jamTutup,
        aktif,
        check.value.is_open ?? aktif,
        check.value.jam_operasional ?? null,
        check.value.telepon ?? null,
        check.value.latitude ?? null,
        check.value.longitude ?? null,
      ],
    );
    return ok(
      { merchant: serializeMerchantWithShop(rows[0], [], { admin: true }) },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
