"use client";
import { useState } from "react";
import { apiFetch } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";

// Nomor darurat yang SUDAH TERPUBLIK dan umum saja — jangan karang
// nomor RSUD / Polresta / Damkar spesifik. 118 = ambulans; 119 =
// darurat medis PSC Kemenkes (layanan kegawatdaruratan medis) —
// labelnya dibedakan, tautan tel: tetap terpisah (inspeksi 11 Des
// 2026 temuan 19; 119 diverifikasi dari publikasi Kemenkes).
export const EMERGENCY_NUMBERS = [
  { number: "112", label: "dash.sos.num.emergency" },
  { number: "110", label: "dash.sos.num.police" },
  { number: "118", label: "dash.sos.num.ambulance" },
  { number: "119", label: "dash.sos.num.medicalEmergency" },
];

// Tombol darurat (SOS) di halaman trip aktif — merah tetap, pill
// 52px; kartu konfirmasi/terkirim pola referensi (.ui-card,
// ui-trip.css). Dipakai juga portal driver: hanya gaya yang
// diselaraskan, alur/nomor tidak berubah. Minta konfirmasi dulu,
// lalu kirim lat/lng + order_id ke POST /api/tinulung/sos. Bila GPS
// ditolak/gagal tetapi ada order_id, SOS TETAP dikirim tanpa
// koordinat — server memakai titik jemput/tujuan order milik
// pengirim sebagai fallback supaya admin tetap dapat alert
// (temuan 19); keadaan terkirim menyebutkan sumber lokasinya.
// Tanpa GPS dan tanpa order, pengguna diarahkan ke nomor darurat.
// Identitas (pelanggan/driver) diambil server dari cookie sesi —
// klien tidak lagi mengirim header identitas.
export default function SosButton({ orderId, role = "customer", lat = null, lon = null }) {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sentSource, setSentSource] = useState(null);
  const [error, setError] = useState("");

  async function sendSos() {
    if (sending) return;
    setSending(true);
    setError("");
    // Titik SEGAR dulu (audit 12 Des 2026): lat/lon prop bisa titik
    // lama dari snapshot/peta — SOS tidak boleh mengirim titik basi
    // seolah posisi sekarang. GPS segar akurasi tinggi tanpa cache;
    // gagal -> prop lama sebagai cadangan, lalu fallback server.
    let position = null;
    let accuracy = null;
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true, timeout: 8000, maximumAge: 0,
          });
        });
        position = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        accuracy = Number(pos.coords.accuracy) > 0 ? pos.coords.accuracy : null;
      } catch {
        position = null;
      }
    }
    if (!position && lat != null && lon != null) {
      position = { lat, lng: lon };
    }
    if (!position && !orderId) {
      setSending(false);
      setConfirming(false);
      setError(t("dash.sos.locError"));
      return;
    }
    const r = await apiFetch("/sos", {
      method: "POST",
      body: {
        lat: position ? position.lat : null,
        lng: position ? position.lng : null,
        accuracy_meters: accuracy,
        order_id: orderId || null,
      },
    });
    setSending(false);
    setConfirming(false);
    if (r.ok) {
      setSentSource(r.data?.location_source || (position ? "gps" : "pickup"));
      setSent(true);
    } else if (r.status === 429) {
      setError(t("dash.sos.throttled"));
    } else {
      setError(r.error === "unavailable"
        ? t("dash.sos.unavailable")
        : t("dash.sos.failed"));
    }
  }

  if (sent) {
    return (
      <div className={`ui-card sos-sent${role === "customer" ? " sos-box--customer" : ""}`}>
        <p><strong>{t("dash.sos.sentTitle")}</strong> {t("dash.sos.sentText")}</p>
        {sentSource && sentSource !== "gps" && (
          <p>
            {sentSource === "destination"
              ? t("dash.sos.sentFallbackDest")
              : sentSource === "none"
                ? t("dash.sos.sentFallbackNone")
                : t("dash.sos.sentFallbackPickup")}
          </p>
        )}
        <ul className="sos-numbers">
          {EMERGENCY_NUMBERS.map((n) => (
            <li key={n.number}><a href={`tel:${n.number.replace(/[^0-9]/g, "")}`}>{n.number}</a> — {t(n.label)}</li>
          ))}
        </ul>
      </div>
    );
  }

  // Rebuild monokrom: SOS customer hitam/putih lewat class
  // sos-box--customer (override .rb-customer di ui-trip.css);
  // SOS driver tetap merah lama.
  return (
    <div className={`sos-box${role === "customer" ? " sos-box--customer" : ""}`}>
      {!confirming ? (
        <button type="button" className="sos-btn" onClick={() => setConfirming(true)}>
          {t("dash.sos.btn")}
        </button>
      ) : (
        <div className="ui-card sos-confirm">
          <p><strong>{t("dash.sos.confirmTitle")}</strong></p>
          <p>{t("dash.sos.confirmText")}</p>
          <div className="sos-actions">
            <button type="button" className="sos-btn" onClick={sendSos} disabled={sending}>
              {sending ? t("dash.common.sending") : t("dash.sos.confirmYes")}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={sending}>{t("dash.common.cancel")}</button>
          </div>
        </div>
      )}
      {error && <p className="sos-error">{error}</p>}
      <p className="sos-numbers-inline">
        {t("dash.sos.numbersLabel")}{EMERGENCY_NUMBERS.map((n, i) => (
          <span key={n.number}>{i > 0 && " · "}<a href={`tel:${n.number.replace(/[^0-9]/g, "")}`}>{n.number}</a> ({t(n.label)})</span>
        ))}
      </p>
    </div>
  );
}
