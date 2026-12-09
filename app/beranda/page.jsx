import Link from "next/link";
import QuickOrder from "../components/QuickOrder";
import { SERVICES, totalFare, rupiah, DASHBOARD_URL } from "../lib/fares";

export const metadata = { title: "Beranda — Tinulung" };

// Kartu layanan dikelompokkan per nama baru (T-Bike / T-Car / T-Delivere /
// T-Food); varian lama tetap tampil sebagai penjelasan di bawah nama baru.
// Harga yang tampil = total terendah varian pada jarak 5 km (dihitung dari
// rumus tarif yang sudah diputuskan, tanpa harga /km). T-Food tetap "Segera".
const SERVICE_GROUPS = [
  { name: "T-Bike", icon: "🛵", tint: "tint-blue", ids: ["motor"] },
  { name: "T-Car", icon: "🚗", tint: "tint-green", ids: ["hemat", "xl"] },
  { name: "T-Delivere", icon: "📦", tint: "tint-amber", ids: ["dmotor", "dmobil"] },
  { name: "T-Food", icon: "🍜", tint: "tint-pink", ids: ["tfood"] },
];

function groupServices(ids) {
  return SERVICES.filter((s) => ids.includes(s.id));
}

function groupPrice(group) {
  const priced = groupServices(group.ids).filter((s) => !s.comingSoon);
  if (priced.length === 0) return null;
  return Math.min(...priced.map((s) => totalFare(s, 5)));
}

export default function Beranda() {
  return (
    <>
      {/* Hero baru ala RedByJek: latar biru sangat muda, badge pill,
          headline besar dua warna, subheadline, 2 CTA, trust strip,
          dan visual mockup HP (ilustrasi kartu perjalanan, tanpa
          driver/nomor plat/nama palsu). */}
      <section className="hero-new">
        <div className="hero-new-text">
          <span className="hero-badge">Ojek Online &amp; Antar Paket — Karesidenan Madiun</span>
          <h1>
            <span className="grad-text">Tinulung</span> — ojek lokal yang
            selalu ada buat kamu
          </h1>
          <p className="lead">
            Pesan ojek, mobil, antar paket, dan makanan — semua dalam satu
            tempat. Cepat, aman, dan terpercaya.
          </p>
          <div className="hero-ctas">
            <Link className="btn" href="/pesan-cepat">Pesan Sekarang →</Link>
            <Link className="btn btn-ghost" href="/layanan">Lihat Layanan</Link>
          </div>
          <ul className="trust-strip">
            <li><span className="trust-icon">⚡</span><div><strong>Cepat &amp; Praktis</strong><span>Pesan dalam hitungan detik</span></div></li>
            <li><span className="trust-icon">🛡️</span><div><strong>Aman &amp; Terpercaya</strong><span>Total tarif jelas di depan</span></div></li>
            <li><span className="trust-icon">📍</span><div><strong>Lokal Madiun Raya</strong><span>6 daerah Karesidenan Madiun</span></div></li>
          </ul>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="phone-mock">
            <div className="phone-notch" />
            <p className="phone-title">Tinulung</p>
            <div className="phone-map" />
            <div className="phone-trip">
              <p className="phone-trip-route">Alun-Alun Ponorogo → Stasiun Madiun</p>
              <p className="phone-trip-svc">T-Car · Mobil Hemat</p>
              <p className="phone-trip-total">Total Rp42.240 <span>· jarak 5 km</span></p>
              <span className="phone-trip-btn">Pesan Sekarang →</span>
            </div>
            <div className="phone-trip phone-trip-back">
              <p className="phone-trip-route">Kampus → Alun-Alun Madiun</p>
              <p className="phone-trip-svc">T-Bike · Ojek Motor</p>
              <p className="phone-trip-total">Total Rp19.360 <span>· jarak 5 km</span></p>
            </div>
          </div>
        </div>
      </section>

      <h2>Mau ke mana hari ini?</h2>
      <QuickOrder />

      {/* Kartu layanan dengan ikon pastel berbeda warna per layanan. */}
      <h2>Layanan Tinulung</h2>
      <p className="lead">Empat layanan untuk kebutuhan harianmu di Madiun Raya.</p>
      <div className="grid grid-2 svc-cards">
        {SERVICE_GROUPS.map((g) => {
          const services = groupServices(g.ids);
          const price = groupPrice(g);
          const variants = services.map((s) => s.variant).join(" · ");
          return (
            <div className="card svc-card" key={g.name}>
              <span className={`svc-icon ${g.tint}`}>{g.icon}</span>
              <h3>{g.name}</h3>
              <p className="svc-variant">{variants}</p>
              <p>{services[0].desc}</p>
              <p className="svc-price">
                {price == null ? "Segera" : <>Mulai {rupiah(price)} <small>· jarak 5 km</small></>}
              </p>
              {price == null ? (
                <span className="svc-link disabled">Segera</span>
              ) : (
                <Link className="svc-link" href="/pesan-cepat">Pesan Sekarang →</Link>
              )}
            </div>
          );
        })}
      </div>

      {/* Band statistik — hanya angka nyata, tidak ada yang dikarang. */}
      <div className="stat-band">
        <div><strong>6</strong><span>Daerah Karesidenan Madiun</span></div>
        <div><strong>4</strong><span>Layanan Tinulung</span></div>
        <div><strong>3</strong><span>Cara Bayar: Tunai, QRIS, Saldo</span></div>
      </div>

      {/* Cara Pesan — 3 langkah bernomor. */}
      <h2>Cara Pesan — Mudah dalam 3 Langkah</h2>
      <div className="steps how-steps">
        <div className="step"><div><h3>Pilih Layanan</h3><p>Pilih T-Bike, T-Car, T-Delivere, atau T-Food sesuai kebutuhanmu.</p></div></div>
        <div className="step"><div><h3>Tentukan Lokasi</h3><p>Isi titik jemput dan tujuan, lalu lihat total tarifnya langsung.</p></div></div>
        <div className="step"><div><h3>Konfirmasi &amp; Nikmati</h3><p>Konfirmasi pesananmu dan tunggu driver meluncur menjemputmu.</p></div></div>
      </div>

      <h2>Kenapa Tinulung</h2>
      <p className="lead">Dibuat untuk warga Madiun Raya</p>
      <div className="grid grid-3">
        <div className="card"><h3>100% Total tampil di depan</h3><p>Total tarif yang kamu lihat saat memesan adalah total yang kamu bayar — tampil langsung berdasarkan jarak, tanpa biaya tersembunyi di akhir.</p></div>
        <div className="card"><h3>6 daerah, fokus wilayah lokal</h3><p>Fokus di Karesidenan Madiun saja — jemput dan antar di titik-titik yang paling sering dipakai warga sini, dari stasiun sampai gang kampung.</p></div>
        <div className="card"><h3>Bayar sesuai caramu</h3><p>Tunai saat perjalanan selesai, QRIS dari e-wallet atau mobile banking apa pun, atau Saldo Bakulanku yang sama dengan akun tokomu.</p></div>
      </div>

      <div className="card" style={{ marginTop: "1.5rem" }}>
        <h3 style={{ marginTop: 0 }}>Pesan lewat dashboard pelanggan Tinulung</h3>
        <p>Pemesanan utama lewat dashboard pelanggan di ordertinulung.bakulanku.web.id — di sana kamu bisa masuk dengan akun Bakulanku × Tinulung yang sama, cek saldo, dan lihat riwayat pesananmu.</p>
        <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan di Dashboard →</a>
      </div>
    </>
  );
}
