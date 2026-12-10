import Link from "next/link";
import HeroScene from "../components/HeroScene";
import ServiceIcon from "../components/ServiceIcon";
import { DASHBOARD_URL } from "../lib/fares";

export const metadata = { title: "Beranda | Tinulung" };

// Ubin layanan "Mau pakai yang mana?" seperti di pratinjau gaya Gojek:
// ikon bulat biru muda + nama; T-Food ber-badge "Segera" dan tidak
// bisa diklik. Tarif tidak tampil di ubin ini — total tarif tampil
// di menu Pesan setelah layanan dipilih.
// Tiap ubin mengarah ke /pesan-cepat dengan param ?service=<id>:
// QuickOrder memakai id itu sebagai layanan awal (kelompok layanannya
// di sisi QuickOrder). T-Food (service: null) tidak bisa diklik.
const SERVICE_TILES = [
  { name: "T-Bike", icon: "motor", service: "motor", comingSoon: false },
  { name: "T-Car", icon: "car", service: "hemat", comingSoon: false },
  { name: "T-Delivere", icon: "box", service: "dmotor", comingSoon: false },
  { name: "T-Mart", icon: "home", service: "tmart", comingSoon: false },
  { name: "T-Shop", icon: "tag", service: "tshop", comingSoon: false },
  { name: "T-Food", icon: "food", service: null, comingSoon: true },
];

// Langkah cara pesan — 4 langkah, sesuai alur wizard /pesan-cepat.
const STEPS = [
  "Ketuk ubin layanan, lalu isi titik jemput dan tujuan.",
  "Pilih untuk siapa dan kapan dijemput.",
  "Pilih layanan — tarif totalnya langsung tampil.",
  "Pilih cara bayar, lalu pesan. Tinulung carikan driver terdekat.",
];

export default function Beranda() {
  return (
    <>
      {/* Hero ala Gojek: ilustrasi SVG di belakang + kartu biru
          translusen berisi headline besar dan tombol pill putih. */}
      <section className="hero-gojek">
        <HeroScene />
        <div className="hero-gojek-inner">
          <div className="hero-gojek-card blue">
            <h1>Ke mana aja, ada Tinulung yang antar.</h1>
            <p className="lead">
              Motor, mobil, kirim paket, sampai belanja — se-Karesidenan Madiun,
              tarif jelas dari awal.
            </p>
            <div className="hero-ctas">
              <Link className="btn btn-light" href="/pesan-cepat">Pesan sekarang</Link>
            </div>
          </div>
        </div>
      </section>

      {/* Ubin layanan seperti di pratinjau "Mau pakai yang mana?". */}
      <h2>Mau pakai yang mana?</h2>
      <div className="svc-tiles">
        {SERVICE_TILES.map((t) => (
          t.comingSoon ? (
            <div className="svc-tile disabled" key={t.name} aria-disabled="true">
              <span className="svc-tile-badge"><span className="badge-soon">Segera</span></span>
              <span className="svc-tile-icon"><ServiceIcon name={t.icon} size={34} /></span>
              <span className="svc-tile-name">{t.name}</span>
            </div>
          ) : (
            <Link className="svc-tile" key={t.name} href={`/pesan-cepat?service=${t.service}`} aria-label={`Pesan ${t.name}`}>
              <span className="svc-tile-badge" aria-hidden="true" />
              <span className="svc-tile-icon"><ServiceIcon name={t.icon} size={34} /></span>
              <span className="svc-tile-name">{t.name}</span>
            </Link>
          )
        ))}
      </div>

      {/* Form pesan ("Mau ke mana hari ini?") DIHAPUS dari Beranda
          (Andrea, 10 Des 2026 14:37 WIB): halaman depan terlalu panjang
          — pilihan layanan, tarif, dan pemesanan hanya di halaman Pesan
          Cepat / Form Pemesanan / dashboard. Pelanggan masuk lewat
          tombol "Pesan sekarang" di hero atau ubin layanan di atas. */}
      {/* Cara Pesan ala Gojek: daftar 4 langkah bernomor dengan garis
          putus-putus antar langkah — sesuai alur wizard 4 langkah. */}
      <h2>Cara pesan, 4 langkah</h2>
      <div className="steps steps-four steps-numbered">
        {STEPS.map((s) => (
          <div className="step" key={s}><div><h3>{s}</h3></div></div>
        ))}
      </div>

      {/* Band statistik: hanya angka nyata, tidak ada yang dikarang. */}
      <div className="stat-band">
        <div><strong>6</strong><span>Daerah Karesidenan Madiun</span></div>
        <div><strong>6</strong><span>Layanan Tinulung</span></div>
        <div><strong>3</strong><span>Cara Bayar: Tunai, QRIS, Saldo</span></div>
      </div>

      <h2>Kenapa Tinulung</h2>
      <p className="lead">Dibuat untuk warga Madiun Raya</p>
      <div className="grid grid-3">
        <div className="card"><h3>100% Total tampil di depan</h3><p>Total tarif yang kamu lihat saat memesan adalah total yang kamu bayar, tampil langsung berdasarkan jarak, tanpa biaya tersembunyi di akhir.</p></div>
        <div className="card"><h3>6 daerah, fokus wilayah lokal</h3><p>Fokus di Karesidenan Madiun saja: jemput dan antar di titik-titik yang paling sering dipakai warga sini, dari stasiun sampai gang kampung.</p></div>
        <div className="card"><h3>Bayar sesuai caramu</h3><p>Tunai saat perjalanan selesai, QRIS dari e-wallet atau mobile banking apa pun, atau Saldo Bakulanku yang sama dengan akun tokomu.</p></div>
      </div>

      <div className="card" style={{ marginTop: "1.5rem" }}>
        <h3 style={{ marginTop: 0 }}>Pesan lewat dashboard pelanggan Tinulung</h3>
        <p>Pemesanan utama lewat dashboard pelanggan di ordertinulung.bakulanku.web.id, di sana kamu bisa masuk dengan akun Bakulanku × Tinulung yang sama, cek saldo, dan lihat riwayat pesananmu.</p>
        <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan di Dashboard</a>
      </div>
    </>
  );
}
