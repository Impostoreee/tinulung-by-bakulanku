"use client";
import { useState } from "react";
import { apiFetch } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";
import { driverDict } from "../lib/i18n/driver";

function useTd() {
  const { lang } = useLanguage();
  const dict = driverDict[lang] || driverDict.id;
  return (key, vars) => {
    let text = dict[key] || driverDict.id[key] || key;
    if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
    return text;
  };
}

// Peringatan fake-order untuk driver (hybrid, Diioskyy 1 Jan 2027):
// Tinulung tidak menanggung order palsu.
export function FakeOrderWarning({ cash = false }) {
  const td = useTd();
  return (
    <div className="fake-warn" role="note">
      <strong>{td("drv.fake.warnTitle")}</strong>
      <p>{td(cash ? "drv.fake.warnCash" : "drv.fake.warnText")}</p>
    </div>
  );
}

const REASONS = ["UNREACHABLE", "ADDRESS_NOT_FOUND", "REFUSED_PAY", "OTHER"];

// Tombol + modal "Laporkan order palsu". Laporan pertama masuk
// review admin + batasan sementara; blokir permanen hanya laporan
// kedua driver berbeda atau konfirmasi admin.
export function FakeOrderReportButton({ orderId }) {
  const td = useTd();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  if (!orderId) return null;
  if (done) return <p className="fake-done">{typeof done === "string" ? done : td("drv.fake.done")}</p>;

  async function submit() {
    if (!reason || busy) return;
    setBusy(true);
    setError("");
    const r = await apiFetch(`/orders/${orderId}/fake-report`, {
      method: "POST",
      body: { reason, note: note.trim() || null },
    });
    setBusy(false);
    if (r.ok) {
      setDone(r.data?.message || true);
      setOpen(false);
    } else {
      setError(r.error || td("drv.fake.failed"));
    }
  }

  return (
    <>
      <button type="button" className="fake-report-btn" onClick={() => setOpen(true)}>
        {td("drv.fake.reportBtn")}
      </button>
      {open && (
        <div className="fake-modal-backdrop" role="dialog" aria-modal="true" aria-label={td("drv.fake.title")}>
          <div className="fake-modal">
            <h3>{td("drv.fake.title")}</h3>
            <p>{td("drv.fake.text")}</p>
            {REASONS.map((r) => (
              <button
                key={r}
                type="button"
                className={"fake-reason" + (reason === r ? " is-on" : "")}
                onClick={() => setReason(r)}
              >
                {td(`drv.fake.reason.${r}`)}
              </button>
            ))}
            <textarea
              className="fake-note"
              rows={3}
              maxLength={500}
              placeholder={td("drv.fake.notePlaceholder")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            {error && <p className="fake-error">{error}</p>}
            <div className="fake-actions">
              <button type="button" className="fake-cancel" onClick={() => setOpen(false)} disabled={busy}>
                {td("drv.fake.cancel")}
              </button>
              <button type="button" className="fake-submit" onClick={submit} disabled={!reason || busy}>
                {busy ? td("drv.fake.sending") : td("drv.fake.submit")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
