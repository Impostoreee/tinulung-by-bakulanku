import Link from "next/link";
import ServiceIcon from "../../components/ServiceIcon";
import { getServerLang } from "../../lib/i18n/server";
import { t } from "../../lib/i18n/index";

// Halaman Chat minimal (10 Des 2026): halaman Chat lengkap (model
// "Social" Gojek: chip Semua chat/Driver/Grup + daftar percakapan +
// tombol +) adalah PEKERJAAN LANJUTAN — untuk sekarang hanya keadaan
// kosong yang jujur, tanpa percakapan palsu dan tanpa badge belum
// dibaca. Chat yang sudah ada tidak berubah: chat per-order tetap
// di detail order (Aktivitas) lewat OrderChat + API
// /api/tinulung/orders/[id]/chat. Tidak ada endpoint daftar
// percakapan, jadi tidak ada hitungan belum dibaca yang bisa
// ditampilkan dengan jujur di menu bawah.
export default async function DashboardChat() {
  const lang = await getServerLang();
  return (
    <div className="act-page">
      <div className="act-head">
        <Link href="/beranda" className="act-back" aria-label={t(lang, "dash.chat.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="act-title">{t(lang, "dash.chat.title")}</h1>
      </div>
      <p className="act-empty">{t(lang, "dash.chat.empty1")}</p>
      <p className="act-empty">{t(lang, "dash.chat.empty2")}</p>
      <Link className="btn" href="/dashboard/aktivitas">{t(lang, "dash.chat.viewActivity")}</Link>
    </div>
  );
}
