import assert from "node:assert";
import { readFileSync, existsSync } from "node:fs";
const dash = readFileSync("app/driver/dashboard/page.jsx", "utf8");
const map = readFileSync("app/components/TomTomMap.jsx", "utf8");
const css = readFileSync("app/features.css", "utf8");

// Akar bug 1/2/6: postLocation memakai `accuracy` yang tidak
// terdeklarasi -> ReferenceError tiap POST lokasi SUKSES (server
// ONLINE, klien diam gagal, banner menempel, tanpa bubble
// konfirmasi). Parameter accuracy wajib ada.
assert.match(dash, /async function postLocation\(lat, lng, isOnline, bearing = null, accuracy = null\)/);

// 1 banner auto-offline: hilang saat power ditekan, heartbeat ok
// membersihkan, tidak tampil bila sudah ONLINE.
assert.match(dash, /if \(next\) setPresenceWarning\(\(prev\) => \(prev === "auto_offline" \? null : prev\)\)/);
assert.match(dash, /else if \(state === "ok"\) \{\s*setPresenceWarning\(null\);/);
assert.match(dash, /presenceWarning && !\(presenceWarning === "auto_offline" && online\)/);

// 2 tidak ada percobaan diam gagal: catch bubble jujur di toggle +
// refreshGps; finally hanya membersihkan bubble locating.
assert.match(dash, /\} catch \{\s*\/\/ Tidak ada percobaan diam gagal/);
assert.equal((dash.match(/b\.text === td\("drv\.dash\.gpsLocating"\)/g) || []).length, 2);

// 6 bubble konfirmasi ONLINE + kamera memusat ke titik.
assert.match(dash, /showBubble\(next \? td\("drv\.dash\.onlineOn"\) : td\("drv\.dash\.onlineOff"\)\);\n(?:.*\n)*?\s*if \(next\) setFocusNonce\(Date\.now\(\)\);/);

// 3 titik biru besar/jelas + centerOnce zoom jalanan. Ukuran
// final Andrea 19:01 WIB: marker DOM "self" halo 60px, inti+stroke 33px
// (layer GeoJSON 30/18/14 diuji di test-driver-video-fix-6).
assert.match(map, /width:60px;height:60px/);
assert.match(map, /width:33px;height:33px/);
assert.match(map, /if \(map\.getZoom\(\) < 15\.5\) map\.setZoom\(15\.5\);/);

// 4 zoom awal peta driver setingkat jalan.
assert.match(dash, /initialZoom=\{15\}/);

// 5 transisi tab/dokumen tanpa bayangan: panel terpasang sejak
// awal, .drv2-page opak penuh layar, loading Dokumen ada.
assert.match(dash, /new Set\(\[tab, "pendapatan", "akun", "pesan"\]\)/);
assert.match(css, /\.drv2-page \{ background: var\(--drv2-surface-soft, #f3f6fa\); min-height: 100dvh; \}/);
assert.equal(existsSync("app/driver/dokumen/loading.jsx"), true);

console.log("test-driver-video-fix-5: SEMUA LULUS");
