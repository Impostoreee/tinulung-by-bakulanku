// POST /api/tinulung/promos/validate — cek voucher untuk satu
//      layanan + jarak (dipakai sheet voucher di wizard Pesan Cepat
//      supaya kartu "Tersedia" / "Gak tersedia" tampil dengan benar).
//      Body: { service_key, distance_km }.
//      Tarif dihitung ulang server dari DB (calculateFare) — angka
//      dari klien tidak pernah dipercaya. Respons:
//        { service_key, original_total, promos: [
//            { promo_id, title, banner_title, service_label, validity,
//              eligible, discount_amount, total_after_discount,
//              reason } ] }
//      eligible=false + reason = voucher tampil di seksi "Gak
//      tersedia sekarang" beserta alasannya. Bila tabel redemptions
//      (migrasi 016) belum ada -> 503 PROMO_NOT_AVAILABLE
//      ("Voucher belum tersedia."); wizard lalu memakai pencocokan
//      layanan di klien saja dan server memutuskan final saat order
//      dibuat.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { resolveServiceKey, calculateFare } from "../../../../lib/tinulung-fare.js";
import { PROMOS } from "../../../../lib/promos.js";
import { validatePromoForUser } from "../../../../lib/tinulung-promos.js";

export async function POST(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { customer } = auth;
  const body = await readJson(request);

  const serviceKey = resolveServiceKey(body.service_key, body.variant);
  if (!serviceKey) {
    return fail(
      "service_key tidak dikenal atau belum punya tarif (T-Food masih Segera).",
      400,
      "INVALID_SERVICE",
    );
  }
  const distanceKm = Number(body.distance_km);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return fail("distance_km wajib angka > 0.", 400, "INVALID_DISTANCE");
  }
  const fare = await calculateFare(serviceKey, distanceKm);
  if (!fare) return fail("Layanan ini belum punya tarif.", 400, "NO_TARIFF");

  try {
    const results = [];
    for (const promo of PROMOS) {
      const v = await validatePromoForUser(query, {
        userId: customer.id,
        promoId: promo.id,
        serviceKey,
        totalFare: fare.total,
      });
      if (!v.ok && v.code === "PROMO_NOT_AVAILABLE") {
        return fail("Voucher belum tersedia.", 503, "PROMO_NOT_AVAILABLE");
      }
      results.push({
        promo_id: promo.id,
        title: promo.title,
        banner_title: promo.bannerTitle,
        badge: promo.badge,
        service_label: promo.serviceLabel,
        validity: promo.validity,
        eligible: v.ok,
        discount_amount: v.ok ? v.discount : 0,
        total_after_discount: v.ok ? v.totalAfter : fare.total,
        reason: v.ok ? null : v.error,
      });
    }
    return ok({
      service_key: serviceKey,
      original_total: fare.total,
      promos: results,
    });
  } catch (err) {
    return dbErrorResponse(err);
  }
}
