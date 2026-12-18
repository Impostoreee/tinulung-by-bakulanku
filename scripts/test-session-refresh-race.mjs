// Uji race refresh sesi (18 Des 2026): klik lonceng notifikasi
// sesudah access kedaluwarsa melempar pelanggan sah ke /masuk.
// Penyebab: tiap 401 me-refresh sendiri-sendiri, rotasi refresh
// server atomik hanya satu pemenang, yang kalah mengarahkan ke
// /masuk; /auth/sessions dikecualikan dari refresh.
// Perbaikan: satu refresh bersama (session-refresh.js), endpoint
// baca auth ikut di-refresh, kalah rotasi antar-tab dicoba ulang
// sekali, refresh tak terjangkau tidak mengusir, sesi benar-benar
// tidak sah tetap diarahkan masuk.
import assert from "node:assert";

// --- lingkungan browser minimal ---
const store = new Map([["tinulung-session", JSON.stringify({ id: "u1", email: "a@b.id" })]]);
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const redirects = [];
globalThis.window = {
  location: {
    hostname: "tinulung.web.id",
    pathname: "/beranda",
    replace: (url) => redirects.push(url),
  },
  localStorage: globalThis.localStorage,
  dispatchEvent: () => true,
  crypto: globalThis.crypto,
  navigator: { userAgent: "node-test", platform: "test", language: "id" },
  screen: { width: 390, height: 844 },
};
globalThis.Event = class Event { constructor(type) { this.type = type; } };

// --- server tiruan ---
let refreshed = false; // cookie access baru terpasang
let refreshMode = "ok"; // ok | cross-tab | unavailable | invalid
let refreshCalls = 0;
const jsonRes = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});
globalThis.fetch = async (url) => {
  const path = String(url).replace("/api/tinulung", "");
  if (path === "/auth/refresh") {
    refreshCalls += 1;
    await new Promise((r) => setTimeout(r, 50)); // refresh lambat
    if (refreshMode === "ok") { refreshed = true; return jsonRes(200, { ok: true, data: {} }); }
    if (refreshMode === "cross-tab") { refreshed = true; return jsonRes(401, { ok: false }); }
    if (refreshMode === "unavailable") throw new Error("network down");
    return jsonRes(401, { ok: false }); // invalid: cookie tidak berubah
  }
  if (!refreshed) return jsonRes(401, { ok: false, error: "unauthorized" });
  return jsonRes(200, { ok: true, data: { path } });
};

const { apiFetch, isRefreshablePath } = await import("../app/lib/tinulung-api.js");

// isRefreshablePath: baca auth boleh, auth lain tidak.
assert.equal(isRefreshablePath("/auth/sessions"), true);
assert.equal(isRefreshablePath("/auth/me"), true);
assert.equal(isRefreshablePath("/auth/security"), true);
assert.equal(isRefreshablePath("/auth/refresh", "POST"), false);
assert.equal(isRefreshablePath("/auth/google", "POST"), false);
assert.equal(isRefreshablePath("/auth/logout", "POST"), false);
assert.equal(isRefreshablePath("/rides/history?status=COMPLETED"), true);

// 1) Paralel 4 API sheet notifikasi + Beranda, access kedaluwarsa,
//    refresh lambat: SATU refresh bersama, semua pulih, tanpa redirect.
refreshed = false; refreshMode = "ok"; refreshCalls = 0;
const parallel = await Promise.all([
  apiFetch("/auth/sessions"),
  apiFetch("/rides/history?status=COMPLETED&page=1&limit=1"),
  apiFetch("/wallet", { fresh: true }),
  apiFetch("/places", { fresh: true }),
]);
assert.ok(parallel.every((r) => r.ok), "semua panggilan paralel pulih");
assert.equal(refreshCalls, 1, "refresh hanya sekali untuk 4 panggilan paralel");
assert.deepEqual(redirects, [], "tidak ada redirect ke /masuk");

// 2) /auth/sessions sendiri 401 pertama lalu sukses sesudah refresh.
refreshed = false; refreshMode = "ok"; refreshCalls = 0;
const sess = await apiFetch("/auth/sessions");
assert.equal(sess.ok, true);
assert.equal(refreshCalls, 1);
assert.deepEqual(redirects, []);

// 3) Kalah rotasi antar-tab: refresh kita 401 tetapi cookie baru
//    dari tab lain terpasang -> ulangan berhasil, tanpa redirect.
refreshed = false; refreshMode = "cross-tab"; refreshCalls = 0;
const loser = await apiFetch("/auth/sessions");
assert.equal(loser.ok, true, "kalah rotasi antar-tab tetap pulih");
assert.deepEqual(redirects, []);

// 4) Refresh tak terjangkau (jaringan): 401 dikembalikan jujur,
//    pelanggan TIDAK diusir, cache sesi tidak dibersihkan.
refreshed = false; refreshMode = "unavailable"; refreshCalls = 0;
const down = await apiFetch("/auth/sessions");
assert.equal(down.ok, false);
assert.equal(down.status, 401);
assert.deepEqual(redirects, [], "refresh gagal jaringan tidak redirect");
assert.ok(store.has("tinulung-session"), "cache sesi tidak dibersihkan");

// 5) Sesi benar-benar tidak sah: refresh 401 + ulangan 401 ->
//    diarahkan masuk sekali, cache dibersihkan.
refreshed = false; refreshMode = "invalid"; refreshCalls = 0;
const invalid = await apiFetch("/auth/sessions");
assert.equal(invalid.ok, false);
assert.equal(invalid.status, 401);
assert.deepEqual(redirects, ["/masuk"], "sesi tidak sah tetap ke /masuk");
assert.equal(store.has("tinulung-session"), false);

console.log("test-session-refresh-race: SEMUA LULUS");
