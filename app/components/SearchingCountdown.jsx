"use client";
import { useEffect, useState } from "react";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";

// Hitung mundur 30 detik di layar tunggu order (pola Ayo-Jek:
// FragmentTungguOrder — CountDownTimer 30.000 ms).
// Dipakai di detail order dashboard pesanan saat status SEARCHING.
// BEDA dari Ayo-Jek: hitung mundur habis TIDAK menutup/membatalkan
// order — Tinulung tetap mencari driver (aturan dispatch: kandidat
// habis -> order tetap SEARCHING). Siklus 30 detik diulang, dengan
// pesan jujur bahwa pencarian dilanjutkan.
const CYCLE_SECONDS = 30;

// Tampilan sheet pola referensi (Kelompok F, 11 Des 2026): handle,
// judul bold, teks jujur pencarian, ringkasan order sebagai baris
// daftar (.ui-list) dan tombol Batalkan pill outline merah —
// keduanya OPSIONAL lewat prop supaya pemanggil lama tidak berubah:
//   summary = [{ label, value }]  (mis. jemput/tujuan/total asli)
//   onCancel + cancelLabel + cancelling
// Pemanggil saat ini (detail Aktivitas) belum meneruskannya; tombol
// Batalkan yang ada tetap di kartu order di sana. Alur/hitungan
// mundur TIDAK berubah.
export default function SearchingCountdown({
  createdAt = null,
  summary = null,
  onCancel = null,
  cancelLabel = null,
  cancelling = false,
}) {
  const { t } = useLanguage();
  const [secondsLeft, setSecondsLeft] = useState(CYCLE_SECONDS);
  const [cycles, setCycles] = useState(0);

  useEffect(() => {
    const start = createdAt ? new Date(createdAt).getTime() : Date.now();
    function tick() {
      const elapsed = Math.max(0, Math.floor((Date.now() - start) / 1000));
      const inCycle = elapsed % CYCLE_SECONDS;
      setSecondsLeft(CYCLE_SECONDS - inCycle);
      setCycles(Math.floor(elapsed / CYCLE_SECONDS));
    }
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [createdAt]);

  const rows = Array.isArray(summary)
    ? summary.filter((r) => r && (r.label || r.value))
    : [];
  return (
    <div className="ui-sheet trip-sheet trip-searching" role="status">
      <div className="ui-handle" aria-hidden="true" />
      <div className="trip-searching-pulse" aria-hidden="true">
        <ServiceIcon name="search" size={24} />
      </div>
      <p className="ui-screen-title">
        {t("dash.searching.title").replace("{sec}", String(secondsLeft))}
      </p>
      <p className="ui-meta" style={{ marginTop: "0.3rem", fontSize: "0.85rem" }}>
        {cycles === 0
          ? t("dash.searching.first")
          : t("dash.searching.continued")}
      </p>
      {rows.length > 0 && (
        <div className="ui-list">
          {rows.map((r, i) => (
            <div className="ui-row ui-row--no-tile" key={i} style={{ cursor: "default" }}>
              <span className="ui-row-main">
                <span className="ui-row-title">{r.label}</span>
                {r.sub ? <span className="ui-row-sub">{r.sub}</span> : null}
              </span>
              {r.value ? (
                <span className="ui-row-right">
                  <span className="ui-row-value">{r.value}</span>
                </span>
              ) : null}
            </div>
          ))}
        </div>
      )}
      {onCancel && (
        <button
          type="button"
          className="trip-cancel-btn"
          onClick={onCancel}
          disabled={cancelling}
        >
          {cancelLabel || t("common.cancel")}
        </button>
      )}
    </div>
  );
}
