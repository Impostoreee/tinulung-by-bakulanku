"use client";
// Error boundary portal driver (klaster A poin 1): crash render di
// rute /driver/* (termasuk dashboard) menampilkan layar pemulihan
// Bahasa Indonesia + tombol muat ulang, bukan layar putih Next.js.
// Teks lewat i18n driver bila provider bahasa tersedia; konteks
// default LanguageProvider = id, jadi fallback statis tetap Bahasa
// Indonesia. reset() mencoba render ulang segmen; tombol kedua
// memuat ulang halaman penuh bila reset tidak cukup.
import { useEffect } from "react";
import { useLanguage } from "../components/LanguageProvider";
import { driverDict } from "../lib/i18n/driver";
import { claimChunkReload, isChunkLoadError } from "../lib/tinulung-chunk-recovery";

export default function DriverError({ error, reset }) {
  const { lang } = useLanguage();
  // Chunk lama sesudah deploy: muat ulang penuh sekali otomatis
  // (guard 60 detik anti-loop) supaya driver tidak terjebak layar
  // gangguan; crash lain tetap menampilkan tombol manual di bawah.
  useEffect(() => {
    if (isChunkLoadError(error) && claimChunkReload(window.sessionStorage)) {
      window.location.reload();
    }
  }, [error]);
  const td = (key) => driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
  return (
    <div className="drv2-error" role="alert">
      <div className="drv2-error-card">
        <h1>{td("drv.error.title")}</h1>
        <p>{td("drv.error.text")}</p>
        <button
          type="button"
          className="drv2-btn-primary drv2-btn-block"
          onClick={() => reset()}
        >
          {td("drv.error.retry")}
        </button>
        <button
          type="button"
          className="drv2-btn-ghost drv2-btn-block"
          onClick={() => window.location.reload()}
        >
          {td("drv.error.reload")}
        </button>
      </div>
    </div>
  );
}
