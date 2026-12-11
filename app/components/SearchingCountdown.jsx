"use client";
import { useEffect, useState } from "react";
import { useLanguage } from "./LanguageProvider";

// Hitung mundur 30 detik di layar tunggu order (pola Ayo-Jek:
// FragmentTungguOrder — CountDownTimer 30.000 ms).
// Dipakai di detail order dashboard pesanan saat status SEARCHING.
// BEDA dari Ayo-Jek: hitung mundur habis TIDAK menutup/membatalkan
// order — Tinulung tetap mencari driver (aturan dispatch: kandidat
// habis -> order tetap SEARCHING). Siklus 30 detik diulang, dengan
// pesan jujur bahwa pencarian dilanjutkan.
const CYCLE_SECONDS = 30;

export default function SearchingCountdown({ createdAt = null }) {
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

  return (
    <div
      className="card"
      style={{
        background: "var(--surface-muted)",
        border: "1px solid var(--line)",
        marginBottom: "0.75rem",
      }}
    >
      <p style={{ margin: 0, fontWeight: 700, color: "var(--blue1)" }}>
        {t("dash.searching.title").replace("{sec}", String(secondsLeft))}
      </p>
      <p style={{ margin: "0.25rem 0 0", fontSize: "0.9rem", color: "var(--muted)" }}>
        {cycles === 0
          ? t("dash.searching.first")
          : t("dash.searching.continued")}
      </p>
    </div>
  );
}
