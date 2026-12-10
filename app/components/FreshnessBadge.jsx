"use client";
import { gpsFreshness } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";

// Lencana kesegaran GPS: FRESH (hijau) / STALE (kuning) / EXPIRED (merah).
// Bila server sudah menghitung freshness, pakai nilainya (serverFreshness).
export default function FreshnessBadge({ updatedAt, serverFreshness = null }) {
  const { t } = useLanguage();
  const f = gpsFreshness(updatedAt, serverFreshness);
  // Label kesegaran diterjemahkan di sini (klien): gpsFreshness di
  // app/lib/tinulung-api.js hanya menghitung key + umur detik.
  const label =
    f.key === "FRESH"
      ? t("dash.fresh.fresh")
      : f.key === "STALE"
        ? t("dash.fresh.stale").replace("{sec}", String(f.ageSec ?? 0))
        : f.ageSec == null
          ? t("dash.fresh.none")
          : t("dash.fresh.expired").replace("{min}", String(Math.floor(f.ageSec / 60)));
  const cls = f.key === "FRESH" ? "fresh-fresh" : f.key === "STALE" ? "fresh-stale" : "fresh-expired";
  return (
    <span className={`fresh-badge ${cls}`}>
      <span className="fresh-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
