import Link from "next/link";
import ServiceIcon from "../../components/ServiceIcon";

// Halaman Chat minimal (10 Des 2026): halaman Chat lengkap (model
// "Social" Gojek: chip Semua chat/Driver/Grup + daftar percakapan +
// tombol +) adalah PEKERJAAN LANJUTAN — untuk sekarang hanya keadaan
// kosong yang jujur, tanpa percakapan palsu dan tanpa badge belum
// dibaca. Chat yang sudah ada tidak berubah: chat per-order tetap
// di detail order (Aktivitas) lewat OrderChat + API
// /api/tinulung/orders/[id]/chat. Tidak ada endpoint daftar
// percakapan, jadi tidak ada hitungan belum dibaca yang bisa
// ditampilkan dengan jujur di menu bawah.
export default function DashboardChat() {
  return (
    <div className="act-page">
      <div className="act-head">
        <Link href="/beranda" className="act-back" aria-label="Kembali ke Beranda">
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="act-title">Chat</h1>
      </div>
      <p className="act-empty">Chat segera hadir — daftar percakapan dengan driver akan tampil di sini.</p>
      <p className="act-empty">Selama perjalanan aktif, kamu tetap bisa chat dengan driver dari detail order di Aktivitas.</p>
      <Link className="btn" href="/dashboard/aktivitas">Lihat Aktivitas</Link>
    </div>
  );
}
