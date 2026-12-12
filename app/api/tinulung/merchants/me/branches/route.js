// POST /api/tinulung/merchants/me/branches — pemilik menambah
// cabang/outlet baru (T Merchant Batch F Fase 1). multipart/form-data:
//   nama, alamat, telepon?, latitude?/longitude?,
//   parent_merchant_id? (outlet induk; kosong = outlet APPROVED
//     pertama milik sesi),
//   copy_bank=true ATAU bank_name+account_number+account_holder,
//   copy_hours=true ATAU jam_operasional (JSON) — keduanya opsional,
//   foto? (JPG/PNG/WebP maks 5 MB, pola pendaftaran).
// Syarat: sesi OWNER outlet induk dan outlet induk APPROVED
// (cabang hanya dari warung yang sudah lolos verifikasi). Cabang =
// baris merchant baru owner sama, parent_merchant_id = induk,
// status PENDING + aktif=false + is_open=false, komisi menyalin
// induk — tampil di antrean verifikasi admin yang sama, lalu menu/
// jam/saldo/pencairan sendiri per merchant_id. MANAGER/STAFF
// ditolak 403, induk tanpa akses 404, induk belum APPROVED 403.
// Respons 201 { merchant, message }.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  serializeMerchant,
  merchantPhotoUrl,
  accountHolderMatchesKtp,
} from "../../../../../lib/tinulung-merchant.js";
import {
  listAccessibleMerchants,
  requireMerchantPermission,
  validateBranchInput,
} from "../../../../../lib/tinulung-merchant-access.js";
import {
  validateMerchantPhotoFile,
  saveMerchantPhotoFile,
  declaredBodyTooLarge,
} from "../../../../../lib/tinulung-doc-storage.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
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
  const check = validateBranchInput({
    nama: text("nama"),
    alamat: text("alamat"),
    telepon: text("telepon"),
    latitude: text("latitude"),
    longitude: text("longitude"),
    parent_merchant_id: text("parent_merchant_id"),
    copy_bank: text("copy_bank"),
    bank_name: text("bank_name"),
    account_number: text("account_number"),
    account_holder: text("account_holder"),
    copy_hours: text("copy_hours"),
    jam_operasional: text("jam_operasional"),
  });
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  const v = check.value;

  const foto = form.get("foto");
  const hasFoto = Boolean(foto && typeof foto !== "string" && foto.size > 0);
  let fotoBuffer = null;
  let fotoMime = null;
  if (hasFoto) {
    // Metadata dulu (ukuran/jenis klaim) — isi file baru dibaca
    // sesudah otorisasi outlet induk di bawah lolos.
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
  }

  try {
    // Outlet induk: pilihan pemilik, atau outlet APPROVED pertama
    // miliknya. requireMerchantPermission memastikan sesi OWNER
    // outlet itu (staf/manager 403, tanpa akses 404).
    let parentId = v.parentMerchantId;
    if (!parentId) {
      const accessible = await listAccessibleMerchants(auth.user);
      const approvedOwned = accessible.find(
        (m) => m.access_role === "OWNER" && m.status === "APPROVED",
      );
      if (!approvedOwned) {
        const ownsAny = accessible.some((m) => m.access_role === "OWNER");
        return ownsAny
          ? fail(serverErr(lang, "srv.merchant.branch_parent_not_approved"), 403, "BRANCH_PARENT_NOT_APPROVED")
          : fail(serverErr(lang, "srv.merchant.role_forbidden"), 403, "MERCHANT_ROLE_FORBIDDEN");
      }
      parentId = approvedOwned.id;
    }
    const access = await requireMerchantPermission(
      auth.user, parentId, "branches.manage", { lang },
    );
    if (access.error) return access.error;
    const parent = access.merchant;
    if (parent.status !== "APPROVED") {
      return fail(
        serverErr(lang, "srv.merchant.branch_parent_not_approved"),
        403,
        "BRANCH_PARENT_NOT_APPROVED",
      );
    }
    if (v.copyBank && (!parent.bank_name || !parent.account_number || !parent.account_holder)) {
      return fail(serverErr(lang, "srv.merchant.bank_required"), 400, "INVALID_BODY");
    }
    // Aturan Andrea: nama rekening pencairan wajib sama dengan nama
    // KTP pemilik, termasuk untuk cabang.
    if (
      !v.copyBank &&
      v.accountHolder &&
      !accountHolderMatchesKtp(parent.owner_name, v.accountHolder)
    ) {
      return fail(
        serverErr(lang, "srv.merchant.account_holder_mismatch_ktp"),
        400,
        "ACCOUNT_HOLDER_MISMATCH_KTP",
      );
    }

    if (hasFoto) {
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

    const jamOperasional = v.copyHours
      ? parent.jam_operasional ?? null
      : v.jamOperasional;
    const merchant = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO tinulung_food_merchants
           (owner_user_id, parent_merchant_id, nama, alamat, telepon,
            latitude, longitude, bank_name, account_number,
            account_holder, jam_operasional,
            status, aktif, is_open, commission_percent)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
                 'PENDING',false,false,$12)
         RETURNING *`,
        [
          auth.user.id,
          parent.id,
          v.nama,
          v.alamat,
          v.telepon ?? parent.telepon ?? null,
          v.latitude,
          v.longitude,
          v.copyBank ? parent.bank_name : v.bankName,
          v.copyBank ? parent.account_number : v.accountNumber,
          v.copyBank ? parent.account_holder : v.accountHolder,
          jamOperasional == null
            ? null
            : typeof jamOperasional === "string"
              ? jamOperasional
              : JSON.stringify(jamOperasional),
          parent.commission_percent ?? 10,
        ],
      );
      let branch = rows[0];
      if (fotoBuffer) {
        await saveMerchantPhotoFile(client, {
          merchantId: branch.id,
          fileName: foto.name,
          mimeType: fotoMime,
          buffer: fotoBuffer,
        });
        const { rows: updated } = await client.query(
          `UPDATE tinulung_food_merchants SET foto_url = $1
            WHERE id = $2 RETURNING *`,
          [merchantPhotoUrl(branch.id), branch.id],
        );
        branch = updated[0];
      }
      return branch;
    });

    return ok(
      {
        merchant: serializeMerchant(
          {
            ...merchant,
            owner_name: parent.owner_name,
            owner_email: parent.owner_email,
            owner_phone: parent.owner_phone,
          },
          { accessRole: "OWNER" },
        ),
        message: serverErr(lang, "srv.merchant.branch_created"),
      },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
