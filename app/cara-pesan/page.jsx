import { DASHBOARD_URL } from "../lib/fares";
export const metadata = { title: "Cara Pesan — Tinulung" };
export default function CaraPesan() {
  return (
    <>
      <h1>Cara Pesan</h1>
      <p className="lead">Dari dashboard sampai perjalanan selesai.</p>
      <div className="steps">
        <div className="step"><div><h3 style={{ margin: 0 }}>Buka dashboard pelanggan</h3><p>Ketuk tombol Pesan — kamu langsung diarahkan ke dashboard di ordertinulung.bakulanku.web.id.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Pilih layanan &amp; tujuan</h3><p>Di dashboard, isi titik jemput dan tujuan di peta, lalu pilih layanannya. Total tarif langsung muncul sebelum order dikirim.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Perjalanan dimulai</h3><p>Kamu menerima nama, kendaraan &amp; plat, dan perkiraan waktu tiba. Bayar sesuai metode yang kamu pilih.</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>Sampai tujuan</h3><p>Perjalanan selesai. Untuk tunai, bayar langsung; QRIS dan Saldo tercatat otomatis di sistem.</p></div></div>
      </div>
      <div style={{ marginTop: "1.5rem" }}><a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan Sekarang →</a></div>
      <h2>Metode bayar</h2>
      <div className="grid grid-3">
        <div className="card"><h3>Tunai</h3><p>Bayar langsung saat perjalanan selesai.</p></div>
        <div className="card"><h3>QRIS</h3><p>Scan QR dari e-wallet dan mobile banking apa pun.</p></div>
        <div className="card"><h3>Saldo Bakulanku</h3><p>Saldo yang sama dengan akun tokomu di bakulanku.web.id.</p></div>
      </div>
    </>
  );
}
