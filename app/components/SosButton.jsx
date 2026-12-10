"use client";
import { useState } from "react";
import { apiFetch } from "../lib/tinulung-api";

// Nomor darurat yang SUDAH TERPUBLIK dan umum saja — jangan karang
// nomor RSUD / Polresta / Damkar spesifik.
export const EMERGENCY_NUMBERS = [
  { number: "112", label: "Layanan darurat" },
  { number: "110", label: "Polisi" },
  { number: "118 / 119", label: "Ambulans" },
];

// Tombol darurat (SOS) di halaman trip aktif. Minta konfirmasi dulu,
// lalu kirim lat/lng + order_id ke POST /api/tinulung/sos — API mewajibkan lat/lng
// valid, jadi bila posisi tidak didapat, SOS tidak dikirim dan pengguna
// diarahkan ke nomor darurat di bawah. Identitas (pelanggan/driver) diambil
// server dari cookie sesi — klien tidak lagi mengirim header identitas.
export default function SosButton({ orderId, role = "customer", lat = null, lon = null }) {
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
      setError("Lokasi tidak bisa dibaca — nyalakan akses lokasi di browser, lalu coba lagi. Bila mendesak, segera hubungi nomor darurat di bawah.");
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
        ? "Sinyal darurat belum bisa dikirim — layanan SOS belum aktif. Segera hubungi nomor darurat di bawah."
        : "Sinyal darurat gagal dikirim. Segera hubungi nomor darurat di bawah.");
    }
  }

  if (sent) {
    return (
      <div className="card sos-sent">
        <p style={{ margin: 0 }}><strong>Sinyal darurat terkirim.</strong> Tim Tinulung sudah diberitahu. Bila keadaan mendesak, segera hubungi:</p>
        <ul className="sos-numbers">
          {EMERGENCY_NUMBERS.map((n) => (
            <li key={n.number}><a href={`tel:${n.number.replace(/[^0-9]/g, "")}`}>{n.number}</a> — {n.label}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="sos-box">
      {!confirming ? (
        <button type="button" className="sos-btn" onClick={() => setConfirming(true)}>
          🆘 Darurat (SOS)
        </button>
      ) : (
        <div className="card sos-confirm">
          <p><strong>Kirim sinyal darurat?</strong></p>
          <p>Lokasi dan detail perjalananmu akan dikirim ke tim Tinulung. Gunakan hanya bila benar-benar darurat.</p>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="sos-btn" onClick={sendSos} disabled={sending}>
              {sending ? "Mengirim…" : "Ya, kirim SOS"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={sending}>Batal</button>
          </div>
        </div>
      )}
      {error && <p>{error}</p>}
      <p className="sos-numbers-inline">
        Darurat: {EMERGENCY_NUMBERS.map((n, i) => (
          <span key={n.number}>{i > 0 && " · "}<a href={`tel:${n.number.replace(/[^0-9]/g, "")}`}>{n.number}</a> ({n.label})</span>
        ))}
      </p>
    </div>
  );
}
