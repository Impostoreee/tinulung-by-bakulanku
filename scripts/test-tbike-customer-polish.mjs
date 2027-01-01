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
