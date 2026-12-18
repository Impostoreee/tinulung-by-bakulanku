// Uji kedaluwarsa peringatan login device di Info (Andrea 18 Des
// 2026 19:16 WIB): hanya peringatan login yang terhapus otomatis
// setelah 7 hari; tepat 7x24 jam masih tampil, lewat itu hilang.
// Transaksi/Promo/pengumuman Info tidak memakai helper ini sama
// sekali, jadi tidak ikut kedaluwarsa.
import assert from "node:assert";
import {
  LOGIN_NOTIF_TTL_MS,
  hasUnseenLogin,
  loginNotifications,
} from "../app/lib/notification-login.js";

const NOW = Date.parse("2026-12-18T19:16:00+07:00");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const at = (msAgo) => new Date(NOW - msAgo).toISOString();
const sess = (id, device, msAgo, extra = {}) => ({
  id,
  device,
  created_at: at(msAgo),
  is_current: false,
  revoked: false,
  ...extra,
});

// Batas umur: 6 hari tampil, tepat 7 hari tampil, 7 hari + 1 jam hilang.
let list = loginNotifications(
  [
    sess("a", "Android", 6 * DAY),
    sess("b", "iPhone", 7 * DAY),
    sess("c", "Windows", 7 * DAY + HOUR),
    sess("d", "Mac", 30 * DAY),
  ],
  NOW,
);
assert.deepEqual(list.map((s) => s.id), ["a", "b"]);
assert.equal(LOGIN_NOTIF_TTL_MS, 7 * DAY);

// Sesi sekarang dan sesi berlabel sama (login ulang perangkat yang
// sama) tidak diperingatkan; label sama digabung jadi yang terbaru.
list = loginNotifications(
  [
    sess("cur", "Android", HOUR, { is_current: true }),
    sess("same1", "Android", 2 * HOUR),
    sess("same2", "Android", 3 * HOUR),
    sess("other1", "iPhone", 4 * HOUR),
    sess("other2", "iPhone", 5 * HOUR),
    sess("rev", "Windows", HOUR, { revoked: true }),
  ],
  NOW,
);
assert.deepEqual(list.map((s) => s.id), ["other1"]);

// Urutan terbaru dulu, label/waktu asli dipertahankan.
list = loginNotifications(
  [sess("old", "Mac", 3 * DAY), sess("new", "Windows", DAY)],
  NOW,
);
assert.deepEqual(list.map((s) => s.id), ["new", "old"]);
assert.equal(list[0].device, "Windows");
assert.equal(list[0].created_at, at(DAY));

// Titik belum-dilihat: login lewat 7 hari tidak memicu titik,
// login dalam 7 hari yang belum dilihat memicu, yang sudah
// dilihat tidak.
assert.equal(hasUnseenLogin([sess("x", "iPhone", 8 * DAY)], 0, NOW), false);
assert.equal(hasUnseenLogin([sess("x", "iPhone", 7 * DAY)], 0, NOW), true);
assert.equal(
  hasUnseenLogin([sess("x", "iPhone", DAY)], NOW - 12 * HOUR, NOW),
  false,
);
assert.equal(hasUnseenLogin([], 0, NOW), false);
assert.equal(hasUnseenLogin(null, 0, NOW), false);

// Waktu tidak sah / masa depan tidak tampil.
list = loginNotifications(
  [
    { id: "bad", device: "iPhone", created_at: "bukan-tanggal" },
    sess("future", "Mac", -HOUR),
  ],
  NOW,
);
assert.deepEqual(list, []);

console.log("test-notification-login-ttl: OK");
