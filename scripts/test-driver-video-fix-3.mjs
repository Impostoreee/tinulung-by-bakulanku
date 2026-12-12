import assert from "node:assert";
import { readFileSync } from "node:fs";
const dash = readFileSync("app/driver/dashboard/page.jsx", "utf8");
const map = readFileSync("app/components/TomTomMap.jsx", "utf8");
const css = readFileSync("app/features.css", "utf8");
const masuk = readFileSync("app/driver/masuk/page.jsx", "utf8");
const docsRoute = readFileSync("app/api/tinulung/drivers/[id]/documents/route.js", "utf8");
// 1 bubble locating: homeOnly, kedaluwarsa maks, dibersihkan saat sukses
assert.match(dash, /homeOnly: true/);
assert.match(dash, /sticky \? 35000 : 3000/);
assert.match(dash, /else \{ clearBubble\(\); setFocusNonce\(Date\.now\(\)\); \}/);
assert.match(dash, /!bubble\.homeOnly \|\| tab === "beranda"/);
assert.match(dash, /if \(b\?\.sticky && \(b\.text === td\("drv\.dash\.gpsLocating"\)/); // putaran 5: finally hanya bubble locating
// 2 kanvas peta memenuhi wadah + resize visual viewport/zoomend
assert.match(css, /canvas\.maplibregl-canvas \{ width: 100% !important; height: 100% !important;/);
assert.match(map, /visualViewport\?\.addEventListener\("resize", resizeIfMismatch\)/);
assert.match(map, /map\.on\("zoomend", resizeIfMismatch\)/);
// 3 momentum lama mati dengan spesifisitas benar, panel tanpa transform
assert.match(css, /html\.drv-locked \.drv-earn, html\.drv-locked \.drv-sheet, html\.drv-locked \.chat-list,\nhtml\.drv-scroll main\.content, html\.drv-locked \.drv-landing \{\n  -webkit-overflow-scrolling: auto;/);
assert.match(css, /\.drv-stage > \.drv-earn \{ transform: none;/);
// 4 login: label ber-key, tanpa jeda 600ms; prefetch dashboard
// DILARANG sejak putaran 4 (cache pengalihan tamu -> kembali form)
assert.match(masuk, /<span key=\{busy \? "busy" : "idle"\}>/);
assert.doesNotMatch(masuk, /setTimeout\(\(\) => router\.push\("\/dashboard"\), 600\)/);
assert.doesNotMatch(masuk, /router\.prefetch\("\/dashboard"\)/);
// 5 dokumen: snapshot ditulis dashboard, satu query sesi, query paralel
assert.match(dash, /tinulung-driver-docs-v1/);
assert.match(docsRoute, /getSessionUser\(request\)/);
assert.doesNotMatch(docsRoute, /SELECT \* FROM tinulung_driver_documents/);
assert.match(docsRoute, /Promise\.all\(\[/);
console.log("test-driver-video-fix-3: SEMUA LULUS");
