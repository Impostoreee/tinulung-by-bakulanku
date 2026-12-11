// POST / GET / DELETE /api/tinulung/orders/[id]/share — "Bagikan
// perjalanan" (ITEM 7, 11 Des 2026).
//
// Pelanggan pemilik order membagikan posisi driver + status trip aktif
// lewat tautan publik /lacak/<token> (tanpa login bagi penerima).
// Token mengikuti pola migrasi 007 (password reset): acak 32 byte,
// yang disimpan HANYA HASH SHA-256-nya — token mentah diberikan sekali
// saat dibuat dan tidak pernah tersimpan di DB / log.
//
// POST (pelanggan pemilik order, trip aktif ASSIGNED/ARRIVED/IN_TRIP):
//   - body { action: "revoke" } -> cabut tautan aktif (revoked_at).
//   - tanpa action -> buat tautan baru: cabut dulu tautan aktif lama
//     (satu tautan aktif per order), simpan hash, kedaluwarsa 24 jam.
//     Respons: { shared: true, url: "/lacak/<token>", expires_at }.
//     Token mentah HANYA ada di respons ini — halaman Aktivitas
//     menampilkannya sekali untuk disalin; GET tidak bisa mengembalikan
//     tautan yang sama (hash tidak bisa dibalik).
// GET (pelanggan pemilik order): status berbagi order sendiri —
//   { shared: bool, created_at, expires_at } tanpa tautan/token.
// DELETE (pelanggan pemilik order): cabut tautan aktif (revoked_at).
//   Idempotent: tanpa tautan aktif pun tetap { shared: false }.
//
// BUKAN di sini: nomor HP siapa pun tidak pernah dikembalikan route
// ini; halaman publik /lacak memakai endpoint /api/tinulung/track/*
// yang memverifikasi token — bukan endpoint ini.
import crypto from "crypto";
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

const ACTIVE_TRIP = ["ASSIGNED", "ARRIVED", "IN_TRIP"];
// Tautan berbagi berlaku 24 jam — cukup untuk satu perjalanan, tidak
// hidup selamanya bila pemilik lupa mencabut.
const SHARE_TTL_MS = 24 * 60 * 60 * 1000;

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

function isTripActive(status) {
  return ACTIVE_TRIP.includes(String(status || "").toUpperCase());
}

async function loadOrder(orderId) {
  const { rows } = await query(
    `SELECT id, customer_id, driver_id, status
       FROM tinulung_orders WHERE id = $1`,
    [orderId],
  );
  return rows[0] ?? null;
}

async function loadActiveShare(orderId) {
  const { rows } = await query(
    `SELECT id, created_at, expires_at
       FROM tinulung_trip_shares
      WHERE order_id = $1 AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > now())
      ORDER BY created_at DESC LIMIT 1`,
    [orderId],
  );
  return rows[0] ?? null;
}

async function revokeActiveShares(orderId) {
  await query(
    `UPDATE tinulung_trip_shares
        SET revoked_at = now()
      WHERE order_id = $1 AND revoked_at IS NULL`,
    [orderId],
  );
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const order = await loadOrder(id);
    if (!order) {
      return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    }
    if (order.customer_id !== auth.customer.id) {
      return fail(serverErr(lang, "srv.order.forbidden_edit"), 403, "FORBIDDEN");
    }
    const share = await loadActiveShare(id);
    return ok({
      shared: Boolean(share),
      created_at: share?.created_at ?? null,
      expires_at: share?.expires_at ?? null,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  try {
    const order = await loadOrder(id);
    if (!order) {
      return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    }
    if (order.customer_id !== auth.customer.id) {
      return fail(serverErr(lang, "srv.order.forbidden_edit"), 403, "FORBIDDEN");
    }
    // Cabut lewat POST { action: "revoke" } — sama dengan DELETE.
    if (body?.action === "revoke") {
      await revokeActiveShares(id);
      return ok({ shared: false, revoked: true });
    }
    if (!isTripActive(order.status) || !order.driver_id) {
      return fail(
        serverErr(lang, "srv.order.changed_retry"),
        409,
        "TRIP_NOT_ACTIVE",
      );
    }
    // Satu tautan aktif per order: cabut yang lama sebelum buat baru.
    await revokeActiveShares(id);
    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SHARE_TTL_MS).toISOString();
    await query(
      `INSERT INTO tinulung_trip_shares (order_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [id, sha256Hex(token), expiresAt],
    );
    return ok({
      shared: true,
      url: `/lacak/${token}`,
      expires_at: expiresAt,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function DELETE(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const order = await loadOrder(id);
    if (!order) {
      return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    }
    if (order.customer_id !== auth.customer.id) {
      return fail(serverErr(lang, "srv.order.forbidden_edit"), 403, "FORBIDDEN");
    }
    await revokeActiveShares(id);
    return ok({ shared: false, revoked: true });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
