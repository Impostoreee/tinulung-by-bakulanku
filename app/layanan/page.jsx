import Link from "next/link";
import { SERVICES, totalFare, rupiah, DASHBOARD_URL } from "../lib/fares";
export const metadata = { title: "Layanan — Tinulung" };
export default function Layanan() {
  const penumpang = SERVICES.filter((s) => s.kind === "Penumpang");
  const delivery = SERVICES.filter((s) => s.kind === "Delivery");
  const food = SERVICES.filter((s) => s.kind === "Makanan");
  const Card = ({ s }) => (
    <div className="card">
      <span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia — siap dipesan"}</span>
      <h3 style={{ marginTop: "0.75rem" }}>{s.name}</h3>
      <p style={{ marginTop: "-0.25rem", color: "#274ba7", fontWeight: 700 }}>{s.variant}</p>
      <p>{s.desc}</p>
      <p><strong>{s.meta}</strong></p>
      {s.comingSoon ? <p><strong>Segera</strong> — tarif menyusul.</p> : <p>Contoh total: 5 km · <strong>{rupiah(totalFare(s, 5))}</strong> · 10 km · <strong>{rupiah(totalFare(s, 10))}</strong></p>}
      {s.comingSoon ? <button className="btn" disabled style={{ opacity: 0.55, cursor: "not-allowed" }}>Segera</button> : <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan {s.name} →</a>}
    </div>
  );
  return (
    <>
      <h1>Layanan</h1>
      <p className="lead">Empat layanan, satu tempat pesan. T-Bike untuk penumpang motor, T-Car untuk penumpang mobil, T-Delivere untuk beli/belanja &amp; kirim paket, dan T-Food untuk pemesanan makanan (segera).</p>
      <h2>Penumpang — antar orang ke tujuan</h2>
      <div className="grid grid-3">{penumpang.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2>T-Delivere — beli/belanja &amp; kirim paket, lebih murah dari penumpang</h2>
      <div className="grid grid-2">{delivery.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2>T-Food — pemesanan makanan</h2>
      <div className="grid grid-2">{food.map((s) => <Card key={s.id} s={s} />)}</div>
      <p>Ketersediaan layanan: kelima varian T-Bike, T-Car, dan T-Delivere di atas tersedia untuk pemesanan di seluruh Karesidenan Madiun. T-Food segera hadir. Total tarif tampil langsung di menu pemesanan berdasarkan jarak perjalananmu.</p>
      <p>Untuk T-Delivere Beli/Belanja, harga barang yang dibelikan dibayar terpisah dari ongkir, sesuai struk belanja. Tidak ada surge price — angka di atas adalah total tarif untuk jarak yang tertera.</p>
    </>
  );
}
