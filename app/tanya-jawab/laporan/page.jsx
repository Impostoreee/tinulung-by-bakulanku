import Link from "next/link";
import ServiceIcon from "../../components/ServiceIcon";
import { CONTACT_EMAIL } from "../../lib/help-topics";

export const metadata = { title: "Laporan saya — Tinulung" };

// Halaman "Laporan saya" — keadaan kosong yang jujur. TIDAK ADA
// form pengiriman laporan dan TIDAK ADA backend laporan (tabel/API):
// sistem laporan sungguhan (form + simpan ke DB + daftar + admin)
// adalah langkah lanjutan bila Andrea memintanya.
export default function MyReportsPage() {
  return (
    <div className="hl-page">
      <div className="hl-head">
        <Link href="/tanya-jawab" className="hl-back" aria-label="Kembali ke Bantuan">
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="hl-title">Laporan saya</h1>
      </div>
      <div className="hl-report-empty">
        <p className="hl-empty-title">Belum ada laporan.</p>
        <p className="hl-empty-sub">
          Laporan yang kamu buat akan tampil di sini, beserta status penanganannya.
        </p>
        <a className="btn" href={`mailto:${CONTACT_EMAIL}`}>
          Hubungi kami
        </a>
      </div>
    </div>
  );
}
