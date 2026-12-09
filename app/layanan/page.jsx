import Link from "next/link";
import { SERVICES, totalFare, rupiah, DASHBOARD_URL } from "../lib/fares";
export const metadata = { title: "Layanan — Tinulung" };
export default function Layanan() {
  const penumpang = SERVICES.filter((s) => s.kind === "Penumpang");
  const delivery = SERVICES.filter((s) => s.kind === "Delivery");
  const Card = ({ s }) => (
    <div className="card">
      <span className="badge"><span className="dot" /> Tersedia — siap dipesan</span>
      <h3 style={{ marginTop: "0.75rem" }}>{s.name}</h3>
      <p>{s.desc}</p>
      <p><strong>{s.meta}</strong></p>
      <p>Contoh total: 5 km · <strong>{rupiah(totalFare(s, 5))}</strong> · 10 km · <strong>{rupiah(totalFare(s, 10))}</strong></p>
      <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan {s.name} →</a>
    </div>
  );
  return (
    <>
      <h1>Layanan</h1>
      <p className="lead">Lima layanan, satu tempat pesan. Antar penumpang dengan motor atau mobil, dan delivery beli/belanja &amp; kirim paket dengan tarif khusus yang lebih murah dari tarif penumpangnya.</p>
      <h2>Penumpang — antar orang ke tujuan</h2>
      <div className="grid grid-3">{penumpang.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2>Delivery — beli/belanja &amp; kirim paket, lebih murah dari penumpang</h2>
      <div className="grid grid-2">{delivery.map((s) => <Card key={s.id} s={s} />)}</div>
      <p>Ketersediaan layanan: kelima layanan di atas tersedia untuk pemesanan di seluruh Karesidenan Madiun. Total tarif tampil langsung di menu pemesanan berdasarkan jarak perjalananmu.</p>
      <p>Untuk Delivery Beli/Belanja, harga barang yang dibelikan dibayar terpisah dari ongkir, sesuai struk belanja. Tidak ada surge price — angka di atas adalah total tarif untuk jarak yang tertera.</p>
    </>
  );
}
