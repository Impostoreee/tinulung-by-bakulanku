// Tes performa customer (12 Des 2026): penjaga struktur supaya
// CSS segmen, kamus English lazy, cache klien, dan skeleton tidak
// diam-diam kembali ke pola lama yang berat.
import assert from "node:assert";
import { readFileSync, existsSync, statSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// 1. Layout root tidak lagi mengimpor CSS segmen.
const rootLayout = read("app/layout.jsx");
for (const css of [
  "ui-beranda", "ui-aktivitas", "ui-profil", "ui-wizard",
  "ui-auth", "ui-trip", "ui-fake-order", "ui-tbike", "ui-tfood",
  "ui-tdelivere", "ui-merchant", "ui-dompet", "ui-promo",
]) {
  assert.ok(!rootLayout.includes(`./${css}.css`), `root layout masih impor ${css}`);
}
assert.ok(rootLayout.includes("viewportFit"), "viewport-fit cover hilang");

// 2. CSS segmen ada di layout rutenya.
for (const [layout, css] of [
  ["app/beranda/layout.jsx", "ui-beranda.css"],
  ["app/dashboard/layout.jsx", "ui-aktivitas.css"],
  ["app/dashboard/layout.jsx", "ui-trip.css"],
  ["app/masuk/layout.jsx", "ui-auth.css"],
  ["app/pesan-cepat/layout.jsx", "ui-wizard.css"],
  ["app/driver/dashboard/layout.jsx", "ui-fake-order.css"],
]) {
  assert.ok(read(layout).includes(css), `${layout} tidak impor ${css}`);
}

// 3. Kamus English hanya dynamic import; id statis.
const full = read("app/components/FullLanguageProvider.jsx");
assert.ok(full.includes('import("../lib/i18n/customer-en")'), "en harus dynamic import");
assert.ok(!/from\s+"\.\.\/lib\/i18n\/customer-en"/.test(full), "en tidak boleh statis");
assert.ok(full.includes("customer-id"), "id statis hilang");
// Komponen client tidak mengimpor kamus dua bahasa.
for (const f of ["TBikeApp", "TDelivereApp", "LanguageSheet"]) {
  assert.ok(
    !read(`app/components/${f}.jsx`).includes('from "../lib/i18n"'),
    `${f} masih impor kamus penuh`,
  );
}

// 4. Cache klien: TTL + invalidasi mutasi + dedupe.
const api = read("app/lib/tinulung-api.js");
assert.ok(api.includes("API_CACHE_TTL_MS"), "TTL cache hilang");
assert.ok(api.includes("apiInFlight"), "dedupe GET hilang");
assert.ok(api.includes("apiCacheClear()"), "invalidasi cache hilang");
assert.ok(read("app/lib/dashboard.js").includes("SYNC_TTL_MS"), "TTL sesi hilang");

// 5. Skeleton loading rute utama.
for (const p of [
  "app/beranda/loading.jsx", "app/t-bike/loading.jsx",
  "app/t-food/loading.jsx", "app/t-delivere/loading.jsx",
  "app/pesan-cepat/loading.jsx", "app/dashboard/aktivitas/loading.jsx",
]) {
  assert.ok(existsSync(new URL(`../${p}`, import.meta.url)), `${p} hilang`);
}

// 6. Gambar besar sudah seukuran tampil (bukan MB).
for (const [p, maxKb] of [
  ["public/tinulung-logo-hd.png", 80],
  ["public/tinulung-logo-lockup.png", 120],
  ["public/tinulung-poin.png", 80],
  ["public/tinulung-wordmark.png", 90],
  ["public/dompet-bakulanku-tinulung.png", 30],
]) {
  const kb = statSync(new URL(`../${p}`, import.meta.url)).size / 1024;
  assert.ok(kb < maxKb, `${p} ${Math.round(kb)}KB >= ${maxKb}KB`);
}

console.log("test-customer-perf: SEMUA LULUS");
