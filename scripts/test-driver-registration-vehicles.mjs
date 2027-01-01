// Uji penutupan pendaftaran kendaraan besar T-Delivere (1 Jan 2027,
// Diioskyy) — tanpa DB. Fokus sementara T-Bike/T-Car: pendaftaran
// driver baru hanya Motor/Mobil di halaman Daftar DAN server.
// Jalankan: node scripts/test-driver-registration-vehicles.mjs
import { readFileSync } from "node:fs";

const reg = await import("../app/lib/tinulung-driver-registration.js");
const { driverDict } = await import("../app/lib/i18n/driver.js");
const { serverErr } = await import("../app/lib/i18n/server-errors.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// Daftar yang ditawarkan pendaftaran hanya Motor/Mobil.
cek("jenis terbuka", reg.DRIVER_REGISTRATION_VEHICLE_TYPES, ["MOTOR", "MOBIL"]);
cek("jenis besar tertutup", reg.DRIVER_REGISTRATION_CLOSED_VEHICLE_TYPES, [
  "PICKUP", "VAN", "BOX", "ENGKEL", "CDD", "FUSO",
]);

// Motor/Mobil tetap boleh daftar (kategori comfort/xl dicek route).
cek("MOTOR boleh", reg.driverRegistrationVehicleError("MOTOR"), null);
cek("MOBIL boleh", reg.driverRegistrationVehicleError("MOBIL"), null);
cek("motor huruf kecil boleh", reg.driverRegistrationVehicleError(" motor "), null);

// Enam kendaraan besar T-Delivere ditolak sebagai "closed".
for (const t of ["PICKUP", "VAN", "BOX", "ENGKEL", "CDD", "FUSO"]) {
  cek(`${t} tertutup`, reg.driverRegistrationVehicleError(t), "closed");
}
cek("pickup huruf kecil tertutup", reg.driverRegistrationVehicleError("pickup"), "closed");

// Jenis tidak dikenal tetap invalid, bukan closed.
cek("kosong invalid", reg.driverRegistrationVehicleError(""), "invalid");
cek("tidak dikenal invalid", reg.driverRegistrationVehicleError("HELIKOPTER"), "invalid");
cek("null invalid", reg.driverRegistrationVehicleError(null), "invalid");

// Catatan UI + pesan server ada di ID dan EN, menyebut T-Delivere.
for (const lang of ["id", "en"]) {
  cek(`catatan daftar ${lang} ada`, typeof driverDict[lang]["drv.register.largeVehicleClosed"], "string");
  cek(`catatan daftar ${lang} sebut T-Delivere`,
    driverDict[lang]["drv.register.largeVehicleClosed"].includes("T-Delivere"), true);
  cek(`error tertutup ${lang} sebut T-Delivere`,
    serverErr(lang, "srv.driver.vehicle_type_closed").includes("T-Delivere"), true);
}
cek("error vehicle_type ID hanya MOTOR/MOBIL",
  serverErr("id", "srv.driver.vehicle_type"), "vehicle_type harus MOTOR atau MOBIL.");
cek("error vehicle_type EN hanya MOTOR/MOBIL",
  serverErr("en", "srv.driver.vehicle_type"), "vehicle_type must be MOTOR or MOBIL.");

// Halaman Daftar membaca konstanta bersama (bukan daftar sendiri yang
// bisa melenceng) dan menampilkan catatan kendaraan besar.
const page = readFileSync(new URL("../app/driver/daftar/page.jsx", import.meta.url), "utf8");
cek("daftar pakai konstanta bersama", page.includes("DRIVER_REGISTRATION_VEHICLE_TYPES.map"), true);
cek("daftar tampilkan catatan", page.includes("drv.register.largeVehicleClosed"), true);
cek("daftar tidak menawarkan PICKUP", page.includes('"PICKUP"'), false);

// Server menegakkan konstanta yang sama sebelum INSERT (tidak bisa
// dilewati dari UI), dengan kode error khusus kendaraan tertutup.
const route = readFileSync(new URL("../app/api/tinulung/drivers/route.js", import.meta.url), "utf8");
cek("server pakai klasifikasi bersama", route.includes("driverRegistrationVehicleError(vehicleType)"), true);
cek("server tolak closed", route.includes('"srv.driver.vehicle_type_closed"'), true);
cek("server kode VEHICLE_TYPE_CLOSED", route.includes('"VEHICLE_TYPE_CLOSED"'), true);
cek("penolakan sebelum INSERT",
  route.indexOf("driverRegistrationVehicleError(vehicleType)") < route.indexOf("INSERT INTO tinulung_drivers"), true);

if (gagal) {
  console.error(`${gagal} uji GAGAL`);
  process.exit(1);
}
console.log("Semua uji pendaftaran kendaraan driver lulus.");
