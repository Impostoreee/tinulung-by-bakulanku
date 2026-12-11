import { Suspense } from "react";
import TDelivereApp from "../components/TDelivereApp";

export const metadata = { title: "T-Delivere | Tinulung" };

// T-Delivere customer layar penuh pola pratinjau (Andrea 11 Des
// 2026 23:57 WIB): Beranda, pilih lokasi, Detail pengiriman,
// sheet layanan, ukuran & berat, Ringkasan — tanpa menu bawah
// (chrome /t-delivere disembunyikan AppShell).
export default function TDeliverePage() {
  return (
    <Suspense fallback={null}>
      <TDelivereApp />
    </Suspense>
  );
}
