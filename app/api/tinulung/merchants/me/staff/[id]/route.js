// PATCH  /api/tinulung/merchants/me/staff/[id] — OWNER outlet itu
//        mengubah peran staf aktif. Body { role: "MANAGER"|"STAFF" }.
//        Respons { staff }.
// DELETE /api/tinulung/merchants/me/staff/[id] — OWNER mencabut
//        akses staf (status REVOKED, baris dipertahankan). Berlaku
//        seketika: akses dicek ke tabel pada setiap request, jadi
//        request berikutnya staf itu langsung ditolak.
//        Respons { revoked: true, staff }.
// Outlet SUSPENDED ditolak 403 (hanya lihat, bug sisa C).
// Anti-IDOR: baris staf outlet yang bukan milik sesi -> 404 (sama
// seperti tidak ada); sudah dicabut -> 404.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../../lib/tinulung-auth.js";
import {
  MERCHANT_STAFF_ROLES,
  getMerchantStaffById,
  updateMerchantStaffRole,
  revokeMerchantStaffAccess,
  serializeMerchantStaff,
} from "../../../../../../lib/tinulung-merchant-access.js";

// Baris staf aktif milik outlet sesi (sesi = OWNER outlet itu),
// atau null untuk semua kasus lain (anti-IDOR seragam 404).
async function ownedActiveStaff(auth, id) {
  const row = await getMerchantStaffById(id);
  if (
    !row ||
    row.status !== "ACTIVE" ||
    String(row.merchant_owner_user_id) !== String(auth.user.id)
  ) {
    return null;
  }
  return row;
}

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const role = String(body.role ?? "").trim().toUpperCase();
  if (!MERCHANT_STAFF_ROLES.includes(role)) {
    return fail(serverErr(lang, "srv.merchant.staff_role_invalid"), 400, "INVALID_ROLE");
  }
  try {
    const row = await ownedActiveStaff(auth, id);
    if (!row) {
      return fail(serverErr(lang, "srv.merchant.staff_not_found"), 404, "NOT_FOUND");
    }
    // Outlet SUSPENDED hanya lihat (bug sisa C) — dicek SESUDAH
    // kepemilikan supaya bukan-pemilik tetap 404 (anti-IDOR).
    if (row.merchant_status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    const updated = await updateMerchantStaffRole(row.id, role);
    if (!updated) {
      return fail(serverErr(lang, "srv.merchant.staff_not_found"), 404, "NOT_FOUND");
    }
    return ok({
      staff: serializeMerchantStaff({
        ...updated,
        user_name: row.user_name,
        user_phone: row.user_phone,
        user_email: row.user_email,
      }),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function DELETE(request, context) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const row = await ownedActiveStaff(auth, id);
    if (!row) {
      return fail(serverErr(lang, "srv.merchant.staff_not_found"), 404, "NOT_FOUND");
    }
    if (row.merchant_status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    const revoked = await revokeMerchantStaffAccess(row.id, auth.user.id);
    if (!revoked) {
      return fail(serverErr(lang, "srv.merchant.staff_not_found"), 404, "NOT_FOUND");
    }
    return ok({
      revoked: true,
      staff: serializeMerchantStaff({
        ...revoked,
        user_name: row.user_name,
        user_phone: row.user_phone,
        user_email: row.user_email,
      }),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
