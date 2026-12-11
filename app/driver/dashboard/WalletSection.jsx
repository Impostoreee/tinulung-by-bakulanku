"use client";
import { useState } from "react";
import { rupiah } from "../../lib/fares";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";

// Dua kantong saldo driver di tab Pendapatan (koreksi Andrea
// 11 Des 2026): Dompet (top up + penghasilan, bisa ditarik) dan
// Saldo bonus (tidak bisa ditarik, hanya untuk potongan order).
// Angka dari GET /drivers/me/earnings (wallet, bonus, promo).
// Top up: POST /drivers/me/deposit-topup {amount, idempotency_key}
// dari Saldo akun yang sama, masuk ke Dompet; top up QRIS menyusul.
// Umpan balik lewat bubble toast dashboard (onNotify); tanpa
// onNotify jatuh ke teks inline. onChanged memuat ulang earnings.
const TOPUP_PRESETS = [10000, 25000, 50000, 100000];

export default function WalletSection({ earnings = null, onNotify = null, onChanged = null }) {
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars)
      for (const [k, v] of Object.entries(vars))
        s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [preset, setPreset] = useState(null);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const notify = (text) => {
    if (onNotify) onNotify(text);
    else setMsg(text);
  };

  const wallet = earnings?.wallet != null ? Number(earnings.wallet) || 0 : null;
  const bonus = earnings?.bonus != null ? Number(earnings.bonus) || 0 : null;
  const promo = earnings?.promo || null;

  async function submitTopUp() {
    const value =
      preset != null ? preset : Number(String(other).replace(/[^0-9]/g, ""));
    if (!Number.isInteger(value) || value <= 0) {
      notify(td("drv.topup.invalid"));
      return;
    }
    if (!confirm(td("drv.topup.confirm", { amount: rupiah(value) }))) return;
    setBusy(true);
    setMsg("");
    // Kunci idempotensi unik per percobaan: klik ganda / kirim ulang
    // percobaan yang sama tidak menggandakan top up di server.
    const idempotencyKey =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `topup-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const r = await apiFetch("/drivers/me/deposit-topup", {
      method: "POST",
      body: { amount: value, idempotency_key: idempotencyKey },
    });
    setBusy(false);
    if (r.ok) {
      notify(td("drv.topup.success", { amount: rupiah(value) }));
      setPreset(null);
      setOther("");
      if (onChanged) onChanged();
    } else if (
      r.status === 402 ||
      /INSUFFICIENT/i.test(String(r.error || "")) ||
      /INSUFFICIENT/i.test(String(r.data?.code || r.data?.error || ""))
    ) {
      notify(td("drv.topup.insufficient", { amount: rupiah(value) }));
    } else {
      notify(
        r.error === "unavailable"
          ? td("drv.topup.unavailable")
          : td("drv.topup.failed", { error: r.error }),
      );
    }
  }

  return (
    <section className="drv2-wallet" aria-label={td("drv.bal.title")}>
      <h3 className="drv2-earn-h3 drv2-earn-recent-title">{td("drv.bal.title")}</h3>
      <div className="drv2-pockets">
        <div className="drv2-pocket">
          <span className="drv2-pocket-head">
            <span className="drv2-pocket-name">{td("drv.bal.wallet")}</span>
            <span className="drv2-pocket-badge ok">{td("drv.bal.walletBadge")}</span>
          </span>
          <span className="drv2-pocket-amount">
            {wallet != null ? rupiah(wallet) : "—"}
          </span>
          <span className="drv2-pocket-sub">{td("drv.bal.walletSub")}</span>
        </div>
        <div className="drv2-pocket">
          <span className="drv2-pocket-head">
            <span className="drv2-pocket-name">{td("drv.bal.bonus")}</span>
            <span className="drv2-pocket-badge warn">{td("drv.bal.bonusBadge")}</span>
          </span>
          <span className="drv2-pocket-amount">
            {bonus != null ? rupiah(bonus) : "—"}
          </span>
          <span className="drv2-pocket-sub">{td("drv.bal.bonusSub")}</span>
        </div>
      </div>
      <p className="drv2-pay-note">{td("drv.bal.requirement")}</p>
      {promo?.received && Number(promo.amount) > 0 && (
        <p className="drv2-pay-note">
          {td("drv.bal.promoReceived", { amount: rupiah(promo.amount) })}
        </p>
      )}

      <div id="drv-topup" className="drv2-topup">
        <h3 className="drv2-earn-h3">{td("drv.topup.title")}</h3>
        <p className="drv2-topup-lead">{td("drv.topup.lead")}</p>
        <div className="drv2-topup-presets" role="group" aria-label={td("drv.topup.title")}>
          {TOPUP_PRESETS.map((v) => (
            <button
              key={v}
              type="button"
              className={"drv2-topup-preset" + (preset === v ? " on" : "")}
              aria-pressed={preset === v}
              onClick={() => {
                setPreset(v);
                setOther("");
              }}
            >
              {rupiah(v)}
            </button>
          ))}
        </div>
        <div className="drv2-pay-field">
          <label htmlFor="drv2-topup-other">{td("drv.topup.other")}</label>
          <input
            id="drv2-topup-other"
            type="number"
            inputMode="numeric"
            min="1"
            value={other}
            onChange={(e) => {
              setOther(e.target.value);
              if (e.target.value) setPreset(null);
            }}
            placeholder={td("drv.topup.otherPh")}
          />
        </div>
        <button
          type="button"
          className="drv2-btn-primary drv2-btn-block"
          disabled={busy}
          onClick={submitTopUp}
        >
          {busy ? td("drv.topup.sending") : td("drv.topup.submit")}
        </button>
        <p className="drv2-pay-note">{td("drv.topup.qrisSoon")}</p>
        {msg && <p className="drv2-pay-msg">{msg}</p>}
      </div>
    </section>
  );
}
