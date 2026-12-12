// GET   /api/tinulung/merchants/me — profil + semua outlet yang
//       bisa diakses akun merchant yang sedang masuk (sesi MERCHANT):
//       outlet milik sendiri (access_role OWNER) + outlet tempat ia
//       staf aktif (MANAGER/STAFF, Batch F). Anti-IDOR lewat
//       listAccessibleMerchants. Respons { user, merchants: [...] }
//       (milik sendiri dulu, terlama dulu); tiap merchant memuat
//       access_role, parent_merchant_id, jam_operasional,
//       tutup_sementara_*, status_efektif, checklist, menus[].
//       Rekening hanya untuk OWNER, komisi disembunyikan dari STAFF
//       (serializeMerchant).
// PATCH /api/tinulung/merchants/me — ubah outlet yang bisa diakses.
//       Body { merchant_id?, nama?, alamat?, telepon?, latitude?,
//       longitude?, is_open?, jam_operasional?,
//       tutup_sementara_sampai? (ISO/null), tutup_sementara_alasan?,
//       bank_name?, account_number?, account_holder? }.
//       merchant_id kosong = outlet pertama yang bisa diakses.
//       Hak per field (merchantUpdateMinRole): hanya is_open =
//       STAFF boleh; profil/jam/tutup sementara = MANAGER+;
//       rekening = OWNER saja. Outlet tanpa akses -> 404, peran
//       kurang -> 403. SUSPENDED/REJECTED ditolak 403 (hanya lihat).
//       Ganti rekening nyata: nama pemilik efektif wajib = KTP +
//       current_password pemilik (step-up); payout PENDING tetap
//       memakai snapshot rekening lama (bank_change_notice).
//       Respons { merchant } bentuk sama seperti item GET.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  requireMerchant,
  publicUser,
  verifyPasswordOrDummy,
  PASSWORD_MAX_LENGTH,
} from "../../../../lib/tinulung-auth.js";
import {
  checkLoginRateLimit,
  recordLoginFailure,
  recordLoginSuccess,
  normalizeLoginIdentifier,
  clientIp,
} from "../../../../lib/tinulung-auth-rate-limit.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  serializeMerchantWithShop,
  listMenusByMerchantIds,
  listMenusForMerchant,
  validateMerchantUpdate,
  accountHolderMatchesKtp,
  bankDetailsChanged,
} from "../../../../lib/tinulung-merchant.js";
import {
  listAccessibleMerchants,
  requireMerchantAccess,
  merchantUpdateMinRole,
  merchantLockedError,
} from "../../../../lib/tinulung-merchant-access.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  try {
    const rows = await listAccessibleMerchants(auth.user);
    const menusByMerchant = await listMenusByMerchantIds(rows.map((r) => r.id));
    const now = new Date();
    return ok({
      user: publicUser(auth.user),
      merchants: rows.map((row) =>
        serializeMerchantWithShop(row, menusByMerchant.get(row.id) || [], {
          now,
          accessRole: row.access_role,
        }),
      ),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function PATCH(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const merchantId = String(body.merchant_id ?? "").trim();
  const check = validateMerchantUpdate(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  const entries = Object.entries(check.value);
  if (entries.length === 0) {
    return fail(serverErr(lang, "srv.merchant.no_changes"), 400, "INVALID_BODY");
  }
  try {
    const access = await requireMerchantAccess(
      auth.user,
      merchantId || null,
      merchantUpdateMinRole(entries.map(([col]) => col)),
      { lang },
    );
    if (access.error) return access.error;
    const outlet = access.merchant;
    const locked = merchantLockedError(lang, outlet.status);
    if (locked) return locked;
    // Ganti rekening (bug 7): perubahan nyata pada bank/nomor/nama
    // pemilik rekening wajib (a) nama pemilik rekening EFEKTIF
    // (baru atau yang sudah tersimpan — termasuk PATCH nomor saja)
    // sama dengan nama KTP pemilik, dan (b) step-up kata sandi
    // pemilik saat ini. Field rekening yang dikirim tanpa berubah
    // (UI profil selalu mengirim bank/nama) tidak memicu keduanya.
    const bankChanged = bankDetailsChanged(outlet, check.value);
    if (bankChanged) {
      const effectiveHolder =
        check.value.account_holder ?? outlet.account_holder;
      if (!accountHolderMatchesKtp(outlet.owner_name, effectiveHolder)) {
        return fail(
          serverErr(lang, "srv.merchant.account_holder_mismatch_ktp"),
          400,
          "ACCOUNT_HOLDER_MISMATCH_KTP",
        );
      }
      const currentPassword = String(body.current_password ?? "");
      if (!currentPassword) {
        return fail(
          serverErr(lang, "srv.merchant.bank_step_up_required"),
          401,
          "BANK_STEP_UP_REQUIRED",
        );
      }
      const accountKey = normalizeLoginIdentifier(
        outlet.owner_email || outlet.owner_phone || "",
      );
      const ip = clientIp(request);
      const limited = await checkLoginRateLimit({
        scope: "password",
        accountKey,
        ip,
        lang,
      });
      if (limited) return limited.error;
      const { rows: ownerRows } = await query(
        "SELECT password_hash FROM tinulung_users WHERE id = $1 LIMIT 1",
        [outlet.owner_user_id],
      );
      const passwordOk =
        currentPassword.length <= PASSWORD_MAX_LENGTH &&
        verifyPasswordOrDummy(currentPassword, ownerRows[0]?.password_hash);
      if (!passwordOk) {
        await recordLoginFailure({ scope: "password", accountKey, ip });
        return fail(
          serverErr(lang, "srv.merchant.bank_step_up_failed"),
          401,
          "BANK_STEP_UP_FAILED",
        );
      }
      await recordLoginSuccess({ scope: "password", accountKey });
    }
    const sets = entries.map(([col], i) => `${col} = $${i + 1}`);
    const values = entries.map(([, val]) => val);
    values.push(outlet.id);
    const { rows } = await query(
      `UPDATE tinulung_food_merchants SET ${sets.join(", ")}
        WHERE id = $${values.length}
        RETURNING *`,
      values,
    );
    const menus = await listMenusForMerchant(outlet.id);
    // Payout yang sudah antre memakai snapshot rekening lama
    // (migrasi 038) — beri tahu pemilik supaya tidak mengira
    // payout antre ikut pindah ke rekening baru.
    let bankChangeNotice = null;
    if (bankChanged) {
      const { rows: pendingRows } = await query(
        `SELECT COUNT(*)::int AS total FROM tinulung_merchant_payouts
          WHERE merchant_id = $1 AND status = 'PENDING'`,
        [outlet.id],
      ).catch(() => ({ rows: [{ total: 0 }] }));
      bankChangeNotice = {
        pending_payouts: Number(pendingRows[0]?.total ?? 0),
        snapshot_kept: true,
        message: serverErr(lang, "srv.merchant.bank_snapshot_notice"),
      };
    }
    return ok({
      ...(bankChangeNotice ? { bank_change_notice: bankChangeNotice } : {}),
      merchant: serializeMerchantWithShop(
        {
          ...rows[0],
          owner_name: outlet.owner_name,
          owner_email: outlet.owner_email,
          owner_phone: outlet.owner_phone,
        },
        menus,
        { accessRole: access.role },
      ),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
