import QuickOrder from "../components/QuickOrder";
export const metadata = { title: "Pesan Cepat — Tinulung" };

// Id layanan yang boleh diterima dari ?service= — sesuai pemetaan ubin
// Beranda (SERVICE_TILES). Nilai lain (mis. "tfood", string kosong,
// atau param tidak dikenal) jatuh ke null: QuickOrder menampilkan semua
// layanan seperti biasa, default Hemat.
const VALID_SERVICES = new Set(["motor", "hemat", "dmotor", "tmart", "tshop"]);

export default async function PesanCepat({ searchParams }) {
  const sp = await searchParams;
  const service = sp?.service;
  const initialService = VALID_SERVICES.has(service) ? service : null;
  return (
    <>
      <h1>Pesan Cepat</h1>
      <p className="lead">Pemesanan bertahap: isi lokasi jemput dan tujuan, pilih untuk siapa, tentukan kapan dijemput, lalu pilih layanan — total tarif tampil di bawah setelah tujuan diisi.</p>
      <QuickOrder initialService={initialService} />
      <p>Peta memakai OpenStreetMap — gratis, tanpa kartu. Ketik titik jemput dan tujuan, pilih alamat dari saran yang muncul, peta dan jarak rutenya tampil otomatis, dan total tarif langsung terhitung.</p>
    </>
  );
}
