import assert from "node:assert";
import { readFileSync } from "node:fs";
const dash = readFileSync("app/driver/dashboard/page.jsx", "utf8");
const map = readFileSync("app/components/TomTomMap.jsx", "utf8");
const tomtom = readFileSync("app/lib/tomtom.js", "utf8");
const css = readFileSync("app/features.css", "utf8");
const heartbeat = readFileSync("app/components/DriverOnlineHeartbeat.jsx", "utf8");

// 1 titik lokasi: layer GeoJSON circle radius piksel (halo 22 +
// putih 13 + inti 10), selalu moveLayer paling atas, marker DOM
// eksplisit 44px z-index 5 sebagai lapis kedua.
assert.match(map, /id: "tt-self-halo"[^}]*"circle-radius": 22/);
assert.match(map, /id: "tt-self-white"[^}]*"circle-radius": 13/);
assert.match(map, /id: "tt-self-core"[^}]*"circle-radius": 10/);
assert.equal((map.match(/map\.moveLayer\(id\)/g) || []).length, 2);
assert.match(map, /el\.style\.width = "44px"/);
assert.match(map, /el\.style\.zIndex = "5"/);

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
