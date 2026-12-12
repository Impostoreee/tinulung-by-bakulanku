// Regresi ikon Pesan berubah di Dokumen (Andrea 12 Des 19:31 WIB):
// menu bawah dashboard dan Dokumen dulu salinan terpisah, keempat ikon
// Dokumen beda gambar (Pesan gelembung kosong vs bergaris isi) dan
// badge belum dibaca hanya di dashboard. Sekarang satu komponen
// bersama DriverBottomNav dipakai keduanya.
import assert from "node:assert";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

const nav = read("app/components/DriverBottomNav.jsx");
// Ikon persis versi dashboard/pratinjau untuk keempat item.
assert.match(nav, /M3 11\.5 12 4l9 7\.5/); // Beranda
assert.match(nav, /<rect x="3" y="6" width="18" height="13" rx="2\.5" \/>/); // Pendapatan
assert.match(nav, /M21 12a8 8 0 0 1-8 8H4l2\.2-2\.9A8 8 0 1 1 21 12Z/); // Pesan
assert.match(nav, /M8\.5 11h7M8\.5 14h4/); // garis isi Pesan
assert.match(nav, /M6 3h9l4 4v14H6z/); // Dokumen
// Bentuk salinan lama Dokumen tidak boleh kembali.
assert.doesNotMatch(nav, /8\.38 8\.38/); // Pesan feather kosong
assert.doesNotMatch(nav, /cx="17\.5" cy="14\.5"/); // Pendapatan titik Dokumen
assert.doesNotMatch(nav, /12 3\.5l9 8/); // Beranda Dokumen
// Label + badge bersama.
for (const k of ["tabHome", "tabEarnings", "tabMessages", "tabDocs"]) {
  assert.match(nav, new RegExp(`drv\\.home\\.${k}`));
}
assert.match(nav, /drv-nav-badge/);
assert.match(nav, /unread > 99 \? "99\+"/);

const dash = read("app/driver/dashboard/page.jsx");
assert.match(dash, /<DriverBottomNav td=\{td\} active=\{tab\} onTab=\{setTab\} unread=\{totalUnread\} \/>/);
assert.doesNotMatch(dash, /<nav className="drv-nav">/);

const docs = read("app/driver/dokumen/page.jsx");
assert.match(docs, /<DriverBottomNav td=\{td\} active="dokumen" unread=\{unread\} className="drv2-docs-nav" \/>/);
assert.doesNotMatch(docs, /<nav className="drv-nav drv2-docs-nav">/);
// Badge Dokumen dari endpoint chat yang sama dengan dashboard.
assert.match(docs, /apiFetch\("\/drivers\/me\/chats"/);
assert.match(docs, /unread_count/);

// Tidak ada halaman driver lain dengan salinan menu bawah sendiri.
import { readdirSync } from "node:fs";
const walk = (dir) => readdirSync(new URL("../" + dir, import.meta.url), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(dir + "/" + e.name) : [dir + "/" + e.name]));
for (const f of walk("app/driver").filter((f) => f.endsWith(".jsx"))) {
  const src = read(f);
  assert.doesNotMatch(src, /className="drv-nav/, `${f} masih menyalin menu bawah sendiri`);
}

// CSS badge Dokumen sama dengan dashboard.
const css = read("app/features.css");
assert.match(css, /\.drv-home \.drv-nav-badge, \.drv2-docs-nav \.drv-nav-badge/);
assert.match(css, /\.drv2-docs-nav svg \{ width: 24px; height: 24px; \}/);
assert.match(css, /\.drv-home \.drv-nav svg \{ width: 24px; height: 24px; \}/);

console.log("test-driver-nav-icon ok");
