// GET  /api/tinulung/merchants/me/staff?merchant_id= — daftar staf
//      aktif satu outlet (khusus OWNER outlet itu, Batch F).
//      merchant_id kosong = outlet pertama milik sesi.
//      Respons { merchant_id, staff: [...] }.
// POST /api/tinulung/merchants/me/staff — OWNER mengundang staf ke
//      satu outlet. Body { merchant_id?, phone, name?, role:
//      "MANAGER"|"STAFF" }.
//      - Nomor belum punya akun: dibuatkan akun MERCHANT (nama wajib,
//        tanpa kata sandi awal — staf masuk portal dengan OTP
//        WhatsApp ke nomornya, lalu bisa atur kata sandi sendiri).
//      - Nomor sudah akun MERCHANT: diberi akses outlet ini
//        (sudah staf aktif = perannya diperbarui).
//      - Nomor pelanggan/driver/admin: 409 (satu nomor satu peran).
//      - Nomor pemilik outlet itu sendiri: 409 (sudah akses penuh).
//      Respons { staff, created, role_changed, created_account,
//      message }: created=true hanya bila akses staf baru dibuat,
//      role_changed=true bila undangan ulang mengubah peran staf
//      aktif yang sudah ada; keduanya false = sudah staf dengan
//      peran sama (tidak ada yang berubah). Status 201 bila created,
//      selain itu 200 — pesan tidak lagi selalu "staf ditambahkan".
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  listAccessibleMerchants,
  requireMerchantPermission,
  listMerchantStaff,
  grantMerchantStaffAccess,
  serializeMerchantStaff,
  validateStaffInvite,
  staffInviteDecision,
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
    const staff = await listMerchantStaff(access.merchant.id);
    return ok({
      merchant_id: access.merchant.id,
      staff: staff.map(serializeMerchantStaff),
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
    // Outlet SUSPENDED hanya lihat (bug sisa C): undang staf ditolak
    // 403; GET daftar staf tetap boleh.
    if (access.merchant.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    const outlet = access.merchant;

    const { rows: existingRows } = await query(
      "SELECT id, role, name, phone, email FROM tinulung_users WHERE phone = $1 LIMIT 1",
      [v.phone],
    );
    const existing = existingRows[0] ?? null;
    const decision = staffInviteDecision(existing);
    if (decision === "conflict") {
      return fail(
        serverErr(lang, "srv.merchant.staff_phone_taken_role"),
        409,
        "STAFF_PHONE_TAKEN_ROLE",
      );
    }
    if (existing && String(existing.id) === String(outlet.owner_user_id)) {
      return fail(serverErr(lang, "srv.merchant.staff_is_owner"), 409, "STAFF_IS_OWNER");
    }
    if (decision === "create" && !v.name) {
      return fail(serverErr(lang, "srv.merchant.staff_name_required"), 400, "INVALID_BODY");
    }

    const result = await withTransaction(async (client) => {
      const queryFn = client.query.bind(client);
      let user = existing;
      let createdAccount = false;
      if (decision === "create") {
        // Akun staf: peran MERCHANT, tanpa email/kata sandi —
        // masuk pertama lewat OTP WhatsApp (merchant-otp), yang
        // sekaligus menandai phone_verified. Kata sandi awal tidak
        // dikarang/dikirim ke siapa pun.
        const { rows } = await client.query(
          `INSERT INTO tinulung_users (role, name, phone, phone_verified)
           VALUES ('MERCHANT', $1, $2, false)
           RETURNING id, role, name, phone, email`,
          [v.name, v.phone],
        );
        user = rows[0];
        createdAccount = true;
      }
      // Keadaan akses aktif SEBELUM grant, di transaksi yang sama,
      // supaya penanda created/role_changed jujur (undangan ulang
      // bukan "staf baru").
      let previousRole = null;
      if (!createdAccount) {
        const { rows: prevRows } = await client.query(
          `SELECT role FROM tinulung_merchant_staff
            WHERE merchant_id = $1 AND user_id = $2 AND status = 'ACTIVE'
            LIMIT 1`,
          [outlet.id, user.id],
        );
        previousRole = prevRows[0]?.role ?? null;
      }
      const grant = await grantMerchantStaffAccess(
        {
          merchantId: outlet.id,
          userId: user.id,
          role: v.role,
          invitedBy: auth.user.id,
        },
        { queryFn },
      );
      return {
        user,
        grant,
        createdAccount,
        created: previousRole === null,
        roleChanged: previousRole !== null && previousRole !== v.role,
      };
    });

    return ok(
      {
        staff: serializeMerchantStaff({
          ...result.grant,
          user_name: result.user.name,
          user_phone: result.user.phone,
          user_email: result.user.email,
        }),
        created: result.created,
        role_changed: result.roleChanged,
        created_account: result.createdAccount,
        message: serverErr(
          lang,
          result.created
            ? "srv.merchant.staff_invited"
            : result.roleChanged
              ? "srv.merchant.staff_role_changed"
              : "srv.merchant.staff_already",
        ),
      },
      result.created ? 201 : 200,
    );
  } catch (err) {
    // Balapan undangan bersamaan nomor yang sama: indeks unik phone.
    if (err.code === "23505") {
      return fail(
        serverErr(lang, "srv.merchant.staff_phone_taken_role"),
        409,
        "STAFF_PHONE_TAKEN_ROLE",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
