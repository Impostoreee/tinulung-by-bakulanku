// Uji audit menyeluruh portal driver (12 Des 2026) — logika murni
// tanpa DB: filter kendaraan T-Mart/T-Shop/T-Food, allowlist push,
// strip EXIF, moderasi nama file chat, ONLINE hanya APPROVED,
// akurasi GPS, TTL snapshot saldo, persiapan unggah HEIC.
// Jalankan: node scripts/test-driver-flows-audit.mjs
import assert from "node:assert";

delete process.env.DATABASE_URL;
let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`OK   ${name}`);
}

const { vehicleMatchesService, SERVICE_VEHICLE_TYPES } =
  await import("../app/lib/tinulung-accept-eligibility.js");
ok("T-Mart/T-Shop/T-Food hanya MOTOR", () => {
  for (const key of ["tmart", "tshop", "tfood"]) {
    assert.deepEqual(SERVICE_VEHICLE_TYPES[key], ["MOTOR"]);
    assert.equal(vehicleMatchesService(key, { vehicle_type: "MOTOR" }), true);
    assert.equal(vehicleMatchesService(key, { vehicle_type: "MOBIL" }), false);
    assert.equal(vehicleMatchesService(key, { vehicle_type: "PICKUP" }), false);
  }
});

const { isAllowedPushEndpoint, isValidPushKeys, validatePushSubscription } =
  await import("../app/lib/tinulung-push.js");
ok("push endpoint hanya layanan push resmi (anti-SSRF)", () => {
  assert.equal(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"), true);
  assert.equal(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"), true);
  assert.equal(isAllowedPushEndpoint("https://web.push.apple.com/abc"), true);
  assert.equal(isAllowedPushEndpoint("https://wns2-am2p.notify.windows.com/w/?token=abc"), true);
  assert.equal(isAllowedPushEndpoint("https://evil.example.com/hook"), false);
  assert.equal(isAllowedPushEndpoint("http://fcm.googleapis.com/fcm/send/abc"), false);
  assert.equal(isAllowedPushEndpoint("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isAllowedPushEndpoint("https://fcm.googleapis.com@evil.example.com/"), false);
  assert.equal(isAllowedPushEndpoint("bukan-url"), false);
});
ok("kunci push harus bentuk P-256 + auth 16 byte", () => {
  const pub = Buffer.concat([Buffer.from([0x04]), Buffer.alloc(64, 7)])
    .toString("base64url");
  const auth = Buffer.alloc(16, 3).toString("base64url");
  assert.equal(isValidPushKeys(pub, auth), true);
  assert.equal(isValidPushKeys("pendek", auth), false);
  assert.equal(isValidPushKeys(pub, "pendek"), false);
  assert.equal(
    validatePushSubscription("https://fcm.googleapis.com/fcm/send/x", pub, auth),
    true,
  );
  assert.equal(
    validatePushSubscription("https://evil.example.com/x", pub, auth),
    false,
  );
});

const { stripImageMetadata, detectFileMimeType, validateDocumentFile } =
  await import("../app/lib/tinulung-doc-storage.js");
ok("JPEG: segmen EXIF (APP1) dibuang, piksel utuh", () => {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]); // JFIF mini
  const exifPayload = Buffer.from("Exif\0\0GPS-RAHASIA", "latin1");
  const app1 = Buffer.concat([
    Buffer.from([0xff, 0xe1, 0x00, exifPayload.length + 2]),
    exifPayload,
  ]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app0, app1, sos]);
  const stripped = stripImageMetadata(jpeg, "image/jpeg");
  assert.equal(stripped.includes(Buffer.from("GPS-RAHASIA")), false);
  assert.equal(stripped.includes(app0), true);
  assert.equal(stripped.subarray(-sos.length).equals(sos), true);
  assert.equal(detectFileMimeType(stripped), "image/jpeg");
});
ok("PNG: chunk tEXt/eXIf dibuang", () => {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type), data, Buffer.alloc(4)]);
  };
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.alloc(13)),
    chunk("tEXt", Buffer.from("GPS\0-7.85,111.43")),
    chunk("eXIf", Buffer.from("rahasia")),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  const stripped = stripImageMetadata(png, "image/png");
  assert.equal(stripped.includes(Buffer.from("GPS")), false);
  assert.equal(stripped.includes(Buffer.from("IHDR")), true);
  assert.equal(detectFileMimeType(stripped), "image/png");
});
ok("magic bytes: HTML menyamar .jpg ditolak validator ber-buffer", () => {
  const html = Buffer.from("<html><script>alert(1)</script></html>");
  const check = validateDocumentFile({
    fileName: "ktp.jpg", mimeType: "image/jpeg",
    sizeBytes: html.length, buffer: html,
  });
  assert.equal(check.ok, false);
});

const { moderateChatFileName } =
  await import("../app/lib/tinulung-chat-moderation.js");
ok("nama file lampiran dimoderasi (nomor HP + kata terlarang)", () => {
  assert.equal(moderateChatFileName("081234567890.jpg").ok, false);
  assert.equal(moderateChatFileName("hubungi-0812-3456-7890.pdf").reason, "phone");
  assert.equal(moderateChatFileName("anjing_buat_kamu.jpg").ok, false);
  assert.equal(moderateChatFileName("foto-pesanan.jpg").ok, true);
  assert.equal(moderateChatFileName("IMG_20261212_1530.jpg").ok, true);
});

