// Regresi OFFLINE HTTP 500 (Andrea 12 Des 19:23 WIB): slot koneksi
// Postgres habis (53300) karena pool serverless max 10/instance.
import assert from "node:assert";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const db = read("app/lib/tinulung-db.js");
assert.match(db, /max: 2, idleTimeoutMillis: 5000, connectionTimeoutMillis: 5000/);
const helpers = read("app/lib/tinulung-helpers.js");
assert.match(helpers, /"53300".*DB_BUSY/s);
const route = read("app/api/tinulung/drivers/[id]/location/route.js");
// authorize di dalam try (getSessionUser gagal DB -> 503 envelope,
// bukan 500 HTML mentah "HTTP 500" di bubble)
assert.ok(route.indexOf("try {") < route.indexOf("await authorize"));
assert.match(route, /isOnlineReq && !hasCoords/);
assert.match(route, /SET is_online = false/);
const dash = read("app/driver/dashboard/page.jsx");
assert.match(dash, /useSearchParams/);
assert.doesNotMatch(dash, /onlineFailGeneric", \{ error/);
assert.match(dash, /r\.status === 503 \|\| r\.status >= 500/);
assert.match(dash, /Tanpa posisi diketahui pun OFFLINE jalan/);
const i18n = read("app/lib/i18n/driver.js");
assert.doesNotMatch(i18n, /onlineFailGeneric": "[^"]*\{error\}/);
console.log("test-driver-offline-500 ok");
