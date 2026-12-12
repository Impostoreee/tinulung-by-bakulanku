// Uji toggle ONLINE/OFFLINE + heartbeat lokasi driver (12 Des 2026).
// Bug: POST /drivers/[id]/location mengembalikan swept.length padahal
// swept hanya ada di GET -> ReferenceError -> 500 "Kesalahan server."
// untuk semua POST lokasi (toggle ONLINE + heartbeat selalu gagal).
import assert from "node:assert";
import {
  DRIVER_LOCATION_UPDATE_SQL,
  driverLocationResponse,
} from "../app/lib/tinulung-driver-location.js";

// Cast parameter: id uuid, bearing numeric.
assert.match(DRIVER_LOCATION_UPDATE_SQL, /WHERE id = \$5::uuid/);
assert.match(DRIVER_LOCATION_UPDATE_SQL, /\$3::numeric IS NULL/);
assert.match(DRIVER_LOCATION_UPDATE_SQL, /is_online = \(\$4 AND status = 'APPROVED'\)/); // ONLINE hanya APPROVED (audit 12 Des)

// Respons POST (toggle ONLINE berhasil): auto_offline jujur false,
// tidak melempar ReferenceError.
const now = new Date();
const online = driverLocationResponse({
  id: "ec4a20fd-cc01-4a45-8cad-d539ecd09b64",
  is_online: true,
  last_lat: "-7.849642",
  last_lng: "111.436826",
  last_bearing: "90.0",
  last_location_at: now,
});
assert.equal(online.is_online, true);
assert.equal(online.auto_offline, false);
assert.equal(online.last_bearing, 90);
assert.equal(online.freshness, "FRESH");

// Toggle OFFLINE juga berhasil membentuk respons.
const offline = driverLocationResponse({
  id: "ec4a20fd-cc01-4a45-8cad-d539ecd09b64",
  is_online: false,
  last_lat: "-7.849642",
  last_lng: "111.436826",
  last_bearing: null,
  last_location_at: now,
});
assert.equal(offline.is_online, false);
assert.equal(offline.auto_offline, false);
assert.equal(offline.last_bearing, null);

// GET dengan sweep: auto_offline diteruskan apa adanya.
const swept = driverLocationResponse(
  { id: "x", is_online: false, last_lat: null, last_lng: null, last_bearing: null, last_location_at: null },
  { autoOffline: true },
);
assert.equal(swept.auto_offline, true);

console.log("test-driver-online-location: SEMUA LULUS");