const { DRIVER_LOCATION_UPDATE_SQL, driverLocationResponse } =
  await import("../app/lib/tinulung-driver-location.js");
ok("ONLINE hanya driver APPROVED di SQL + respons jujur", () => {
  assert.ok(DRIVER_LOCATION_UPDATE_SQL.includes("is_online = ($4 AND status = 'APPROVED')"));
  const blocked = driverLocationResponse(
    { id: "x", status: "SUSPENDED", is_online: false, last_lat: 1, last_lng: 2, last_bearing: null, last_location_at: null },
  );
  assert.equal(blocked.online_blocked, true);
  assert.equal(blocked.driver_status, "SUSPENDED");
  const fine = driverLocationResponse(
    { id: "x", status: "APPROVED", is_online: true, last_lat: 1, last_lng: 2, last_bearing: null, last_location_at: null },
  );
  assert.equal(fine.online_blocked, false);
});

const { readPosition, isCoarseFix, pickMoreAccurate } =
  await import("../app/lib/tinulung-geolocation.js");
const coarse = { coords: { latitude: 1, longitude: 2, accuracy: 800 } };
const fine = { coords: { latitude: 1, longitude: 2, accuracy: 12 } };
ok("fix kasar >100m dikenali, yang akurat menang", () => {
  assert.equal(isCoarseFix(coarse), true);
  assert.equal(isCoarseFix(fine), false);
  assert.equal(pickMoreAccurate(coarse, fine), fine);
});
{
  const script = [{ pos: coarse }, { pos: fine }];
  let i = 0;
  const geo = { getCurrentPosition(okFn) { okFn(script[i++].pos); } };
  const r = await readPosition(geo);
  assert.equal(r.pos, fine);
  passed += 1;
  console.log("OK   readPosition: fix kasar memicu percobaan akurasi tinggi");
}
{
  const script = [{ pos: coarse }, { code: 3 }];
  let i = 0;
  const geo = {
    getCurrentPosition(okFn, errFn) {
      const s = script[i++];
      if (s.pos) okFn(s.pos); else errFn({ code: s.code });
    },
  };
  const r = await readPosition(geo);
  assert.equal(r.pos, coarse);
  passed += 1;
  console.log("OK   readPosition: percobaan kedua gagal = fix pertama tetap dipakai");
}

const { usableDriverSnapshot } =
  await import("../app/lib/tinulung-driver-snapshot.js");
ok("snapshot saldo basi (>15 mnt) tidak dipercaya", () => {
  const now = Date.now();
  const raw = {
    driver_id: "d1", online: true, gps: { lat: 1, lng: 2 },
    earned_today: 50000, earnings: { wallet: 999000 },
    trips: [{ id: 1 }], chats: [{ order_id: 1 }],
    saved_at: now - 60 * 60 * 1000,
  };
  const stale = usableDriverSnapshot(raw, "d1", now);
  assert.equal(stale.earnings, null);
  assert.deepEqual(stale.trips, []);
  assert.deepEqual(stale.chats, []);
  const freshRaw = { ...raw, saved_at: now - 60 * 1000 };
  const fresh = usableDriverSnapshot(freshRaw, "d1", now);
  assert.equal(fresh.earnings.wallet, 999000);
  assert.equal(fresh.earned_today, 50000);
});

const { isHeicFile, needsConversion, convertedFileName, prepareUploadFile } =
  await import("../app/lib/tinulung-upload-client.js");
ok("HEIC dikenali + perlu konversi; nama hasil .jpg", () => {
  assert.equal(isHeicFile({ name: "IMG_1.HEIC", type: "" }), true);
  assert.equal(isHeicFile({ name: "foto.jpg", type: "image/jpeg" }), false);
  assert.equal(needsConversion({ name: "a.heic", type: "image/heic", size: 10 }), true);
  assert.equal(needsConversion({ name: "a.jpg", type: "image/jpeg", size: 6 * 1024 * 1024 }), true);
  assert.equal(needsConversion({ name: "a.jpg", type: "image/jpeg", size: 1000 }), false);
  assert.equal(convertedFileName("IMG_1.HEIC"), "IMG_1.jpg");
});
{
  const pdf = { name: "skck.pdf", type: "application/pdf", size: 1000 };
  assert.equal((await prepareUploadFile(pdf, { allowPdf: true })).file, pdf);
  assert.equal((await prepareUploadFile(pdf)).error, "unsupported");
  assert.equal(
    (await prepareUploadFile({ name: "x.exe", type: "application/octet-stream", size: 10 }, { allowPdf: true })).error,
    "unsupported",
  );
  passed += 1;
  console.log("OK   prepareUploadFile: PDF sesuai izin, jenis asing ditolak");
}

const { API_DEFAULT_TIMEOUT_MS } = await import("../app/lib/tinulung-api.js");
ok("apiFetch punya timeout umum", () => {
  assert.ok(API_DEFAULT_TIMEOUT_MS >= 10000 && API_DEFAULT_TIMEOUT_MS <= 60000);
});

console.log(`\n${passed} uji audit portal driver lolos.`);
