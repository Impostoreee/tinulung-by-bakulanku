import { Suspense } from "react";
import TBikeApp from "../components/TBikeApp";

export const metadata = { title: "T-Bike & T-Car | Tinulung" };

// T-Bike/T-Car customer layar penuh pola pratinjau (Andrea 12 Des
// 2026 12:45 WIB): Mau pergi, Set lokasi jemput, sheet layanan
// CEPAT/HEMAT + Comfort/XL — tanpa menu bawah (chrome /t-bike
// disembunyikan AppShell). Tab awal lewat ?tab=car, layanan persis
// lewat ?svc=motor|motor_hemat|bike_comfort|hemat|car_hemat|xl.
export default function TBikePage() {
  return (
    <Suspense fallback={null}>
      <TBikeApp />
    </Suspense>
  );
}
