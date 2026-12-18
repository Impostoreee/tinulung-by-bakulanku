// Uji validasi pengumuman notifikasi Promo/Info (migrasi 053,
// Andrea 18 Des 2026): kategori hanya PROMO/INFO, judul/isi wajib,
// layanan terkait dari daftar, jendela tayang masuk akal, PATCH
// parsial hanya mengubah field yang dikirim.
import assert from "node:assert";
import {
  validateAnnouncementInput,
  serializeAnnouncement,
} from "../app/lib/tinulung-announcements.js";

// Buat promo per layanan yang sah.
let r = validateAnnouncementInput({
  category: "promo",
  title: "Diskon 20% T-Bike",
  body: "Akhir pekan ini saja.",
  service_label: "T-Bike",
  starts_at: "2026-12-19T00:00:00+07:00",
  ends_at: "2026-12-21T00:00:00+07:00",
});
assert.equal(r.error, undefined);
assert.equal(r.value.category, "PROMO");
assert.equal(r.value.is_active, true);
assert.ok(r.value.starts_at.endsWith("Z"));

// Kategori di luar PROMO/INFO ditolak (Transaksi otomatis, bukan
// pengumuman).
r = validateAnnouncementInput({ category: "TRANSAKSI", title: "Halo dunia", body: "Isi cukup" });
assert.ok(r.error);

// Judul/isi terlalu pendek ditolak.
assert.ok(validateAnnouncementInput({ category: "INFO", title: "Hi", body: "Isi cukup panjang" }).error);
assert.ok(validateAnnouncementInput({ category: "INFO", title: "Judul cukup", body: "x" }).error);

// Layanan karangan ditolak.
assert.ok(
  validateAnnouncementInput({
    category: "PROMO",
    title: "Diskon besar",
    body: "Isi cukup panjang",
    service_label: "T-Helikopter",
  }).error,
);

// Jendela tayang terbalik ditolak.
assert.ok(
  validateAnnouncementInput({
    category: "INFO",
    title: "Maintenance",
    body: "Sistem maintenance Minggu dini hari.",
    starts_at: "2026-12-21T00:00:00+07:00",
    ends_at: "2026-12-19T00:00:00+07:00",
  }).error,
);

// PATCH parsial nonaktifkan: hanya is_active yang berubah.
r = validateAnnouncementInput({ is_active: false }, { partial: true });
assert.equal(r.error, undefined);
assert.deepEqual(r.value, { is_active: false });

// Serialize tidak membocorkan kolom lain.
const s = serializeAnnouncement({
  id: "1", category: "INFO", title: "t", body: "b", service_label: null,
  starts_at: null, ends_at: null, is_active: 1,
  created_at: "2026-12-18T00:00:00Z", updated_at: null, secret: "x",
});
assert.equal(s.is_active, true);
assert.equal("secret" in s, false);

console.log("test-announcements: OK");
