"use client";
import { useState } from "react";
import { apiFetch } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";

// Nomor darurat yang SUDAH TERPUBLIK dan umum saja — jangan karang
// nomor RSUD / Polresta / Damkar spesifik.
export const EMERGENCY_NUMBERS = [
  { number: "112", label: "dash.sos.num.emergency" },
  { number: "110", label: "dash.sos.num.police" },
  { number: "118", label: "dash.sos.num.ambulance" },
  { number: "119", label: "dash.sos.num.ambulance" },
];

// Tombol darurat (SOS) di halaman trip aktif — merah tetap, pill
// 52px; kartu konfirmasi/terkirim pola referensi (.ui-card,
// ui-trip.css). Dipakai juga portal driver: hanya gaya yang
// diselaraskan, alur/nomor tidak berubah. Minta konfirmasi dulu,
// lalu kirim lat/lng + order_id ke POST /api/tinulung/sos — API mewajibkan lat/lng
// valid, jadi bila posisi tidak didapat, SOS tidak dikirim dan pengguna
// diarahkan ke nomor darurat di bawah. Identitas (pelanggan/driver) diambil
// server dari cookie sesi — klien tidak lagi mengirim header identitas.
export default function SosButton({ orderId, role = "customer", lat = null, lon = null }) {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function sendSos() {
    setSending(true);
    setError("");
    let position = lat != null && lon != null ? { lat, lng: lon } : null;
    if (!position && typeof navigator !== "undefined" && navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 });
        });
        position = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      } catch {
        position = null;
      }
    }
    if (!position) {
      setSending(false);
      setConfirming(false);
      setError(t("dash.sos.locError"));
      return;
    }
    const r = await apiFetch("/sos", {
      method: "POST",
      body: {
        lat: position.lat,
        lng: position.lng,
        order_id: orderId || null,
      },
    });
    setSending(false);
    setConfirming(false);
    if (r.ok) {
      setSent(true);
    } else {
      setError(r.error === "unavailable"
        ? t("dash.sos.unavailable")
        : t("dash.sos.failed"));
    }
  }

  if (sent) {
    return (
      <div className="ui-card sos-sent">
        <p style={{ margin: 0 }}><strong>{t("dash.sos.sentTitle")}</strong> {t("dash.sos.sentText")}</p>
        <ul className="sos-numbers">
          {EMERGENCY_NUMBERS.map((n) => (
            <li key={n.number}><a href={`tel:${n.number.replace(/[^0-9]/g, "")}`}>{n.number}</a> — {t(n.label)}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="sos-box">
      {!confirming ? (
        <button type="button" className="sos-btn" onClick={() => setConfirming(true)}>
          {t("dash.sos.btn")}
        </button>
      ) : (
        <div className="ui-card sos-confirm">
          <p><strong>{t("dash.sos.confirmTitle")}</strong></p>
          <p>{t("dash.sos.confirmText")}</p>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="sos-btn" onClick={sendSos} disabled={sending}>
              {sending ? t("dash.common.sending") : t("dash.sos.confirmYes")}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={sending}>{t("dash.common.cancel")}</button>
          </div>
        </div>
      )}
      {error && <p>{error}</p>}
      <p className="sos-numbers-inline">
        {t("dash.sos.numbersLabel")}{EMERGENCY_NUMBERS.map((n, i) => (
          <span key={n.number}>{i > 0 && " · "}<a href={`tel:${n.number.replace(/[^0-9]/g, "")}`}>{n.number}</a> ({t(n.label)})</span>
        ))}
      </p>
    </div>
  );
}
