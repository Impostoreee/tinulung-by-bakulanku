import Link from "next/link";
import QuickOrder from "../components/QuickOrder";
import { SERVICES, totalFare, rupiah, DASHBOARD_URL } from "../lib/fares";

export const metadata = { title: "Beranda — Tinulung" };

export default function Beranda() {
  return (
    <>
      <div className="hero">
        <h1>Ojek lokal Madiun Raya — semua layanan tersedia</h1>
        <p className="lead">Tinulung — ojek motor, Mobil Hemat, Mobil XL &amp; delivery untuk Madiun, Magetan, Ngawi, Ponorogo, dan Pacitan. Cek ketersediaan layanannya di bawah, lalu pesan cepat dalam hitungan detik.</p>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "1rem" }}>
          <Link className="btn" href="/pesan-cepat">Pesan Cepat →</Link>
          <Link className="btn" href="/layanan" style={{ background: "rgba(255,255,255,0.2)", color: "#fff", boxShadow: "none" }}>Lihat Layanan</Link>
        </div>
      </div>

      <h2>Mau ke mana hari ini?</h2>
      <QuickOrder />

      <h2>Kenapa Tinulung</h2>
      <p className="lead">Dibuat untuk warga Madiun Raya</p>
      <div className="grid grid-3">
        <div className="card"><h3>100% Total tampil di depan</h3><p>Total tarif yang kamu lihat saat memesan adalah total yang kamu bayar — tampil langsung berdasarkan jarak, tanpa biaya tersembunyi di akhir.</p></div>
        <div className="card"><h3>20% lebih hemat dari patokan</h3><p>Tarif Tinulung ditetapkan 80% dari patokan ojek online besar, dan delivery lebih murah lagi dari tarif penumpangnya. Totalnya tampil langsung saat kamu memesan.</p></div>
        <div className="card"><h3>6 daerah, fokus wilayah lokal</h3><p>Fokus di Karesidenan Madiun saja — jemput dan antar di titik-titik yang paling sering dipakai warga sini, dari stasiun sampai gang kampung.</p></div>
        <div className="card"><h3>💵 Tunai</h3><p>Bayar langsung saat perjalanan selesai. Paling simpel untuk order mendadak.</p></div>
        <div className="card"><h3>▦ QRIS</h3><p>Scan QR, bisa dari e-wallet dan mobile banking apa pun. Pembayaranmu tercatat otomatis di sistem.</p></div>
        <div className="card"><h3>✦ Saldo Bakulanku</h3><p>Pakai saldo yang sama dengan akun tokomu di bakulanku.web.id. Tidak perlu uang pas, riwayat perjalanan tercatat di akunmu.</p></div>
      </div>

      <div className="card" style={{ marginTop: "1.5rem" }}>
        <h3 style={{ marginTop: 0 }}>Pesan lewat dashboard pelanggan Tinulung</h3>
        <p>Pemesanan utama lewat dashboard pelanggan di ordertinulung.bakulanku.web.id — di sana kamu bisa masuk dengan akun Bakulanku × Tinulung yang sama, cek saldo, dan lihat riwayat pesananmu.</p>
        <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan di Dashboard →</a>
      </div>
    </>
  );
}
