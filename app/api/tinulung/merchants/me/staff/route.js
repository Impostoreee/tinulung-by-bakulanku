// GET  /api/tinulung/merchants/me/staff?merchant_id= — daftar staf
//      aktif satu outlet (khusus OWNER outlet itu, Batch F).
//      merchant_id kosong = outlet pertama milik sesi.
//      Respons { merchant_id, staff: [...] }.
// POST /api/tinulung/merchants/me/staff — OWNER mengundang staf ke
//      satu outlet. Body { merchant_id?, phone, role:
//      "MANAGER"|"STAFF" }.
//      Undangan PENDING (bug 5): TIDAK membuat akun dan TIDAK
//      memberi akses seketika. Akses aktif hanya setelah pemilik
//      nomor menerima undangan lewat OTP WhatsApp di halaman masuk
//      (POST /merchants/staff-invitations/accept); akun MERCHANT
//      baru dibuat saat penerimaan itu dengan nama dari penerima.
//      Respons SELALU seragam 202 { invitation: { id, merchant_id,
//      phone, role, status: "PENDING", expires_at }, message } —
//      sama untuk nomor belum terdaftar/merchant/pelanggan/driver/
//      pemilik sendiri/sudah staf, tanpa nama/email pemilik nomor
//      (anti-enumerasi). Undangan ulang nomor yang sama memperbarui
//      peran + masa berlaku undangan pending yang ada.
//      Batas per outlet: maks 20 pending + maks 20 dibuat/24 jam
//      (429). Outlet SUSPENDED/REJECTED ditolak 403 (hanya lihat).
// GET juga mengembalikan invitations: undangan pending outlet itu
//      (nomor+peran saja, data yang dikirim pemilik sendiri).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  listAccessibleMerchants,
  requireMerchantPermission,
  listMerchantStaff,
  serializeMerchantStaff,
  validateStaffInvite,
  merchantLockedError,
  listPendingStaffInvitations,
  serializeStaffInvitation,
  staffInviteLimitReached,
  STAFF_INVITE_EXPIRY_DAYS,
} from "../../../../../lib/tinulung-merchant-access.js";

// Outlet untuk kelola staf: merchant_id eksplisit diperiksa OWNER;
// kosong = outlet pertama MILIK sesi (bukan outlet stafnya).
async function ownerOutletOrError(auth, merchantId, lang) {
  if (merchantId) {
    return requireMerchantPermission(auth.user, merchantId, "staff.manage", { lang });
  }
  const accessible = await listAccessibleMerchants(auth.user);
  const owned = accessible.find((m) => m.access_role === "OWNER");
  if (!owned) {
    return accessible.length > 0
      ? { error: fail(serverErr(lang, "srv.merchant.role_forbidden"), 403, "MERCHANT_ROLE_FORBIDDEN") }
      : { error: fail(serverErr(lang, "srv.merchant.not_found"), 404, "NOT_FOUND") };
  }
  return { merchant: owned, role: "OWNER" };
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const merchantId = new URL(request.url).searchParams.get("merchant_id");
  try {
    const access = await ownerOutletOrError(auth, merchantId, lang);
    if (access.error) return access.error;
    const [staff, invitations] = await Promise.all([
      listMerchantStaff(access.merchant.id),
      listPendingStaffInvitations(access.merchant.id),
    ]);
    return ok({
      merchant_id: access.merchant.id,
      staff: staff.map(serializeMerchantStaff),
      invitations: invitations.map(serializeStaffInvitation),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const check = validateStaffInvite(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  const v = check.value;
  try {
    const access = await ownerOutletOrError(
      auth, String(body.merchant_id ?? "").trim() || null, lang,
    );
    if (access.error) return access.error;
    const locked = merchantLockedError(lang, access.merchant.status);
    if (locked) return locked;
    const outlet = access.merchant;

    // Transaksi + kunci baris outlet: batas undangan tidak bisa
    // dilompati undangan bersamaan. Nomor TIDAK dicari di
    // tinulung_users sama sekali — keadaan akun nomor itu tidak
    // memengaruhi respons (anti-enumerasi) dan tidak ada akun
    // yang dibuat/diberi akses di sini.
    const result = await withTransaction(async (client) => {
      await client.query(
        "SELECT id FROM tinulung_food_merchants WHERE id = $1 FOR UPDATE",
        [outlet.id],
      );
      const { rows: counts } = await client.query(
        `SELECT
           COUNT(*) FILTER (
             WHERE status = 'PENDING' AND expires_at > now()
           )::int AS pending_count,
           COUNT(*) FILTER (
             WHERE created_at > now() - interval '24 hours'
           )::int AS created_last_day
         FROM tinulung_merchant_staff_invitations
        WHERE merchant_id = $1`,
        [outlet.id],
      );
      // Undangan ulang nomor yang sama = perbarui yang pending,
      // bukan undangan baru — tidak dihitung sebagai pembuatan baru
      // untuk batas harian, tapi tetap tunduk batas pending.
      const { rows: existingInvite } = await client.query(
        `SELECT id FROM tinulung_merchant_staff_invitations
          WHERE merchant_id = $1 AND phone = $2 AND status = 'PENDING'
          LIMIT 1`,
        [outlet.id, v.phone],
      );
      const isRenewal = existingInvite.length > 0;
      if (
        staffInviteLimitReached({
          pendingCount: isRenewal
            ? Math.max(0, counts[0].pending_count - 1)
            : counts[0].pending_count,
          createdLastDay: isRenewal ? 0 : counts[0].created_last_day,
        })
      ) {
        return { limited: true };
      }
      const { rows } = await client.query(
        `INSERT INTO tinulung_merchant_staff_invitations
           (merchant_id, phone, role, status, invited_by, expires_at)
         VALUES ($1, $2, $3, 'PENDING', $4,
                 now() + ($5 || ' days')::interval)
         ON CONFLICT (merchant_id, phone) WHERE status = 'PENDING'
         DO UPDATE SET role = EXCLUDED.role,
                       invited_by = EXCLUDED.invited_by,
                       expires_at = EXCLUDED.expires_at
         RETURNING *`,
        [outlet.id, v.phone, v.role, auth.user.id, String(STAFF_INVITE_EXPIRY_DAYS)],
      );
      return { invitation: rows[0] };
    });
    if (result.limited) {
      return fail(
        serverErr(lang, "srv.merchant.staff_invite_limit"),
        429,
        "STAFF_INVITE_LIMIT",
      );
    }
    return ok(
      {
        invitation: serializeStaffInvitation(result.invitation),
        message: serverErr(lang, "srv.merchant.staff_invite_pending"),
      },
      202,
    );
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
