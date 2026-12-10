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
      <div className="card fare-table-wrap" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>Layanan</th><th>Status</th><th>5 km</th><th>10 km</th></tr></thead>
          <tbody>
            {SERVICES.map((s) => (
              <tr key={s.id}><td><strong>{s.name}</strong><br /><span style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{s.variant}</span></td><td><span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia"}</span></td><td><strong>{s.comingSoon ? <span style={{ color: "#5b6b8c", fontWeight: 500 }}>Tarif menyusul</span> : rupiah(totalFare(s, 5))}</strong></td><td><strong>{s.comingSoon ? <span style={{ color: "#5b6b8c", fontWeight: 500 }}>Tarif menyusul</span> : rupiah(totalFare(s, 10))}</strong></td></tr>
            ))}
          </tbody>
        </table>
        <p>Untuk T-Delivere Beli/Belanja, harga barang dibayar terpisah sesuai struk. Tidak ada surge price. T-Food segera hadir — tarif menyusul.</p>
      </div>
      {/* Kartu per layanan untuk HP: tabel di atas disembunyikan di layar
          kecil supaya tidak ada kolom yang terpotong di tepi layar. */}
      <div className="fare-cards">
        {SERVICES.map((s) => (
          <div className="card fare-card" key={s.id}>
            <div className="fare-card-head">
              <div><strong>{s.name}</strong><br /><span style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{s.variant}</span></div>
              <span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia"}</span>
            </div>
            <div className="fare-card-prices">
              <div><span>Contoh total · 5 km</span><strong>{s.comingSoon ? "Tarif menyusul" : rupiah(totalFare(s, 5))}</strong></div>
              <div><span>Contoh total · 10 km</span><strong>{s.comingSoon ? "Tarif menyusul" : rupiah(totalFare(s, 10))}</strong></div>
            </div>
          </div>
        ))}
        <p>Untuk T-Delivere Beli/Belanja, harga barang dibayar terpisah sesuai struk. Tidak ada surge price. T-Food segera hadir, tarif menyusul.</p>
      </div>
    </>
  );
}
