import assert from "node:assert";
import { readFileSync } from "node:fs";
import { readPosition, GEO_WATCHDOG_MS } from "../app/lib/tinulung-geolocation.js";
import { apiFetch } from "../app/lib/tinulung-api.js";

const POS = { coords: { latitude: -7.85, longitude: 111.43 } };
assert.equal(GEO_WATCHDOG_MS, 35000, "watchdog 35 detik di atas 10+20 timeout percobaan");

// 1. Safari tidak pernah memanggil callback -> watchdog timeout jujur,
//    promise tidak menggantung (locating bisa reset di finally).
const hang = { getCurrentPosition() { /* diam selamanya */ } };
let t0 = Date.now();
let r = await readPosition(hang, { watchdogMs: 40 });
assert.equal(r.error, "timeout");
assert.ok(Date.now() - t0 < 1000, "watchdog memutus gantungan");

// 2. Percobaan pertama gagal, kedua menggantung -> tetap timeout.
let calls = 0;
const hangSecond = { getCurrentPosition(ok, err) { calls += 1; if (calls === 1) err({ code: 3 }); } };
r = await readPosition(hangSecond, { watchdogMs: 40 });
assert.equal(r.error, "timeout");
assert.equal(calls, 2);

// 3. Callback telat sesudah watchdog tidak mengubah hasil.
let lateOk;
const late = { getCurrentPosition(ok) { lateOk = ok; } };
r = await readPosition(late, { watchdogMs: 20 });
assert.equal(r.error, "timeout");
lateOk(POS); // tidak melempar, hasil tetap timeout

// 4. getCurrentPosition melempar sinkron -> unavailable, bukan crash.
r = await readPosition({ getCurrentPosition() { throw new Error("boom"); } }, { watchdogMs: 40 });
assert.equal(r.error, "unavailable");

// 5. Jalur normal tidak regresi.
r = await readPosition({ getCurrentPosition(ok) { ok(POS); } });
assert.equal(r.pos, POS);

// 6. apiFetch timeoutMs: fetch menggantung diabort -> error "timeout".
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => new Promise((resolve, reject) => {
  init.signal.addEventListener("abort", () => {
    const e = new Error("aborted"); e.name = "AbortError"; reject(e);
  });
});
t0 = Date.now();
r = await apiFetch("/drivers/x/location", { method: "POST", body: {}, timeoutMs: 40 });
assert.equal(r.ok, false);
assert.equal(r.error, "timeout");
assert.ok(Date.now() - t0 < 1000, "POST lokasi tidak menggantung");

// 7. apiFetch tanpa timeoutMs: perilaku lama (unavailable saat gagal).
globalThis.fetch = async () => { throw new Error("offline"); };
r = await apiFetch("/drivers/x/location", { method: "POST", body: {} });
assert.equal(r.error, "unavailable");
globalThis.fetch = realFetch;

// 8. Dashboard: power tidak disabled saat locating, ketukan kedua
//    bubble "Masih mencari lokasi…", locating reset via finally,
//    POST lokasi ber-timeout, gagal jaringan bubble jujur.
const dash = readFileSync("app/driver/dashboard/page.jsx", "utf8");
assert.doesNotMatch(dash, /disabled=\{locating\}/);
assert.match(dash, /locatingRef\.current\) \{\n\s+showBubble\(td\("drv\.dash\.gpsStillLocating"\)/);
assert.equal((dash.match(/showBubble\(td\("drv\.dash\.gpsStillLocating"\)/g) || []).length, 2, "power + target");
assert.match(dash, /timeoutMs: 15000/);
assert.match(dash, /r\.error === "timeout" \|\| r\.error === "unavailable"[\s\S]{0,80}onlineNetFail/);
assert.equal((dash.match(/setLocatingBoth\(false\)/g) || []).length, 2, "finally reset locating");

// 9. i18n paritas kunci baru id+en.
const i18n = readFileSync("app/lib/i18n/driver.js", "utf8");
for (const key of ["drv.dash.gpsStillLocating", "drv.dash.onlineNetFail"]) {
  assert.equal((i18n.match(new RegExp(key.replaceAll(".", "\\."), "g")) || []).length, 2, key);
}
assert.match(i18n, /Masih mencari lokasi…/);
console.log("test-driver-power-watchdog: SEMUA LULUS");
