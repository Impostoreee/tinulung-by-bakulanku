// Uji temuan audit 7 + 8 — tanpa DB (DATABASE_URL dikosongkan,
// tarif jatuh ke fallback server yang sama dengan fare-quote).
// Jalankan: node scripts/test-audit-7-8.mjs
//
// 7. Simpan tarif Admin mereset tier diam-diam: mergeTariffUpdate
//    harus mempertahankan SEMUA nilai yang tidak diedit — termasuk
//    skenario persis temuan (form lama hanya mengirim
//    dasar/per-km/minimum; per-km sesudah 10 km 2.100 TIDAK boleh
//    berubah jadi 2.250).
// 8. Total fare-quote 5 km persis: T-Bike Rp18.250, Hemat
//    Rp16.625, T-Car Rp32.500, Hemat Rp29.450 (termasuk jasa
//    Rp2.000) — lewat calculateFare (jalur fare-quote/order) dan
//    exampleFareTotals (halaman layanan/kalkulator).
delete process.env.DATABASE_URL;

const fare = await import("../app/lib/tinulung-fare.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---------- 7: simpan tanpa mengubah -> nilai tetap persis ----------
const dbMotor = {
  service_key: "motor",
  base_fare: 5000,
  per_km_rate: 2250,
  per_minute_rate: 0,
  tier_threshold_km: 10,
  per_km_rate_after_tier: 2100,
  minimum_fare: 5000,
  platform_commission_percent: 5,
  is_active: true,
};
// Form baru mengirim semua field apa adanya.
cek(
  "7a simpan utuh tanpa ubah = nilai DB persis",
  fare.mergeTariffUpdate({ ...dbMotor }, dbMotor, fare.FALLBACK_TARIFFS.motor),
  {
    base_fare: 5000, per_km_rate: 2250, per_minute_rate: 0,
    tier_threshold_km: 10, per_km_rate_after_tier: 2100,
    minimum_fare: 5000, platform_commission_percent: 5, is_active: true,
  },
);
// Skenario temuan: payload lama hanya dasar/per-km/minimum.
const payloadLama = { service_key: "motor", base_fare: 5000, per_km_rate: 2250, minimum_fare: 5000 };
cek(
  "7b payload lama: per-km sesudah 10 km tetap 2.100 (bukan 2.250)",
  fare.mergeTariffUpdate(payloadLama, dbMotor, fare.FALLBACK_TARIFFS.motor).per_km_rate_after_tier,
  2100,
);
// Nilai DB hasil edit admin yang berbeda dari fallback juga utuh:
// komisi/per-menit/status nonaktif tidak tereset.
const dbCustom = {
  service_key: "dpickup", base_fare: 51000, per_km_rate: 5600,
  per_minute_rate: 100, tier_threshold_km: 12,
  per_km_rate_after_tier: 4900, minimum_fare: 52000,
  platform_commission_percent: 12, is_active: false,
};
cek(
  "7c simpan sebagian: field lain (komisi 12, per-menit 100, nonaktif) utuh",
  fare.mergeTariffUpdate({ base_fare: 51000 }, dbCustom, fare.FALLBACK_TARIFFS.dpickup),
  {
    base_fare: 51000, per_km_rate: 5600, per_minute_rate: 100,
    tier_threshold_km: 12, per_km_rate_after_tier: 4900,
    minimum_fare: 52000, platform_commission_percent: 12, is_active: false,
  },
);
// Edit satu field hanya mengubah field itu.
cek(
  "7d edit per-km awal saja: tier sesudah ambang tidak ikut berubah",
  fare.mergeTariffUpdate({ per_km_rate: 2300 }, dbMotor, fare.FALLBACK_TARIFFS.motor),
  {
    base_fare: 5000, per_km_rate: 2300, per_minute_rate: 0,
    tier_threshold_km: 10, per_km_rate_after_tier: 2100,
    minimum_fare: 5000, platform_commission_percent: 5, is_active: true,
  },
);
// Belum ada baris DB: simpan tanpa ubah = fallback yang berlaku.
cek(
  "7e tanpa baris DB: nilai fallback utuh",
  fare.mergeTariffUpdate({}, null, fare.FALLBACK_TARIFFS.motor).per_km_rate_after_tier,
  2100,
);

// ---------- 8: total 5 km persis (termasuk jasa Rp2.000) ----------
for (const [id, harap] of [
  ["motor", 18250],
  ["motor_hemat", 16625],
  ["hemat", 32500],
  ["car_hemat", 29450],
]) {
  const f = await fare.calculateFare(id, 5);
  cek(`8 calculateFare ${id} 5 km + jasa`, f.total + fare.APP_FEE, harap);
}
const contoh = await fare.exampleFareTotals(["motor", "motor_hemat", "hemat", "car_hemat"], 5);
cek("8 exampleFareTotals 5 km", [...contoh.values()], [18250, 16625, 32500, 29450]);
// Tier sesudah 10 km ikut total server: motor 15 km =
// 5.000 + 10x2.250 + 5x2.100 + jasa 2.000 = 40.000.
const f15 = await fare.calculateFare("motor", 15);
cek("8 calculateFare motor 15 km + jasa (tier 2.100)", f15.total + fare.APP_FEE, 40000);

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
