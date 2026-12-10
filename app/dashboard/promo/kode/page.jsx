"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession } from "../../../lib/dashboard";
import ServiceIcon from "../../../components/ServiceIcon";
import { useLanguage } from "../../../components/LanguageProvider";

// Halaman "Punya kode promo?" — pola halaman kode promo aplikasi
// ojek referensi (tombol kembali bundar + ilustrasi tiket + judul
// + kolom input garis bawah + tombol "VALIDASI KODEMU" di bawah),
// identitas biru Tinulung, tanpa aset/merek aplikasi lain
// (ilustrasi tiket digambar sendiri sebagai SVG, bukan ilustrasi
// tangan memegang tiket dari aplikasi referensi).
//
// JUJUR SOAL VALIDASI: Tinulung BELUM PUNYA satu pun kode promo
// (10 Des 2026) — tidak ada kode di DB, tidak ada tabel promo.
// Karena itu kode apa pun yang dimasukkan TIDAK berlaku dan selalu
// menampilkan pesan "Kodenya gak berlaku. Pastiin kamu ketik kode
// yang benar, ya." — keadaan ini jujur, bukan validasi pura-pura.
// Tidak ada kode promo yang dibuat di sini. Bila Andrea memutuskan
// kode promo pertama, validasi ini yang diganti ke API sungguhan.

export default function DashboardPromoKode() {
  const { t } = useLanguage();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!getSession()) {
      router.replace("/dashboard/masuk");
    }
  }, [router]);

  function validate() {
    if (!code.trim()) return;
    // Belum ada kode promo Tinulung yang berlaku.
    setError(true);
  }

  return (
    <div className="pr-code-page">
      <Link href="/dashboard/promo" className="pr-code-back" aria-label={t("dash.promocode.back")}>
        <ServiceIcon name="back" size={24} />
      </Link>

      {/* Ilustrasi tiket buatan sendiri: dua tiket bertumpuk dengan
          tanda % — bukan ilustrasi aplikasi lain. */}
      <svg className="pr-code-art" width="120" height="104" viewBox="0 0 120 104" aria-hidden="true">
        <g transform="rotate(-10 60 46)">
          <rect x="22" y="20" width="72" height="48" rx="9" fill="#eaf3ff" stroke="#1b9bff" strokeWidth="2.5" />
          <circle cx="22" cy="44" r="6" fill="#f4f7fd" />
          <circle cx="94" cy="44" r="6" fill="#f4f7fd" />
          <text x="58" y="51" textAnchor="middle" fontSize="19" fontWeight="800" fill="#274ba7">%</text>
        </g>
        <g transform="rotate(8 62 66)">
          <rect x="28" y="44" width="72" height="48" rx="9" fill="#274ba7" />
          <circle cx="28" cy="68" r="6" fill="#f4f7fd" />
          <circle cx="100" cy="68" r="6" fill="#f4f7fd" />
          <text x="64" y="75" textAnchor="middle" fontSize="19" fontWeight="800" fill="#ffffff">%</text>
        </g>
      </svg>

      <h1 className="pr-code-title">{t("dash.promocode.title")}</h1>
      <p className="pr-code-sub">{t("dash.promocode.sub")}</p>

      <div className="pr-code-field">
        <input
          className="pr-code-input"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            setError(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") validate();
          }}
          aria-label={t("dash.promocode.inputLabel")}
          autoCapitalize="characters"
          autoComplete="off"
          autoFocus
        />
        {code && (
          <button
            type="button"
            className="pr-code-clear"
            aria-label={t("dash.promocode.clear")}
            onClick={() => {
              setCode("");
              setError(false);
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        )}
      </div>
      {error && (
        <p className="pr-code-error" role="alert">
          {t("dash.promocode.error")}
        </p>
      )}

      <button
        type="button"
        className="btn pr-code-submit"
        disabled={!code.trim()}
        onClick={validate}
      >
        {t("dash.promocode.validate")}
      </button>
    </div>
  );
}
