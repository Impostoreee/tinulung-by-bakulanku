// POST /api/tinulung/merchants/register — pendaftaran merchant T-Food
// (T Merchant Batch A, 11 Des 2026). multipart/form-data:
//   owner_name, phone, email, password, password_confirm,
//   nama (warung), alamat, telepon? (bawaan phone),
//   latitude?/longitude?, bank_name, account_number, account_holder,
//   foto? (file gambar JPG/PNG/WebP maks 5 MB).
// Syarat: OTP REGISTRATION terverifikasi <= 10 menit untuk phone
// (pola pendaftaran driver — tutup celah daftar pakai nomor orang
// lain). Satu nomor/email = satu akun peran apa pun (409 bila sudah
// terdaftar). Hasil: user role MERCHANT + merchant status PENDING
// (aktif=false, is_open=false, komisi 10% — keputusan Andrea 11 Des
// 2026), menunggu verifikasi manual admin; sesi MERCHANT langsung
// diterbitkan supaya pendaftar bisa melihat statusnya di portal.
// Respons 201 { user, merchant, message }.
import { ok, fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  hashPassword,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../lib/tinulung-auth.js";
import { hasRecentVerifiedOtp, consumeVerifiedOtp } from "../../../../lib/tinulung-otp.js";
import { assertDeviceNotBlocked, normalizeDeviceSignals } from "../../../../lib/tinulung-fake-order.js";
import { query, withTransaction } from "../../../../lib/tinulung-db.js";
import {
  serializeMerchant,
  validateMerchantRegistration,
  merchantPhotoUrl,
  DEFAULT_COMMISSION_PERCENT,
} from "../../../../lib/tinulung-merchant.js";
import {
  validateMerchantPhotoFile,
  saveMerchantPhotoFile,
  declaredBodyTooLarge,
} from "../../../../lib/tinulung-doc-storage.js";

export async function POST(request) {
  const lang = await getServerLang();
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return fail(serverErr(lang, "srv.merchant.name_required"), 400, "INVALID_BODY");
  }
  // Ukuran body dinyatakan klien diperiksa SEBELUM formData()
  // membaca/mem-parse seluruh unggahan (bug T-Merchant 12 Des
  // 2026): body jauh di atas batas foto 5 MB + field teks ditolak
  // tanpa pernah dibaca penuh, sejauh platform memungkinkan.
  if (declaredBodyTooLarge(request.headers)) {
    return fail(serverErr(lang, "srv.merchant.photo_too_big"), 400, "INVALID_FILE");
  }
  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(serverErr(lang, "srv.merchant.name_required"), 400, "INVALID_BODY");
  }
  const text = (key) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  const check = validateMerchantRegistration({
    owner_name: text("owner_name"),
    phone: text("phone"),
    email: text("email"),
    password: text("password"),
    password_confirm: text("password_confirm"),
    nama: text("nama"),
    alamat: text("alamat"),
    telepon: text("telepon"),
    latitude: text("latitude"),
    longitude: text("longitude"),
    bank_name: text("bank_name"),
    account_number: text("account_number"),
    account_holder: text("account_holder"),
  });
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  const v = check.value;
  try { await assertDeviceNotBlocked(request, { device_id: text("device_id"), device_fingerprint: text("device_fingerprint") }); } catch (err) { return dbErrorResponse(err, lang); }

  const foto = form.get("foto");
  let fotoBuffer = null;
  let fotoMime = null;

  try {
    // OTP pendaftaran wajib (pola driver): nomor harus sudah
    // terverifikasi kode REGISTRATION dalam 10 menit terakhir.
    const phoneVerified = await hasRecentVerifiedOtp(v.phone, "REGISTRATION", 10);
    if (!phoneVerified) {
      return fail(
        serverErr(lang, "srv.merchant.phone_not_verified"),
        400,
        "PHONE_NOT_VERIFIED",
      );
    }
    // Satu nomor/email = satu akun, peran apa pun (pelanggan/driver/
    // merchant/admin). Dicek SETELAH OTP terbukti milik pendaftar.
    const dup = await query(
      `SELECT id FROM tinulung_users
        WHERE phone = $1 OR lower(email) = $2 LIMIT 1`,
      [v.phone, v.email],
    );
    if (dup.rows.length > 0) {
      return fail(
        serverErr(lang, "srv.merchant.phone_or_email_taken"),
        409,
        "PHONE_OR_EMAIL_TAKEN",
      );
    }

    // Foto outlet opsional diproses SESUDAH OTP terbukti milik
    // pendaftar (dan nomor/email bebas) — unggahan dari nomor yang
    // belum terverifikasi tidak pernah dibaca isinya. Ukuran dari
    // metadata part diperiksa sebelum arrayBuffer() menyalin isi
    // file; magic bytes tetap diperiksa validator sesudahnya.
    // Part file kosong dari browser = tidak ada foto.
    if (foto && typeof foto !== "string" && foto.size > 0) {
      const metaCheck = validateMerchantPhotoFile({
        fileName: foto.name,
        mimeType: foto.type,
        sizeBytes: foto.size,
        buffer: null,
      });
      if (!metaCheck.ok) {
        return fail(
          serverErr(
            lang,
            metaCheck.code === "PHOTO_TOO_BIG"
              ? "srv.merchant.photo_too_big"
              : "srv.merchant.photo_invalid",
          ),
          400,
          "INVALID_FILE",
        );
      }
      fotoBuffer = Buffer.from(await foto.arrayBuffer());
      const fotoCheck = validateMerchantPhotoFile({
        fileName: foto.name,
        mimeType: foto.type,
        sizeBytes: foto.size,
        buffer: fotoBuffer,
      });
      if (!fotoCheck.ok) {
        return fail(
          serverErr(
            lang,
            fotoCheck.code === "PHOTO_TOO_BIG"
              ? "srv.merchant.photo_too_big"
              : "srv.merchant.photo_invalid",
          ),
          400,
          "INVALID_FILE",
        );
      }
      fotoMime = fotoCheck.detectedMime;
    }

    const meta = requestMeta(request);
    const result = await withTransaction(async (client) => {
      // Klaim bukti OTP REGISTRATION sekali-pakai di dalam
      // transaksi yang sama: consume hanya mengenai baris yang
      // masih berlaku; 0 baris = bukti sudah di-consume/
      // kedaluwarsa (mis. balapan dua pendaftaran) -> batalkan
      // seluruh transaksi, akun tidak dibuat.
      const consumed = await consumeVerifiedOtp(v.phone, "REGISTRATION", client);
      if (consumed === 0) {
        const err = new Error("PHONE_NOT_VERIFIED");
        err.code = "PHONE_NOT_VERIFIED";
        throw err;
      }
      const { rows: userRows } = await client.query(
        `INSERT INTO tinulung_users
           (role, name, email, phone, password_hash, phone_verified)
         VALUES ('MERCHANT', $1, $2, $3, $4, true)
         RETURNING *`,
        [v.ownerName, v.email, v.phone, hashPassword(v.password)],
      );
      const user = userRows[0];
      const { rows: merchantRows } = await client.query(
        `INSERT INTO tinulung_food_merchants
           (owner_user_id, nama, alamat, telepon, latitude, longitude,
            bank_name, account_number, account_holder,
            status, aktif, is_open, commission_percent)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'PENDING',false,false,$10)
         RETURNING *`,
        [
          user.id,
          v.nama,
          v.alamat,
          v.telepon,
          v.latitude,
          v.longitude,
          v.bankName,
          v.accountNumber,
          v.accountHolder,
          DEFAULT_COMMISSION_PERCENT,
        ],
      );
      let merchant = merchantRows[0];
      if (fotoBuffer) {
        await saveMerchantPhotoFile(client, {
          merchantId: merchant.id,
          fileName: foto.name,
          mimeType: fotoMime,
          buffer: fotoBuffer,
        });
        const { rows: updated } = await client.query(
          `UPDATE tinulung_food_merchants SET foto_url = $1
            WHERE id = $2 RETURNING *`,
          [merchantPhotoUrl(merchant.id), merchant.id],
        );
        merchant = updated[0];
      }
      const tokens = await createSession(
        {
          userId: user.id,
          role: "MERCHANT",
          userAgent: meta.userAgent,
          ip: meta.ip,
          ...normalizeDeviceSignals({ device_id: text("device_id"), device_fingerprint: text("device_fingerprint") }),
        },
        client,
      );
      return { user, merchant, tokens };
    });

    const res = ok(
      {
        user: publicUser(result.user),
        merchant: serializeMerchant({
          ...result.merchant,
          owner_name: result.user.name,
          owner_email: result.user.email,
          owner_phone: result.user.phone,
        }),
        message: serverErr(lang, "srv.merchant.registered"),
      },
      201,
    );
    return attachSessionCookies(res, result.tokens);
  } catch (err) {
    if (err.code === "PHONE_NOT_VERIFIED") {
      return fail(
        serverErr(lang, "srv.merchant.phone_not_verified"),
        400,
        "PHONE_NOT_VERIFIED",
      );
    }
    // Balapan pendaftaran bersamaan: indeks unik phone/email (002).
    if (err.code === "23505") {
      return fail(
        serverErr(lang, "srv.merchant.phone_or_email_taken"),
        409,
        "PHONE_OR_EMAIL_TAKEN",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
