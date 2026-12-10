import QuickOrder from "../components/QuickOrder";
export const metadata = { title: "Pesan Cepat — Tinulung" };
export default function PesanCepat() {
  return (
    <>
      <h1>Pesan Cepat</h1>
      <p className="lead">Layanan dan total tarif contoh (jarak 5 km) sudah tampil di bawah. Isi jemput dan tujuan untuk tarif pasti dari jarak sebenarnya.</p>
      <QuickOrder />
      <p>Peta memakai OpenStreetMap — gratis, tanpa kartu. Ketik titik jemput dan tujuan, pilih alamat dari saran yang muncul, peta dan jarak rutenya tampil otomatis, dan total tarif langsung terhitung.</p>
    </>
  );
}
