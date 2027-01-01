// Logika murni animasi peta customer (batch poles 3): interpolasi
// marker driver + garis rute progresif. Dipisah dari komponen
// supaya bisa diuji tanpa MapLibre.
export function prefersReducedMotion() {
  return typeof window !== "undefined"
    && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

export function easeInOut(p) {
  const x = Math.min(1, Math.max(0, p));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export function interpolatePoint(from, to, p) {
  const e = easeInOut(p);
  return {
    lat: from.lat + (to.lat - from.lat) * e,
    lon: from.lon + (to.lon - from.lon) * e,
  };
}

// Jarak kasar meter (cukup untuk ambang animasi).
export function approxMeters(a, b) {
  const dLat = (b.lat - a.lat) * 111320;
  const dLon = (b.lon - a.lon) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

// Animasikan hanya perpindahan wajar antar update lokasi. Lompatan
// jauh (koreksi GPS / driver berganti) langsung snap, tidak melintasi
// kota. Gerakan sangat kecil juga snap supaya marker tidak bergetar.
export function shouldAnimateMove(from, to, { maxMeters = 2000, minMeters = 3 } = {}) {
  if (!from || !to) return false;
  const d = approxMeters(from, to);
  return d >= minMeters && d <= maxMeters;
}

// Potongan garis rute [lat,lon][] sampai fraksi panjang total
// (bukan fraksi jumlah titik, supaya kecepatan gambar merata).
export function routeSlice(coords, progress) {
  if (!Array.isArray(coords) || coords.length < 2) return coords || [];
  const p = Math.min(1, Math.max(0, progress));
  if (p >= 1) return coords;
  if (p <= 0) return [coords[0], coords[0]];
  const pts = coords.map(([lat, lon]) => ({ lat, lon }));
  const segLens = [];
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const len = approxMeters(pts[i - 1], pts[i]);
    segLens.push(len);
    total += len;
  }
  if (total <= 0) return coords;
  let remain = total * p;
  const out = [coords[0]];
  for (let i = 1; i < pts.length; i += 1) {
    const len = segLens[i - 1];
    if (remain >= len) {
      out.push(coords[i]);
      remain -= len;
    } else {
      const f = len > 0 ? remain / len : 0;
      out.push([
        pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * f,
        pts[i - 1].lon + (pts[i].lon - pts[i - 1].lon) * f,
      ]);
      break;
    }
  }
  return out.length >= 2 ? out : [coords[0], coords[0]];
}
