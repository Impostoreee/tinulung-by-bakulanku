// Kelayakan accept tawaran dispatch (klaster C poin 7, 12 Des 2026).
// Murni tanpa DB supaya bisa diuji node (scripts/test-accept-eligibility.mjs)
// dan dipakai bersama oleh dispatch (filter kandidat) dan endpoint
// respond (periksa ulang saat ACCEPT dalam transaksi + lock).
//
// Peta kendaraan per service_key: SATU sumber untuk dispatch dan
// accept — sebelumnya peta ini hidup di tinulung-dispatch.js dan
// accept tidak memeriksanya sama sekali (driver bisa menerima order
// yang kendaraannya tidak cocok bila tawaran dibuat sebelum kendaraan/
// statusnya berubah). Catatan: kunci lama "dhemt" adalah typo dari
// "dhemat" sehingga Delivery Hemat sebelumnya TANPA filter kendaraan;
// di sini sudah dibetulkan ke MOTOR.
// null (service_key tidak ada di peta) = tanpa filter jenis
// kendaraan. tfood/tmart/tshop kini MOTOR (ongkir Delivery Motor).
export const SERVICE_VEHICLE_TYPES = {
  motor: ["MOTOR"],
  motor_hemat: ["MOTOR"],
  bike_comfort: ["MOTOR"],
  hemat: ["MOBIL"],
  car_hemat: ["MOBIL"],
  xl: ["MOBIL"],
  dmotor: ["MOTOR"],
  dmobil: ["MOBIL"],
  dhemat: ["MOTOR"],
  dpickup: ["PICKUP"],
  dbox: ["BOX"],
  dvan: ["VAN"],
  dcde: ["ENGKEL"],
  dcdd: ["CDD"],
  dfuso: ["FUSO"],
  // T-Mart/T-Shop/T-Food: ongkir = Delivery Motor (keputusan Andrea),
  // jadi hanya driver MOTOR — sebelumnya tanpa filter, driver mobil/
  // truk bisa ditawari antar makanan/belanjaan (audit 12 Des 2026).
  tmart: ["MOTOR"],
  tshop: ["MOTOR"],
  tfood: ["MOTOR"],
};

export const REQUIRED_DRIVER_DOCS = ["KTP", "SIM", "STNK", "FOTO_KENDARAAN", "FOTO_WAJAH"];
export const ACTIVE_TRIP_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

// Kendaraan/kategori driver cocok untuk service_key ini?
// T-Bike Comfort hanya MOTOR + vehicle_category 'comfort';
// T-Car XL hanya MOBIL + vehicle_category 'xl'.
export function vehicleMatchesService(serviceKey, driver) {
  if (!driver) return false;
  const vehicleType = String(driver.vehicle_type ?? "").toUpperCase();
  const category = String(driver.vehicle_category ?? "standard").toLowerCase();
  if (serviceKey === "bike_comfort") {
    return vehicleType === "MOTOR" && category === "comfort";
  }
  if (serviceKey === "xl") {
    return vehicleType === "MOBIL" && category === "xl";
  }
  const allowed = SERVICE_VEHICLE_TYPES[serviceKey] ?? null;
  if (!allowed) return true;
  return allowed.includes(vehicleType);
}

// Periksa ulang kelayakan ACCEPT. Semua masukan dibaca server di dalam
// transaksi yang sama (baris attempt/order/driver di-lock pemanggil).
// Saldo TIDAK diperiksa di sini — gerbang saldo existing
// (driverBalanceGate, 402 INSUFFICIENT_DRIVER_BALANCE) tetap jalan
// sesudah fungsi ini lolos, membaca saldo apa adanya.
// Urutan cek = sebab paling mendasar dulu, supaya pesan error jujur:
// order diambil -> driver belum disetujui -> offline -> kendaraan
// tidak cocok -> dokumen tidak lengkap/kedaluwarsa -> sedang trip.
// (Tawaran kedaluwarsa/milik driver lain ditangani pemanggil sebelum
// fungsi ini, karena jalurnya beda: TIMEOUT + tawarkan kandidat lain.)
export function evaluateAcceptEligibility({
  order,
  driver,
  serviceKey,
  docsOk,
  hasActiveTrip,
}) {
  if (!order || order.status !== "SEARCHING") {
    return { ok: false, code: "ORDER_TAKEN", status: 409, messageKey: "srv.dispatch.order_taken" };
  }
  if (!driver || driver.status !== "APPROVED") {
    return { ok: false, code: "DRIVER_NOT_APPROVED", status: 403, messageKey: "srv.dispatch.driver_not_approved" };
  }
  if (driver.is_online !== true) {
    return { ok: false, code: "DRIVER_OFFLINE", status: 409, messageKey: "srv.dispatch.driver_offline" };
  }
  if (!vehicleMatchesService(serviceKey, driver)) {
    return { ok: false, code: "VEHICLE_MISMATCH", status: 409, messageKey: "srv.dispatch.vehicle_mismatch" };
  }
  if (docsOk !== true) {
    return { ok: false, code: "DRIVER_DOCS_INCOMPLETE", status: 403, messageKey: "srv.dispatch.docs_incomplete" };
  }
  if (hasActiveTrip) {
    return { ok: false, code: "DRIVER_BUSY", status: 409, messageKey: "srv.dispatch.driver_busy" };
  }
  return { ok: true };
}
