"use client";

import { useRouter } from "next/navigation";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";

// Kepala halaman info publik (Layanan, Kalkulator Tarif, Wilayah
// Layanan, Cara Pesan) — pola halaman dalam aplikasi: chip panah
// kembali 44px + judul, tanpa header logo Tinulung (Andrea
// 11 Des 2026 19:15 WIB: halaman dari Profil > Layanan/Lainnya
// masih berheader lama). Kembali memakai riwayat browser supaya
// pelanggan balik ke Profil/Beranda asal; bila halaman dibuka
// langsung dari luar (tanpa riwayat), jatuh ke /beranda — tidak
// ada halaman buntu. Tamu tetap melihat header ramping publik
// dari AppShell di atas kepala ini (jalan Masuk/Daftar tetap ada).
export default function PublicPageHead({ title }) {
  const router = useRouter();
  const { t } = useLanguage();
  function goBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/beranda");
    }
  }
  return (
    <div className="pub-head">
      <button
        type="button"
        className="pub-back"
        aria-label={t("dash.common.back")}
        onClick={goBack}
      >
        <ServiceIcon name="back" size={24} />
      </button>
      <h1 className="pub-title ui-screen-title">{title}</h1>
    </div>
  );
}
