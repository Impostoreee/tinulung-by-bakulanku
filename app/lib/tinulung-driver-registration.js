// Jenis kendaraan yang boleh didaftarkan driver BARU (1 Jan 2027,
// Diioskyy): fokus sementara Tinulung hanya T-Bike dan T-Car, jadi
// pendaftaran kendaraan besar T-Delivere (Pickup, Van, Box, Engkel,
// CDD, Fuso) ditutup sementara. Ini BUKAN penghapusan T-Delivere:
// tarif, dispatch, dan driver kendaraan besar yang sudah terdaftar
// tidak disentuh. Untuk membuka lagi nanti, pindahkan jenisnya dari
// daftar tertutup ke daftar terbuka di bawah — halaman Daftar dan
// server pendaftaran membaca konstanta yang sama dari sini.
export const DRIVER_REGISTRATION_VEHICLE_TYPES = ["MOTOR", "MOBIL"];

export const DRIVER_REGISTRATION_CLOSED_VEHICLE_TYPES = [
  "PICKUP",
  "VAN",
  "BOX",
  "ENGKEL",
  "CDD",
  "FUSO",
];

// Klasifikasi vehicle_type pendaftaran baru: null bila boleh daftar,
// "closed" bila kendaraan besar T-Delivere yang pendaftarannya belum
// dibuka, "invalid" bila jenisnya tidak dikenal sama sekali.
export function driverRegistrationVehicleError(vehicleType) {
  const type = String(vehicleType ?? "").trim().toUpperCase();
  if (DRIVER_REGISTRATION_VEHICLE_TYPES.includes(type)) return null;
  if (DRIVER_REGISTRATION_CLOSED_VEHICLE_TYPES.includes(type)) return "closed";
  return "invalid";
}
