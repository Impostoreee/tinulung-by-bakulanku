import assert from "node:assert";
import { readFileSync } from "node:fs";
import { buildDriverSnapshot, usableDriverSnapshot } from "../app/lib/tinulung-driver-snapshot.js";
const dash = readFileSync("app/driver/dashboard/page.jsx", "utf8");
const map = readFileSync("app/components/TomTomMap.jsx", "utf8");
const css = readFileSync("app/features.css", "utf8");
const docs = readFileSync("app/driver/dokumen/page.jsx", "utf8");
// 1+5 peta satu jari, tetap terpasang, kamera tidak ditarik GPS
assert.match(dash, /oneFingerPan centerOnce/);
assert.match(dash, /drv-stage/);
assert.match(dash, /is-hidden/);
assert.match(map, /minZoom: oneFingerPan \? 8 : 10/);
assert.match(map, /renderWorldCopies: false/);
// 2 panel absolut opak, pesan loading/empty tidak bersamaan
assert.match(css, /\.drv-stage > \.drv-earn \{ position: absolute/);
assert.match(dash, /chatsLoading && !chatsLoaded/);
assert.match(dash, /chatsLoaded && !chatsLoading/);
// 3 dokumen snapshot + thumbnail pertama eager prioritas tinggi
// (performa 12 Des 2026: sisanya lazy + versi ?thumb=144 kecil)
assert.match(docs, /tinulung-driver-docs-v1/);
assert.match(docs, /priority=\{docIndex === 0\}/);
assert.match(docs, /fetchPriority=\{priority \? "high" : "auto"\}/);
assert.match(docs, /thumbUrl\(savedDoc\.download_url, 144\)/);
// 4 snapshot earnings/trips/chats pulih
const snap = buildDriverSnapshot({ driverId: "d1", online: true, earnings: { earned_today: 5 }, trips: [{ id: 1 }], chats: [] }, 1000);
const usable = usableDriverSnapshot(snap, "d1", 2000);
assert.equal(usable.earnings.earned_today, 5);
assert.equal(usable.trips.length, 1);
assert.deepEqual(usable.chats, []);
// 6 bubble tanpa transform, teks tanpa remount (putaran 4)
assert.match(css, /\.drv2-bubble \{ left: 0; right: 0;/);
assert.match(dash, /<span>\{bubble\.text\}<\/span>/);
console.log("test-driver-video-fix-2: SEMUA LULUS");
