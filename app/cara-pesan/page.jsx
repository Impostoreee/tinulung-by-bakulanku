import { DASHBOARD_URL } from "../lib/fares";
export const metadata = { title: "Cara Pesan | Tinulung" };
export default function CaraPesan() {
  return (
    <>
      <h1>Cara pesan, 5 langkah</h1>
      <p className="lead">Dari dashboard sampai perjalanan selesai.</p>
      {/* Daftar 5 langkah ala Gojek: buka aplikasi, ketik tujuan,
          konfirmasi jemput, pilih bayar, driver datang. Wording sama
          dengan pratinjau gaya Gojek; daftar bernomor dengan garis
          putus-putus antar langkah. */}
      <div className="steps steps-five steps-numbered">
        <div className="step"><div><h3 style={{ margin: 0 }}>Buka Tinulung, ketik tujuanmu.</h3><p>Pilih T-Bike, T-Car, T-Delivere, atau T-Food sesuai kebutuhanmu.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Konfirmasi titik jemput di peta.</h3><p>Pastikan titik jemputmu sudah benar, lalu tambah catatan bila perlu.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Pilih layanan — tarifnya sudah tampil, tidak ada kejutan.</h3><p>Total tarif tampil langsung berdasarkan jarak, tanpa biaya tersembunyi di akhir.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Pilih cara bayar: Saldo Bakulanku, QRIS, atau tunai.</h3><p>Saldo Bakulanku, Tunai, atau QRIS, total tarif tampil langsung sebelum order dikirim.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Tinulung carikan driver terdekat. Tinggal berangkat.</h3><p>Kamu menerima nama, kendaraan &amp; plat, dan perkiraan waktu tiba. Bayar sesuai metode yang kamu pilih.</p></div></div>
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
