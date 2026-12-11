// POST /api/tinulung/fare-quote  { items: [{ service, km }, ...] }
// GET  /api/tinulung/fare-quote?service=motor&km=5
//
// Paket F (temuan 35, 11 Des 2026): hitung tarif HANYA di server.
// Respons hanya TOTAL per layanan+jarak (+ biaya jasa aplikasi yang
// memang tampil ke pelanggan). base/perKm/perKmAfter/komisi/bagi
// hasil TIDAK PERNAH dikirim — snapshot calculateFare() sengaja
// tidak diteruskan. Tarif resmi = calculateFare() yang sama dengan
// yang dipakai route order (DB tinulung_tariff_configurations,
// fallback konstanta server), jadi total tampil = total yang
// ditagih; route order tetap menghitung sendiri dan tidak pernah
// percaya total dari klien/quote ini.
//
// Item tidak dikenal / comingSoon / jarak melewati batas layanan
// dikembalikan per item sebagai { available: false, reason } tanpa
// total, supaya UI bisa menyembunyikan kartu itu tanpa menggagalkan
// seluruh batch. Body cacat (items kosong/terlalu banyak, km bukan
// angka 0..500) -> 400.
//
// Rate limit: 120 permintaan/menit/IP (batch dihitung 1). Penghitung
// memori proses — di serverless banyak instance batas efektifnya
// lebih longgar; cukup untuk memperlambat scraping total di banyak
// jarak, dan endpoint ini memang hanya mengembalikan total yang
// juga tampil di UI pemesanan.
import { ok, fail, readJson } from "../../../lib/tinulung-helpers.js";
import { calculateFare, APP_FEE } from "../../../lib/tinulung-fare.js";
import { findServicePublic } from "../../../lib/services-public.js";
import { clientIp } from "../../../lib/tinulung-auth-rate-limit.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";

export const dynamic = "force-dynamic";

const MAX_ITEMS = 32;
const MAX_KM = 500;
const RATE_LIMIT_PER_MINUTE = 120;
const rateBuckets = new Map(); // ip -> { windowStart, count }

function rateLimited(request) {
  const ip = clientIp(request) || "unknown";
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.windowStart >= 60_000) {
    rateBuckets.set(ip, { windowStart: now, count: 1 });
    if (rateBuckets.size > 10_000) rateBuckets.clear();
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT_PER_MINUTE;
}

async function quoteOne(serviceId, km) {
  const svc = findServicePublic(serviceId);
  if (!svc) {
    return { service: serviceId, distance_km: km, available: false, reason: "unknown_service" };
  }
  if (svc.comingSoon) {
    return { service: serviceId, distance_km: km, available: false, reason: "coming_soon" };
  }
  if (svc.maxDistanceKm != null && km > svc.maxDistanceKm) {
    return {
      service: serviceId,
      distance_km: km,
      available: false,
      reason: "distance_limit",
      max_distance_km: svc.maxDistanceKm,
    };
  }
  const fare = await calculateFare(serviceId, km);
  if (!fare) {
    return { service: serviceId, distance_km: km, available: false, reason: "no_tariff" };
  }
  return {
    service: serviceId,
    distance_km: km,
    available: true,
    total: fare.total,
    app_fee: APP_FEE,
    total_with_app_fee: fare.total + APP_FEE,
    currency: "IDR",
  };
}

function parseItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const service = typeof raw.service === "string" ? raw.service.trim() : "";
  if (raw.km == null || raw.km === "") return null;
  const km = Number(raw.km);
  if (!service || !Number.isFinite(km) || km < 0 || km > MAX_KM) return null;
  return { service, km };
}

async function handle(request, rawItems) {
  const lang = await getServerLang().catch(() => "id");
  if (rateLimited(request)) {
    return fail(serverErr(lang, "srv.farequote.rate_limited"), 429, "RATE_LIMITED");
  }
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > MAX_ITEMS) {
    return fail(serverErr(lang, "srv.farequote.items_invalid"), 400, "FARE_QUOTE_ITEMS_INVALID");
  }
  const items = rawItems.map(parseItem);
  if (items.some((i) => i === null)) {
    return fail(serverErr(lang, "srv.farequote.item_invalid"), 400, "FARE_QUOTE_ITEM_INVALID");
  }
  // Dedupe item identik supaya batch kartu layanan tidak mengulang
  // query tarif yang sama.
  const cache = new Map();
  const quotes = [];
  for (const item of items) {
    const key = `${item.service}|${item.km}`;
    if (!cache.has(key)) cache.set(key, await quoteOne(item.service, item.km));
    quotes.push(cache.get(key));
  }
  const res = ok({ quotes, app_fee: APP_FEE, currency: "IDR" });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function POST(request) {
  const body = await readJson(request);
  return handle(request, body.items);
}

export async function GET(request) {
  const url = new URL(request.url);
  return handle(request, [
    { service: url.searchParams.get("service") || "", km: url.searchParams.get("km") },
  ]);
}
