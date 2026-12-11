"use client";
import Link from "next/link";
import ServiceIcon from "../../components/ServiceIcon";
import { useLanguage } from "../../components/LanguageProvider";
import { useTheme } from "../../components/ThemeProvider";

// Halaman Pengaturan pelanggan (Kelompok E, 11 Des 2026) — pola
// daftar pratinjau aplikasi: kepala putih (kembali + judul), lalu
// kelompok baris ubin pastel + centang pada pilihan aktif.
// Isi hanya dua pengaturan yang memang ada mekanismenya:
// Tema Terang/Malam dan Bahasa Indonesia/English. Keduanya memakai
// provider yang sudah ada (useTheme/useLanguage — localStorage +
// cookie tinulung-theme/tinulung-lang), TIDAK ada mekanisme baru.
// Baris Bahasa/Tema lama di Profil diganti satu tautan ke sini
// supaya sama seperti pratinjau (satu pintu Pengaturan).
// Rute /dashboard/pengaturan tidak ada di daftar publik
// middleware.js, jadi otomatis tergerbangi login seperti halaman
// dashboard lain; halaman ini tidak memuat data akun apa pun.
// Kunci i18n baru yang dibutuhkan (koordinator memasang di
// dashboard.js): dash.settings.title, dash.settings.sub.

function OptionRow({ icon, tone, label, active, onClick }) {
  return (
    <button
      type="button"
      className={`ui-row up-setting-row${active ? " ui-row--selected" : ""}`}
      aria-pressed={active}
      onClick={onClick}
    >
      <span className={`ui-tile ui-tile--${tone}`} aria-hidden="true">
        <ServiceIcon name={icon} size={22} />
      </span>
      <span className="ui-row-main">
        <span className="ui-row-title">{label}</span>
      </span>
      {active ? (
        <span className="up-check" aria-hidden="true">
          <ServiceIcon name="check" size={16} />
        </span>
      ) : null}
    </button>
  );
}

function Section({ title, children }) {
  return (
    <section className="up-section">
      <h2 className="ui-section-title">{title}</h2>
      <div className="ui-card ui-card--flush">
        <div className="ui-list">{children}</div>
      </div>
    </section>
  );
}

export default function DashboardPengaturan() {
  const { lang, setLang, t } = useLanguage();
  const { theme, setTheme } = useTheme();

  return (
    <div className="act-page">
      <div className="act-head">
        <Link href="/dashboard/profil" className="act-back" aria-label={t("dash.common.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="act-title ui-screen-title">{t("dash.settings.title")}</h1>
      </div>

      <Section title={t("dash.profile.theme")}>
        <OptionRow
          icon="sun"
          tone="yellow"
          label={t("dash.theme.light")}
          active={theme === "light"}
          onClick={() => setTheme("light")}
        />
        <OptionRow
          icon="moon"
          tone="gray"
          label={t("dash.theme.dark")}
          active={theme === "dark"}
          onClick={() => setTheme("dark")}
        />
      </Section>

      <Section title={t("dash.common.language")}>
        <OptionRow
          icon="languages"
          tone="violet"
          label={t("dash.common.indonesian")}
          active={lang === "id"}
          onClick={() => setLang("id")}
        />
        <OptionRow
          icon="languages"
          tone="sky"
          label={t("dash.common.english")}
          active={lang === "en"}
          onClick={() => setLang("en")}
        />
      </Section>
    </div>
  );
}
