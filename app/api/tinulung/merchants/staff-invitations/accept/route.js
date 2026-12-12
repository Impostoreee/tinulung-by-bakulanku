// POST /api/tinulung/merchants/staff-invitations/accept — pemilik
// nomor menerima undangan staf pending (bug 5). Body:
// { phone, code, name? } — code = OTP WhatsApp purpose LOGIN yang
// diminta lewat POST /auth/otp/request yang sama seperti masuk.
// Kepemilikan nomor dibuktikan OTP DULU; sesudah itu:
//   - tidak ada undangan pending belum kedaluwarsa untuk nomor ini
//     -> 403 generik (sama seperti masuk merchant gagal);
//   - nomor akun peran lain (pelanggan/driver/admin) -> 403 generik
//     yang sama (satu nomor satu peran; undangan tetap pending
//     sampai kedaluwarsa/dicabut pemilik);
//   - nomor belum punya akun -> akun MERCHANT dibuat SEKARANG
//     dengan nama dari penerima (name wajib), phone_verified=true;
//   - akun MERCHANT -> diberi akses outlet pengundang (sudah staf
//     aktif = peran diperbarui sesuai undangan).
// Semua undangan pending nomor ini (bisa dari beberapa outlet)
// diterima sekaligus dalam satu transaksi berkunci baris undangan;
// undangan dari outlet SUSPENDED/REJECTED TIDAK diaktifkan (tetap
// pending). Berhasil -> sesi MERCHANT + { user, merchant } sama
// seperti masuk OTP, jadi penerima langsung masuk portal.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { verifyOtp } from "../../../../../lib/tinulung-otp.js";
import {
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import { serializeMerchant } from "../../../../../lib/tinulung-merchant.js";
import {
  getFirstAccessibleMerchant,
  grantMerchantStaffAccess,
  staffInviteDecision,
  isMerchantLocked,
} from "../../../../../lib/tinulung-merchant-access.js";
import { normalizeDeviceSignals } from "../../../../../lib/tinulung-fake-order.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  const name = String(body.name ?? "").trim().slice(0, 100);
  try {
    const { phone } = await verifyOtp(body.phone, body.code, "LOGIN");
    const result = await withTransaction(async (client) => {
      const { rows: invites } = await client.query(
        `SELECT i.*, m.status AS merchant_status,
                m.owner_user_id AS merchant_owner_user_id
           FROM tinulung_merchant_staff_invitations i
           JOIN tinulung_food_merchants m ON m.id = i.merchant_id
          WHERE i.phone = $1 AND i.status = 'PENDING'
            AND i.expires_at > now()
          ORDER BY i.created_at ASC
          FOR UPDATE OF i`,
        [phone],
      );
      const acceptable = invites.filter(
        (inv) => !isMerchantLocked(inv.merchant_status),
      );
      if (acceptable.length === 0) return { error: "generic" };

      const { rows: userRows } = await client.query(
        "SELECT * FROM tinulung_users WHERE phone = $1 LIMIT 1 FOR UPDATE",
        [phone],
      );
      let user = userRows[0] ?? null;
      const decision = staffInviteDecision(user);
      if (decision === "conflict") return { error: "generic" };
      if (decision === "create") {
        if (!name) return { error: "name_required" };
        const { rows } = await client.query(
          `INSERT INTO tinulung_users (role, name, phone, phone_verified)
           VALUES ('MERCHANT', $1, $2, true)
           RETURNING *`,
          [name, phone],
        );
        user = rows[0];
      } else if (!user.phone_verified) {
        await client.query(
          "UPDATE tinulung_users SET phone_verified = true, updated_at = now() WHERE id = $1",
          [user.id],
        );
        user = { ...user, phone_verified: true };
      }

      const queryFn = client.query.bind(client);
      for (const inv of acceptable) {
        // Pemilik outlet yang mengundang nomornya sendiri: undangan
        // selesai tanpa baris staf (sudah akses penuh sebagai OWNER).
        if (String(inv.merchant_owner_user_id) !== String(user.id)) {
          await grantMerchantStaffAccess(
            {
              merchantId: inv.merchant_id,
              userId: user.id,
              role: inv.role,
              invitedBy: inv.invited_by,
            },
            { queryFn },
          );
        }
        await client.query(
          `UPDATE tinulung_merchant_staff_invitations
              SET status = 'ACCEPTED', accepted_by = $2,
                  accepted_at = now()
            WHERE id = $1 AND status = 'PENDING'`,
          [inv.id, user.id],
        );
      }
      return { user, accepted: acceptable.length };
    });
    if (result.error === "name_required") {
      return fail(
        serverErr(lang, "srv.merchant.staff_invite_name_required"),
        400,
        "INVALID_BODY",
      );
    }
    if (result.error) {
      return fail(serverErr(lang, "srv.merchant.signin_failed"), 403, "MERCHANT_NOT_FOUND");
    }
    const merchant = await getFirstAccessibleMerchant(result.user);
    if (!merchant) {
      return fail(serverErr(lang, "srv.merchant.not_linked"), 403, "MERCHANT_NOT_LINKED");
    }
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: result.user.id,
      role: "MERCHANT",
      userAgent: meta.userAgent,
      ip: meta.ip,
      ...normalizeDeviceSignals(body),
    });
    const res = ok({
      user: publicUser(result.user),
      merchant: serializeMerchant(merchant, { accessRole: merchant.access_role }),
      accepted_invitations: result.accepted,
      message: serverErr(lang, "srv.merchant.staff_invite_accepted"),
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    if (err.code === "INVALID_BODY")
      return fail(serverErr(lang, "srv.otp.invalid_body"), 400, err.code);
    if (err.code === "NO_ACTIVE_CODE")
      return fail(serverErr(lang, "srv.otp.no_active_code"), 400, err.code);
    if (err.code === "WRONG_CODE")
      return fail(serverErr(lang, "srv.otp.wrong_code"), 401, err.code);
    if (err.code === "RATE_LIMITED")
      return fail(serverErr(lang, "srv.otp.too_many_attempts"), 429, err.code);
    return dbErrorResponse(err, lang);
  }
}
