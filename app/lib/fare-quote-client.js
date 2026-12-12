// Helper klien quote tarif — Paket F (temuan 35, 11 Des 2026).
// Pengganti hitung tarif lokal di komponen klien (temuan audit 8):
// rumus base/perKm tidak lagi ada di bundle browser; total dihitung
// server lewat POST /api/tinulung/fare-quote (hanya total yang
// kembali). Katalog layanan publik: app/lib/services-public.js.
//
// Pemakaian di wizard/kalkulator:
//   const { quotes, loading } = useFareQuotes(
//     SERVICES_PUBLIC.map((s) => ({ service: s.id, km })));
//   const q = quotes.get(quoteKey(svc.id, km));
//   // q.total = tarif perjalanan; q.totalWithAppFee = + biaya jasa
//   // q.available === false -> q.reason: "distance_limit" |
//   //   "coming_soon" | "unknown_service" | "no_tariff"
// Selama loading pertama, tampilkan placeholder (bukan angka lama
// dari jarak lain). Voucher/poin tetap dihitung klien dari q.total
// seperti sebelumnya; server order menghitung ulang semuanya.
import { useEffect, useRef, useState } from "react";

export function quoteKey(service, km) {
  return `${service}|${km}`;
}

const CACHE_TTL_MS = 60_000;
const cache = new Map(); // key -> { at, quote }

function normalize(q) {
  return {
    service: q.service,
    km: q.distance_km,
    available: q.available === true,
    reason: q.reason ?? null,
    maxDistanceKm: q.max_distance_km ?? null,
    total: q.total ?? null,
    appFee: q.app_fee ?? null,
    totalWithAppFee: q.total_with_app_fee ?? null,
  };
}

// items: [{ service, km }] -> Map quoteKey -> quote ternormalisasi.
// Item yang masih segar di cache tidak diminta ulang ke server.
export async function fetchFareQuotes(items, { signal } = {}) {
  const result = new Map();
  const missing = [];
  const now = Date.now();
  for (const item of items) {
    const key = quoteKey(item.service, item.km);
    const hit = cache.get(key);
    if (hit && now - hit.at < CACHE_TTL_MS) result.set(key, hit.quote);
    else if (!missing.some((m) => quoteKey(m.service, m.km) === key)) missing.push(item);
  }
  if (missing.length === 0) return result;
  const res = await fetch("/api/tinulung/fare-quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: missing }),
    signal,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) {
    throw new Error(body?.error || `fare-quote ${res.status}`);
  }
  for (const q of body.data.quotes) {
    const quote = normalize(q);
    const key = quoteKey(quote.service, quote.km);
    cache.set(key, { at: Date.now(), quote });
    result.set(key, quote);
  }
  return result;
}

// Hook React: debounce 250 ms (slider/jarak berubah cepat tidak
// membanjiri API), batalkan permintaan lama saat items berubah.
// quotes mempertahankan nilai terakhir selama loading berikutnya
// supaya UI tidak berkedip; pemanggil yang menampilkan total untuk
// jarak tertentu wajib membaca lewat quoteKey(service, km) sehingga
// angka jarak lama tidak pernah tampil sebagai angka jarak baru.
export function useFareQuotes(items, { debounceMs = 250 } = {}) {
  const [state, setState] = useState({ quotes: new Map(), loading: true, error: null });
  const itemsKey = JSON.stringify(items);
  const seqRef = useRef(0);
  useEffect(() => {
    const parsed = JSON.parse(itemsKey);
    if (!parsed.length) {
      setState({ quotes: new Map(), loading: false, error: null });
      return undefined;
    }
    const seq = ++seqRef.current;
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    const timer = setTimeout(() => {
      fetchFareQuotes(parsed, { signal: controller.signal })
        .then((quotes) => {
          if (seqRef.current === seq) setState({ quotes, loading: false, error: null });
        })
        .catch((err) => {
          if (err?.name === "AbortError" || seqRef.current !== seq) return;
          setState((s) => ({ ...s, loading: false, error: err }));
        });
    }, debounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [itemsKey, debounceMs]);
  return state;
}
