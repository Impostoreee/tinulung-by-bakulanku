import QuickOrder from "../components/QuickOrder";
export const metadata = { title: "Pesan Cepat — Tinulung" };
export default function PesanCepat() {
  return (
    <>
      <h1>Pesan Cepat</h1>
      <p className="lead">Semua layanan tersedia — pilih layanan dan jaraknya, total tarif langsung muncul di bawah.</p>
      <QuickOrder />
      <p>Peta memakai Google Maps. Isi titik jemput dan tujuan di atas — peta rute akan mengikuti alamatmu. Ketuk tombol di bawah untuk membuka rute lengkap dan jarak tempuhnya di aplikasi Google Maps.</p>
    </>
  );
}
