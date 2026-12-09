import Calculator from "../components/Calculator";
import { SERVICES, totalFare, rupiah } from "../lib/fares";
export const metadata = { title: "Kalkulator Tarif — Tinulung" };
export default function KalkulatorTarif() {
  return (
    <>
      <h1>Kalkulator Tarif</h1>
      <p className="lead">Cek ongkosnya dulu, baru pesan. Pilih layanannya, geser jaraknya — total tarif langsung terhitung dan tampil apa adanya.</p>
      <Calculator />
      <h2>Tarif resmi — contoh total</h2>
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>Layanan</th><th>Status</th><th>5 km</th><th>10 km</th></tr></thead>
          <tbody>
            {SERVICES.map((s) => (
              <tr key={s.id}><td><strong>{s.name}</strong><br /><span style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{s.variant}</span></td><td><span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia"}</span></td><td><strong>{s.comingSoon ? "Segera" : rupiah(totalFare(s, 5))}</strong></td><td><strong>{s.comingSoon ? "Segera" : rupiah(totalFare(s, 10))}</strong></td></tr>
            ))}
          </tbody>
        </table>
        <p>Untuk T-Delivere Beli/Belanja, harga barang dibayar terpisah sesuai struk. Tidak ada surge price. T-Food segera hadir — tarif menyusul.</p>
      </div>
    </>
  );
}
