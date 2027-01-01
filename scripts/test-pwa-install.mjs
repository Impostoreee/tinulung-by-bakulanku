// Uji tombol Pasang aplikasi PWA customer (Diioskyy 1 Jan 2027):
// logika tampil/sembunyi/jeda penolakan + syarat installability
// statis (manifest, ikon, service worker, i18n sepasang).
import assert from "node:assert";
import { readFileSync, existsSync } from "node:fs";
import {
  shouldShowInstall,
  dismissalActive,
  isIosDevice,
  isStandaloneDisplay,
  INSTALL_DISMISS_COOLDOWN_MS,
} from "../app/lib/pwa-install.js";

const now = 1_800_000_000_000;

// Sudah terpasang -> sembunyi selalu, termasuk baris manual Profil.
assert.equal(shouldShowInstall({ standalone: true, hasPrompt: true, now }), false);
assert.equal(shouldShowInstall({ standalone: true, ios: true, manual: true, now }), false);
// Ada prompt Chrome -> tampil.
assert.equal(shouldShowInstall({ hasPrompt: true, now }), true);
// iOS tanpa prompt -> tampil (petunjuk Bagikan).
assert.equal(shouldShowInstall({ ios: true, now }), true);
// Browser lain tanpa prompt, bukan iOS -> sembunyi (tanpa tombol mati).
assert.equal(shouldShowInstall({ now }), false);
// Baru ditolak/ditutup -> kartu Beranda jeda, baris Profil tetap ada.
const dismissedAt = now - 1000;
assert.equal(shouldShowInstall({ hasPrompt: true, dismissedAt, now }), false);
assert.equal(shouldShowInstall({ hasPrompt: true, dismissedAt, now, manual: true }), true);
assert.equal(shouldShowInstall({ ios: true, dismissedAt, now, manual: true }), true);
// Jeda 14 hari lewat -> kartu tampil lagi.
const oldDismissal = now - INSTALL_DISMISS_COOLDOWN_MS - 1;
assert.equal(dismissalActive(oldDismissal, now), false);
assert.equal(shouldShowInstall({ hasPrompt: true, dismissedAt: oldDismissal, now }), true);
assert.equal(dismissalActive(null, now), false);
assert.equal(dismissalActive("bukan-angka", now), false);

// Deteksi iOS termasuk iPadOS menyamar Mac.
assert.equal(isIosDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" }), true);
assert.equal(isIosDevice({ userAgent: "Mozilla/5.0 (Linux; Android 14)" }), false);
assert.equal(isIosDevice({ platform: "MacIntel", maxTouchPoints: 5 }), true);
assert.equal(isIosDevice({ platform: "MacIntel", maxTouchPoints: 0 }), false);
assert.equal(isStandaloneDisplay({ navigatorStandalone: true }), true);
assert.equal(isStandaloneDisplay({}), false);

// Syarat installability statis.
const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
assert.ok(manifest.name && manifest.short_name, "manifest nama");
assert.equal(manifest.display, "standalone");
assert.ok(manifest.start_url, "manifest start_url");
assert.ok(manifest.theme_color && manifest.background_color, "manifest warna");
const sizes = manifest.icons.map((i) => `${i.sizes}:${i.purpose}`);
assert.ok(sizes.includes("192x192:any") && sizes.includes("512x512:any"), "ikon any 192/512");
assert.ok(sizes.includes("512x512:maskable"), "ikon maskable 512");
for (const icon of manifest.icons) {
  assert.ok(existsSync(`public${icon.src}`), `ikon ada: ${icon.src}`);
}
const sw = readFileSync("public/sw.js", "utf8");
assert.match(sw, /addEventListener\("fetch"/, "SW fetch handler");
assert.match(sw, /addEventListener\("push"/, "SW push driver tetap ada");
const shell = readFileSync("app/components/AppShell.jsx", "utf8");
assert.match(shell, /initPwaInstallCapture/, "capture global di shell customer");
const beranda = readFileSync("app/components/BerandaHome.jsx", "utf8");
assert.match(beranda, /InstallApp variant="card"/, "kartu di Beranda");
const profil = readFileSync("app/dashboard/profil/page.jsx", "utf8");
assert.match(profil, /InstallApp variant="row"/, "baris manual di Profil");
const layout = readFileSync("app/layout.jsx", "utf8");
assert.doesNotMatch(layout, /export (async )?function generateViewport/, "viewport tetap statis");
assert.match(layout, /export const viewport = \{[^}]*\};/s, "viewport statis ada");
assert.doesNotMatch(layout.match(/export const viewport = \{[^}]*\};/s)[0], /themeColor/, "tanpa themeColor di viewport");

// i18n id/en sepasang untuk kunci install.
const id = readFileSync("app/lib/i18n/home-id.js", "utf8");
const en = readFileSync("app/lib/i18n/home-en.js", "utf8");
for (const key of ["installTitle", "installSub", "installCta", "installBusy", "installAria", "installDismiss", "installIosHelp"]) {
  assert.ok(id.includes(`"home.${key}"`), `id home.${key}`);
  assert.ok(en.includes(`"home.${key}"`), `en home.${key}`);
}

console.log("test-pwa-install: semua lulus");
