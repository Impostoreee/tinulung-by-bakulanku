// Uji statis batch poles T-Bike/T-Car customer (1 Jan 2027).
import { readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const app = read("app/components/TBikeApp.jsx");
const css = read("app/ui-tbike.css");
const keys = (f) => new Set([...read(f).matchAll(/"(tbk\.[^"]+)"\s*:/g)].map((m) => m[1]));
const id = keys("app/lib/i18n/tbike-id.js");
const en = keys("app/lib/i18n/tbike-en.js");
const fail = (m) => { console.error("FAIL", m); process.exit(1); };
if ([...id].some((k) => !en.has(k)) || [...en].some((k) => !id.has(k))) fail("i18n id/en tidak sepasang");
for (const k of [...app.matchAll(/"(tbk\.[A-Za-z0-9_.]+)"/g)].map((m) => m[1]))
  if (!id.has(k)) fail(`kunci i18n hilang: ${k}`);
if (/AccuracyChip|tbk-accuracy-chip/.test(app + css)) fail("chip akurasi tidak boleh kembali");
if (/[\u{1F300}-\u{1FAFF}]/u.test(app)) fail("ikon emoji di TBikeApp");
for (const needle of ["swapPoints", "tbk-auth-skeleton", "tbk-spinner", 'e.key !== "Escape"', "voucherCheckFailed", "tbk-offline-banner", "tbk-draft", "popstate", "tbkScreen", "retryDispatchLock", 'e.key !== "Tab"'])
  if (!app.includes(needle)) fail(`fitur poles hilang: ${needle}`);
if (!css.includes("prefers-reduced-motion")) fail("reduced-motion hilang");
for (const needle of ["tbk-offline-banner", "tbk-screen-in"])
  if (!css.includes(needle)) fail(`gaya batch 2 hilang: ${needle}`);
console.log("test-tbike-customer-polish OK");

// Batch 3: logika interpolasi marker + rute progresif (murni).
const { interpolatePoint, shouldAnimateMove, routeSlice, easeInOut } =
  await import("../app/lib/map-motion.js");
const a = { lat: -7.63, lon: 111.52 };
const b = { lat: -7.629, lon: 111.521 };
if (interpolatePoint(a, b, 0).lat !== a.lat) fail("interpolasi awal");
if (Math.abs(interpolatePoint(a, b, 1).lat - b.lat) > 1e-12) fail("interpolasi akhir");
if (easeInOut(0) !== 0 || easeInOut(1) !== 1) fail("ease ujung");
if (!shouldAnimateMove(a, b)) fail("perpindahan wajar harus dianimasikan");
if (shouldAnimateMove(a, { lat: a.lat + 0.1, lon: a.lon })) fail("lompatan jauh harus snap");
if (shouldAnimateMove(a, a)) fail("diam harus snap");
const route = [[-7.63, 111.52], [-7.62, 111.52], [-7.62, 111.53]];
if (routeSlice(route, 1).length !== 3) fail("rute penuh");
const half = routeSlice(route, 0.5);
if (half.length < 2 || half.length > 3) fail("rute separuh");
const map = read("app/components/TomTomMap.jsx");
for (const needle of ["smoothDrivers", "animateRoute", "shouldAnimateMove", "routeSlice", "prefersReducedMotion"])
  if (!map.includes(needle)) fail(`opt-in peta hilang: ${needle}`);
if (!app.includes("tbk-nav-back")) fail("arah transisi mundur hilang");
if (!css.includes("tbk-screen-in-back")) fail("keyframe mundur hilang");
const searching = read("app/components/SearchingDriverScreen.jsx");
for (const needle of ["confirmRef", "aria-live", 'e.key === "Escape"'])
  if (!searching.includes(needle)) fail(`aksesibilitas mencari driver hilang: ${needle}`);
const chat = read("app/components/OrderChat.jsx");
if (!chat.includes('role="log"')) fail("aria-live chat hilang");
console.log("test-tbike-customer-polish batch3 OK");
