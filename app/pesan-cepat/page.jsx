import QuickOrder from "../components/QuickOrder";
export const metadata = { title: "Pesan Cepat — Tinulung" };
export default function PesanCepat() {
  return (
    <>
      <h1>Pesan Cepat</h1>
      <p className="lead">Pilih titik jemput dan tujuan di peta — layanan dan total tarif baru muncul setelah tujuan dipilih.</p>
      <QuickOrder />
      <p>Peta memakai OpenStreetMap — gratis, tanpa kartu. Ketik titik jemput dan tujuan, pilih alamat dari saran yang muncul, peta dan jarak rutenya tampil otomatis, dan total tarif langsung terhitung.</p>
    </>
  );
}
