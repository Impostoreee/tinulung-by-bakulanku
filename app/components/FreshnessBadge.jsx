"use client";
import { gpsFreshness } from "../lib/tinulung-api";

// Lencana kesegaran GPS: FRESH (hijau) / STALE (kuning) / EXPIRED (merah).
// Bila server sudah menghitung freshness, pakai nilainya (serverFreshness).
export default function FreshnessBadge({ updatedAt, serverFreshness = null }) {
  const f = gpsFreshness(updatedAt, serverFreshness);
  const cls = f.key === "FRESH" ? "fresh-fresh" : f.key === "STALE" ? "fresh-stale" : "fresh-expired";
  return (
    <span className={`fresh-badge ${cls}`}>
      <span className="fresh-dot" aria-hidden="true" />
      {f.label}
    </span>
  );
}
