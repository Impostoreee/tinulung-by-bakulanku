import Link from "next/link";

// Landing gabung driver Tinulung — Karesidenan Madiun.
// Syarat dokumen: KTP + SIM + STNK + foto kendaraan (wajib),
// SKCK OPSIONAL (ditulis jelas opsional). Tanpa angka pendapatan,
// tanpa jumlah driver, tanpa janji palsu.
export default function DriverLanding() {
  const syarat = [
    { doc: "KTP", note: "Kartu Tanda Penduduk yang masih berlaku." },
    { doc: "SIM", note: "SIM C untuk motor, SIM A untuk mobil, masih berlaku." },
    { doc: "STNK", note: "STNK kendaraan yang dipakai narik, masih berlaku." },
    { doc: "Foto kendaraan", note: "Foto kendaraan tampak depan + plat nomor terbaca." },
    { doc: "SKCK", note: "Opsional — boleh dilampirkan bila ada, tidak wajib.", optional: true },
  ];
  return (
    <>
      <div className="hero">
        <h1>Jadi Driver Tinulung</h1>
        <p>Narik di Karesidenan Madiun — Kota Madiun, Kab. Madiun, Magetan, Ngawi, Ponorogo, dan Pacitan. Daftar online, verifikasi dokumen, lalu atur sendiri kapan ONLINE.</p>
        <div className="hero-ctas">
          <Link href="/driver/daftar" className="btn">Daftar jadi driver</Link>
          <Link href="/driver/masuk" className="btn btn-ghost" style={{ background: "transparent", color: "#fff", borderColor: "#fff" }}>Masuk driver</Link>
          <Link href="/driver/dashboard" className="btn btn-ghost" style={{ background: "transparent", color: "#fff", borderColor: "#fff" }}>Dashboard driver</Link>
        </div>
      </div>

      <h2>Syarat dokumen</h2>
      <div className="grid grid-2">
        {syarat.map((s) => (
          <div className="card" key={s.doc}>
            <h3>{s.doc} {s.optional && <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>Opsional</span>}</h3>
            <p>{s.note}</p>
          </div>
        ))}
      </div>

      <h2>Cara bergabung</h2>
      <div className="steps">
        <div className="step"><div><h3>Isi formulir pendaftaran</h3><p>Nama, nomor HP, email, dan data kendaraan (jenis, merk, plat).</p></div></div>
        <div className="step"><div><h3>Unggah dokumen</h3><p>KTP, SIM, STNK, dan foto kendaraan. SKCK boleh menyusul — opsional.</p></div></div>
        <div className="step"><div><h3>Menunggu verifikasi admin</h3><p>Admin memeriksa tiap dokumen. Status tiap dokumen bisa dicek di halaman Dokumen.</p></div></div>
        <div className="step"><div><h3>Nyalakan ONLINE dan mulai narik</h3><p>Setelah semua dokumen wajib disetujui, aktifkan status ONLINE di dashboard driver.</p></div></div>
      </div>

      <div className="card" style={{ marginTop: "1.5rem" }}>
        <h3 style={{ marginTop: 0 }}>Yang perlu diketahui</h3>
        <p>Pendapatan driver dihitung dari setiap perjalanan yang diselesaikan dan tercatat di ledger — rinciannya hanya bisa dilihat di dashboard driver setelah masuk, bukan di halaman publik. Pembayaran tunai dan non-tunai mengikuti cara bayar yang dipilih penumpang.</p>
        <Link href="/driver/daftar" className="btn">Daftar sekarang</Link>
      </div>
    </>
  );
}
