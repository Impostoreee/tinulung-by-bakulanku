import Link from "next/link";
import BerandaHome from "../components/BerandaHome";
import { PROMOS } from "../lib/promos";

export const metadata = { title: "Beranda | Tinulung" };

// Langkah cara pesan — 4 langkah, sesuai alur wizard /pesan-cepat.
const STEPS = [
  "Ketuk ubin layanan, lalu isi titik jemput dan tujuan.",
  "Pilih untuk siapa dan kapan dijemput.",
  "Pilih layanan — tarif totalnya langsung tampil.",
  "Pilih cara bayar, lalu pesan. Tinulung carikan driver terdekat.",
];

// Beranda gaya screenshot Andrea (10 Des 2026 17:34 WIB) — yang
// ditiru hanya TATA LETAK & ALURNYA, warna tetap biru Bakulanku.
// Bagian interaktif (kolom pencarian, sheet "Lainnya", kartu Saldo)
// hidup di BerandaHome (client component); halaman ini tetap server
// component (metadata) dan me-render bagian statis di bawahnya.
// Hero SVG lama (HeroScene) TIDAK dipakai lagi di Beranda; file-nya
// dibiarkan (tidak dipakai tempat lain per 10 Des 2026, tapi tidak
// dihapus). Kartu lama "Pesan lewat dashboard pelanggan Tinulung"
// DIHAPUS (10 Des 2026): menduplikasi tema kartu Saldo/dashboard
// baru di atas. Ubin layanan lama 6 kartu diganti baris 3 ubin +
// kartu baris kedua 5 ikon di BerandaHome.
export default function Beranda() {
  return (
    <>
      <BerandaHome />

      {/* Promo buatmu — urutan Beranda ala video referensi Gojek
          (10 Des 2026): pencarian -> layanan -> saldo -> promo /
          rekomendasi. Hanya 2 voucher ASLI Tinulung (PROMOS);
          tanpa promo karangan. Angka "maks Rp7.000" tidak tampil
          di kartu (hanya ada di S&K voucher 2 di /dashboard/promo). */}
      <div className="hm-promo-head">
        <h2>Promo buatmu</h2>
        <Link href="/dashboard/promo">Lihat semua</Link>
      </div>
      <div className="hm-promo-grid">
        {PROMOS.map((p) => (
          <Link key={p.id} href="/dashboard/promo" className="hm-promo-card">
            <div className="hm-promo-banner">
              {p.bannerTitle}
              {p.badge ? <small>{p.badge}</small> : null}
            </div>
            <div className="hm-promo-body">
              <strong>{p.serviceLabel}</strong> · {p.validity}
            </div>
          </Link>
        ))}
      </div>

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
    </>
  );
}
