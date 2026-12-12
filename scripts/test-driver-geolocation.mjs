import assert from "node:assert";
import { classifyGeoError, readPosition, GEO_ATTEMPTS } from "../app/lib/tinulung-geolocation.js";

assert.equal(classifyGeoError({ code: 1 }), "denied");
assert.equal(classifyGeoError({ code: 2 }), "unavailable");
assert.equal(classifyGeoError({ code: 3 }), "timeout");
assert.equal(classifyGeoError(null), "unavailable");
assert.ok(GEO_ATTEMPTS[0].maximumAge > 0, "percobaan pertama terima cache");
assert.ok(GEO_ATTEMPTS[1].enableHighAccuracy && GEO_ATTEMPTS[1].timeout >= 15000);

const fake = (script) => {
  let i = 0; const calls = [];
  return { calls, getCurrentPosition(ok, err, opts) {
    calls.push(opts);
    const s = script[Math.min(i++, script.length - 1)];
    if (s.pos) ok(s.pos); else err({ code: s.code });
  } };
};
const POS = { coords: { latitude: -7.85, longitude: 111.43, accuracy: 10 } };

let g = fake([{ pos: POS }]);
assert.equal((await readPosition(g)).pos, POS);
assert.equal(g.calls.length, 1);

g = fake([{ code: 1 }]);
assert.equal((await readPosition(g)).error, "denied");
assert.equal(g.calls.length, 1, "ditolak: tidak retry");

g = fake([{ code: 3 }, { pos: POS }]);
assert.equal((await readPosition(g)).pos, POS);
assert.equal(g.calls.length, 2, "timeout: retry akurasi tinggi");

g = fake([{ code: 2 }, { code: 3 }]);
assert.equal((await readPosition(g)).error, "timeout");

assert.equal((await readPosition(null)).error, "unsupported");
assert.equal((await readPosition({})).error, "unsupported");
console.log("test-driver-geolocation: SEMUA LULUS");
