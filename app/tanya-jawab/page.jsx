export const metadata = { title: "Tanya Jawab — Tinulung" };
const FAQS = [
  { q: "Bagaimana tarif dihitung?", a: "Total tarif dihitung dari jarak perjalanan dan tampil langsung di menu pemesanan sebelum order dikirim — tidak perlu menghitung sendiri. Contoh totalnya: T-Bike (Ojek Motor) 5 km Rp19.360, T-Car Mobil Hemat 5 km Rp42.240. Tidak ada surge price." },
  { q: "Kenapa tarifnya disebut 80% dari Nujek?", a: "Patokan tarif ojek online besar dipakai sebagai pembanding, lalu Tinulung mengambil 80%-nya saja — jadi total yang kamu bayar 20% lebih hemat, dan totalnya langsung terlihat di menu pemesanan." },
  { q: "Apa bedanya varian T-Car Hemat dan XL?", a: "T-Car Hemat untuk maks. 4 penumpang dengan mobil standar. T-Car XL kabinnya lebih lega, maks. 6 penumpang dan bagasi lebih besar. Contoh total T-Car XL: 5 km Rp50.688, 10 km Rp87.648 — total untuk jarakmu tampil langsung saat pemesanan." },
  { q: "Berapa tarif T-Delivere?", a: "T-Delivere lebih murah dari tarif penumpang untuk jarak yang sama. Contoh totalnya: T-Delivere Delivery Motor 5 km Rp13.552 dan 10 km Rp22.792; T-Delivere Delivery Mobil 5 km Rp31.680 dan 10 km Rp54.780. Untuk beli/belanja, harga barang dibayar terpisah sesuai struk." },
  { q: "Apa itu T-Food?", a: "T-Food adalah layanan pemesanan makanan Tinulung — pesan dari warung, resto, dan kafe di Karesidenan Madiun, diantar ke alamatmu. Layanan ini segera hadir, tarifnya menyusul." },
  { q: "Berapa perkiraan jarak perjalanan saya?", a: "Jarak dihitung otomatis dari rute jalan (OpenStreetMap) begitu kamu memilih alamat jemput dan tujuan dari saran yang muncul — total tarif langsung terhitung dari jarak itu. Kalau jarak otomatis belum tersedia, isi jarak manual terdekat — admin akan mengonfirmasi jarak dan total final sebelum perjalanan dimulai." },
  { q: "Peta apa yang dipakai website ini?", a: "Peta OpenStreetMap — gratis, tanpa kartu dan tanpa API key. Peta di Beranda, Pesan Cepat, Form Pemesanan, dan dashboard memakai OpenStreetMap, dan tombol “Buka Rute di OpenStreetMap” membuka rute berkendara dari titik jemput ke tujuanmu." },
  { q: "Metode bayar apa saja yang diterima?", a: "Tunai, QRIS (semua e-wallet & mobile banking), dan Saldo Bakulanku — saldo yang sama dengan akun tokomu di bakulanku.web.id." },
  { q: "Kapan bisa pesan lewat WhatsApp?", a: "Pemesanan utama lewat dashboard pelanggan di ordertinulung.bakulanku.web.id — tombol Pesan di halaman ini mengarah ke sana. Form web ini juga bisa dipakai untuk menyusun ringkasan pesanan sekarang. Nomor WhatsApp admin sedang disiapkan dan akan diumumkan di halaman ini — setelah itu tombol “Kirim via WhatsApp” aktif dan ringkasan pesananmu terkirim langsung tanpa mengetik ulang." },
];
export default function Faq() {
  return (
    <>
      <h1>Tanya Jawab</h1>
      <p className="lead">Sering ditanyakan.</p>
      <div className="faq">{FAQS.map((f) => (<details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>))}</div>
    </>
  );
}
