// Tes performa portal driver (12 Des 2026): paritas kamus kecil
// driver-shared dengan dashboard.js, helper thumbnail/kompresi,
// dan penjaga struktur (polling tawaran hanya saat active, CSS
// segmen tidak kembali ke root, qrcode dinamis, satu layer ubin).
import assert from "node:assert";
import { readFileSync, existsSync } from "node:fs";
import { dashboardDict } from "../app/lib/i18n/dashboard.js";
import { driverSharedDict } from "../app/lib/i18n/driver-shared.js";
import { thumbUrl } from "../app/lib/tinulung-thumb-url.js";
import { shouldShrinkImage } from "../app/lib/tinulung-image-shrink.js";
import { chatDeleteLabel, chatDeleteRemaining } from "../app/lib/tinulung-chat-retention.js";

// 1. Paritas i18n: setiap kunci driver-shared persis dashboard.js,
//    dan semua kunci dash.map/orderchat/sos/goods tercakup.
const prefixes = ["dash.map.", "dash.orderchat.", "dash.sos.", "dash.goods."];
for (const lang of ["id", "en"]) {
  for (const [key, value] of Object.entries(driverSharedDict[lang])) {
    assert.equal(value, dashboardDict[lang][key] ?? dashboardDict.id[key], `${lang} ${key}`);
  }
  for (const key of Object.keys(dashboardDict.id)) {
    if (prefixes.some((p) => key.startsWith(p))) {
      assert.ok(key in driverSharedDict[lang], `${lang} kurang ${key}`);
    }
  }
}
assert.deepEqual(
  Object.keys(driverSharedDict.id).sort(),
  Object.keys(driverSharedDict.en).sort(),
);

// 2. thumbUrl hanya menyentuh route /file.
assert.equal(thumbUrl("/api/x/documents/1/file", 144), "/api/x/documents/1/file?thumb=144");
assert.equal(thumbUrl("https://cdn.example/foto.jpg", 144), "https://cdn.example/foto.jpg");
assert.equal(thumbUrl(null, 144), null);

// 3. Keputusan kompresi unggahan.
assert.equal(shouldShrinkImage({ type: "image/jpeg", size: 4_000_000 }), true);
assert.equal(shouldShrinkImage({ type: "image/jpeg", size: 100_000 }), false);
assert.equal(shouldShrinkImage({ type: "application/pdf", size: 4_000_000 }), false);
assert.equal(shouldShrinkImage(null), false);

// 4. Label retensi chat tetap sama sesudah pindah modul.
const now = Date.parse("2026-12-12T00:00:00Z");
assert.deepEqual(chatDeleteRemaining("2026-12-12T02:30:00Z", now), { h: 2, m: 30 });
assert.equal(chatDeleteRemaining("2026-12-11T00:00:00Z", now), null);
assert.equal(
  chatDeleteLabel("2026-12-12T00:45:00Z", (k, v) => `${k}:${v.m}`, now),
  "drv.chat.deleteInMin:45",
);

// 5. Penjaga struktur anti-regresi lag.
const read = (p) => readFileSync(p, "utf8");
const rootLayout = read("app/layout.jsx");
for (const css of ["ui-merchant", "ui-tfood", "ui-tdelivere", "ui-tbike", "ui-dompet", "ui-promo"]) {
  assert.ok(!rootLayout.includes(`import "./${css}.css"`), `${css} kembali ke root`);
}
assert.ok(!rootLayout.includes("fonts.googleapis.com"), "Google Fonts kembali");
const offer = read("app/components/DriverOfferCard.jsx");
assert.match(offer, /active = true/);
assert.match(offer, /if \(!active\) return undefined;/);
assert.match(offer, /if \(!active \|\| !hasOffers\) return undefined;/);
const dash = read("app/driver/dashboard/page.jsx");
assert.match(dash, /active=\{online && !hasTrip\}/);
assert.ok(!dash.includes('import QRCode from "qrcode"'), "qrcode statis kembali");
assert.match(dash, /import\("qrcode"\)/);
assert.match(dash, /dynamic\(\(\) => import\("\.\/WalletSection"\)/);
const heartbeat = read("app/components/DriverOnlineHeartbeat.jsx");
assert.match(heartbeat, /tickCount % 6 !== 1/);
const tomtom = read("app/lib/tomtom.js");
assert.match(tomtom, /tt-night.*visibility: "none"/s);
const shell = read("app/components/AppShell.jsx");
assert.match(shell, /dynamic\(\(\) => import\("\.\/FullLanguageProvider"\)\)/);
assert.match(shell, /isPortal/);
const landing = read("app/driver/page.jsx");
assert.match(landing, /width=\{123\} height=\{40\}/);
assert.ok(existsSync("public/fonts/plus-jakarta-sans-latin.woff2"));
assert.ok(existsSync("public/tinulung-icon-192.png"));
const sw = read("public/sw.js");
assert.ok(!sw.includes("tinulung-logo-hd.png"), "ikon push raksasa kembali");

console.log("test-driver-perf: SEMUA LULUS");
