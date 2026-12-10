import Link from "next/link";
import { SERVICES, totalFare, rupiah, DASHBOARD_URL } from "../lib/fares";
import ServiceIcon from "../components/ServiceIcon";
export const metadata = { title: "Layanan | Tinulung" };

// Ikon SVG per layanan (bukan emoji).
const SERVICE_ICON = {
  motor: "motor",
  hemat: "car",
  xl: "car",
  dmotor: "box",
  dmobil: "box",
  tfood: "food",
};

export default function Layanan() {
  const penumpang = SERVICES.filter((s) => s.kind === "Penumpang");
  const delivery = SERVICES.filter((s) => s.kind === "Delivery");
  const food = SERVICES.filter((s) => s.kind === "Makanan");
  const Card = ({ s }) => (
    <div className="svc-row" style={{ cursor: "default" }}>
      <span className="svc-row-icon tint-blue"><ServiceIcon name={SERVICE_ICON[s.id]} size={26} /></span>
      <span className="svc-row-body">
        <span className="svc-row-name">{s.name}</span>
        <span className="svc-row-variant">{s.variant}</span>
        <span className="svc-row-desc">{s.desc}</span>
        <span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia, siap dipesan"}</span>
        <span className="svc-row-meta">{s.meta}</span>
      </span>
      <span className="svc-row-price">
        {s.comingSoon ? <small>Tarif menyusul</small> : <>{rupiah(totalFare(s, 5))}<small>contoh total · jarak 5 km</small></>}
      </span>
      {s.comingSoon ? (
        <span className="btn" style={{ opacity: 0.55, cursor: "not-allowed" }}>Belum bisa dipesan</span>
      ) : (
        <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan</a>
      )}
    </div>
  );
  return (
    <>
      <h1>Layanan</h1>
      <p className="lead">Empat layanan, satu tempat pesan. T-Bike untuk penumpang motor, T-Car untuk penumpang mobil, T-Delivere untuk beli/belanja &amp; kirim paket, dan T-Food untuk pemesanan makanan (segera).</p>
      {/* Sub-nav pill ala halaman layanan Gojek: lompat ke kelompok layanan. */}
      <nav className="pill-tabs" aria-label="Kelompok layanan" style={{ marginBottom: "1.5rem" }}>
        <a className="pill-tab active" href="#penumpang">Penumpang</a>
        <a className="pill-tab" href="#delivery">Antar Paket</a>
        <a className="pill-tab" href="#makanan">Makanan</a>
      </nav>
      <h2 id="penumpang">Penumpang: antar orang ke tujuan</h2>
      <div className="svc-list">{penumpang.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2 id="delivery">T-Delivere: beli/belanja &amp; kirim paket, lebih murah dari penumpang</h2>
      <div className="svc-list">{delivery.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2 id="makanan">T-Food: pemesanan makanan</h2>
      <div className="svc-list">{food.map((s) => <Card key={s.id} s={s} />)}</div>
      <p>Ketersediaan layanan: kelima varian T-Bike, T-Car, dan T-Delivere di atas tersedia untuk pemesanan di seluruh Karesidenan Madiun. T-Food segera hadir. Total tarif tampil langsung di menu pemesanan berdasarkan jarak perjalananmu.</p>
      <p>Untuk T-Delivere Beli/Belanja, harga barang yang dibelikan dibayar terpisah dari ongkir, sesuai struk belanja. Tidak ada surge price: angka di atas adalah total tarif untuk jarak yang tertera.</p>
      <p><Link className="btn" href="/pesan-cepat">Pesan Sekarang</Link></p>
    </>
  );
}
