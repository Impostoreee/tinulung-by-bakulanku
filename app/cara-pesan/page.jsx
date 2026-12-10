import { DASHBOARD_URL } from "../lib/fares";
export const metadata = { title: "Cara Pesan | Tinulung" };
export default function CaraPesan() {
  return (
    <>
      <h1>Cara Pesan</h1>
      <p className="lead">Dari dashboard sampai perjalanan selesai.</p>
      {/* Daftar 5 langkah ala Gojek: buka aplikasi, ketik tujuan,
          konfirmasi jemput, pilih bayar, driver datang. */}
      <div className="steps steps-five">
        <div className="step"><div><h3 style={{ margin: 0 }}>Buka Tinulung dan pilih layanan</h3><p>Pilih T-Bike, T-Car, T-Delivere, atau T-Food sesuai kebutuhanmu.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Ketik tujuan atau pilih di peta</h3><p>Isi alamat tujuan, atau ketuk titiknya langsung di peta.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Konfirmasi titik jemput</h3><p>Pastikan titik jemputmu sudah benar, lalu tambah catatan bila perlu.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Pilih cara bayar dan lihat totalnya</h3><p>Saldo Bakulanku, Tunai, atau QRIS, total tarif tampil langsung sebelum order dikirim.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Driver meluncur menjemputmu</h3><p>Kamu menerima nama, kendaraan &amp; plat, dan perkiraan waktu tiba. Bayar sesuai metode yang kamu pilih.</p></div></div>
      </div>
      <div style={{ marginTop: "1.5rem" }}><a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan Sekarang</a></div>
      <h2>Metode bayar</h2>
      <div className="grid grid-3">
        <div className="card"><h3>Tunai</h3><p>Bayar langsung saat perjalanan selesai.</p></div>
        <div className="card"><h3>QRIS</h3><p>Scan QR dari e-wallet dan mobile banking apa pun.</p></div>
        <div className="card"><h3>Saldo Bakulanku</h3><p>Saldo yang sama dengan akun tokomu di bakulanku.web.id.</p></div>
      </div>
    </>
  );
}
