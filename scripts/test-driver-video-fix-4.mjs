import assert from "node:assert";
import { readFileSync } from "node:fs";
import { readPosition, isFreshFix } from "../app/lib/tinulung-geolocation.js";
const dash = readFileSync("app/driver/dashboard/page.jsx", "utf8");
const css = readFileSync("app/features.css", "utf8");
const masuk = readFileSync("app/driver/masuk/page.jsx", "utf8");
const daftar = readFileSync("app/driver/daftar/page.jsx", "utf8");
// 1 login sekali langsung dashboard: tanpa prefetch tamu, muat penuh
assert.doesNotMatch(masuk, /router\.prefetch/);
assert.equal((masuk.match(/window\.location\.replace\("\/dashboard"\)/g) || []).length, 2);
assert.doesNotMatch(daftar, /router\.push\(next\)/);
// 2 hero subjudul putih eksplisit
assert.match(css, /\.drv2-auth-hero p \{ color: #fff; opacity: 1; \}/);
// 3 GPS cache segar kasar diterima tanpa menunggu akurasi tinggi
const coarseFresh = { coords: { latitude: -7.85, longitude: 111.43, accuracy: 800 }, timestamp: Date.now() - 5000 };
assert.equal(isFreshFix(coarseFresh), true);
let calls = 0;
const geo = { getCurrentPosition(ok) { calls += 1; ok(coarseFresh); } };
const r = await readPosition(geo);
assert.equal(r.pos, coarseFresh);
assert.equal(calls, 1); // tidak ada percobaan akurasi tinggi
assert.match(dash, /useCached/);
assert.match(dash, /5 \* 60 \* 1000/);
// 4 bubble hasil dua fase, tanpa span key remount
assert.match(dash, /requestAnimationFrame\(apply\)/);
assert.doesNotMatch(dash, /<span key=\{bubble\.text\}>/);
// 5 panel keep-mounted + peta display none
assert.match(dash, /visitedTabs\.has\("pendapatan"\)/);
assert.match(dash, /visitedTabs\.has\("akun"\)/);
assert.match(dash, /visitedTabs\.has\("pesan"\)/);
assert.match(css, /\.drv-stage > \.drv-map\.is-hidden \{ display: none; \}/);
// 6 seg sekat tegas + label tidak aktif redup
assert.match(css, /\.drv-seg-divider \{ width: 2px; background: #c3d2e8;/);
assert.match(css, /\.drv2-auth \.drv-seg-opt \{ color: #5b6b80;/);
console.log("test-driver-video-fix-4: SEMUA LULUS");
