import assert from "node:assert";
import { readFileSync } from "node:fs";
const dash = readFileSync("app/driver/dashboard/page.jsx", "utf8");
const map = readFileSync("app/components/TomTomMap.jsx", "utf8");
const tomtom = readFileSync("app/lib/tomtom.js", "utf8");
const css = readFileSync("app/features.css", "utf8");
const heartbeat = readFileSync("app/components/DriverOnlineHeartbeat.jsx", "utf8");

// 1 titik lokasi: layer GeoJSON circle radius piksel layar, tidak
// menyusut saat zoom (halo 30 + putih 18 + inti 14 stroke putih 5,
// Andrea 12 Des 19:01 WIB besarkan lagi dari 22/13/10), selalu
// moveLayer paling atas, ukuran baru dipaksa ke layer lama via
// setPaintProperty, marker DOM "self" 60/36/33px diameter z-index
// 5 sebagai lapis kedua seukuran sama.
assert.match(map, /id: "tt-self-halo"[^}]*"circle-radius": 30/);
assert.match(map, /id: "tt-self-white"[^}]*"circle-radius": 18/);
assert.match(map, /id: "tt-self-core"[^}]*"circle-radius": 14[^}]*"circle-stroke-width": 5/);
assert.match(map, /setPaintProperty\("tt-self-halo", "circle-radius", 30\)/);
assert.match(map, /setPaintProperty\("tt-self-white", "circle-radius", 18\)/);
assert.match(map, /setPaintProperty\("tt-self-core", "circle-radius", 14\)/);
assert.equal((map.match(/map\.moveLayer\(id\)/g) || []).length, 2);
assert.match(map, /kind === "self"\) \{\s*el\.style\.width = "60px";\s*el\.style\.height = "60px";\s*el\.style\.zIndex = "5";/);
assert.match(map, /width:60px;height:60px/);
assert.match(map, /width:36px;height:36px/);
assert.match(map, /width:33px;height:33px[^"]*border:5px solid \$\{pal\.ring\}/);
// Rebuild monokrom customer (18 Des 2026): palet driver tetap biru/ring putih.
assert.match(map, /pickup: "#274BA7", dest: "#1B9BFF", dot: "#1B9BFF", self: "#1B9BFF"/);
assert.match(map, /previewPinElement\("self", selfLocation\.label/);

// 2 bubble mencari tidak muncul lagi sesudah ONLINE: target dengan
// posisi diketahui senyap (known), heartbeat tidak pernah bubble.
assert.match(dash, /const known = Boolean\(gps && Number\.isFinite\(gps\.lat\)/);
assert.match(dash, /if \(!known\) showBubble\(td\("drv\.dash\.gpsLocating"\)/);
assert.doesNotMatch(heartbeat, /showBubble|gpsLocating/);

// 3 transisi Pesan<->Dokumen: pembungkus rute opak berlapis,
// content-visibility baris driver dimatikan.
assert.match(css, /html\.drv-scroll main\.content \{ background: var\(--drv2-surface-soft, #f3f6fa\); position: relative; z-index: 1; isolation: isolate; min-height: 100dvh; \}/);
assert.match(css, /\.drv-home \.drv2-earn-order, \.drv-home \.drv2-chat-row \{ content-visibility: visible;/);

// 4 label peta tidak dobel saat zoom: ubin raster tanpa fade
// silang ubin lama/baru di kedua layer.
assert.equal((tomtom.match(/"raster-fade-duration": 0/g) || []).length, 2);

console.log("test-driver-video-fix-6: SEMUA LULUS");
