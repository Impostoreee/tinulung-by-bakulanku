"use client";
import { useCallback, useEffect, useState } from "react";
import { rupiah } from "../../lib/fares";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import { PocketRows } from "./WalletSection";

// Penarikan saldo driver — panel tersendiri pola pratinjau final
// (Andrea 11 Des 2026): header panah kembali + judul "Tarik saldo"
// tanpa chip ×, rincian dua kantong Saldo/Saldo bonus tanpa
// deskripsi, form jumlah + rekening bank, riwayat penarikan.
// Aturan: min Rp25.000, maks = saldo EFEKTIF (Saldo - reserve
// permintaan REQUESTED tertahan; Saldo bonus tidak ikut terhitung),
// hanya satu permintaan aktif (REQUESTED) yang me-reserve jumlahnya;
// admin transfer manual lalu menandai dibayar — saldo terpotong saat
// itu dari reserve. Kantong menampilkan Saldo mentah; jumlah
// tertahan ditampilkan sebagai catatan. Bisa ditarik =
// earnings.withdrawable (= saldo efektif); fallback GET payouts.
// API: GET/POST /drivers/me/payouts. Umpan balik bubble toast
// dashboard (onNotify); tanpa onNotify teks inline.
export default function PayoutSection({ earnings = null, onBack = null, onNotify = null }) {
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars)
      for (const [k, v] of Object.entries(vars))
        s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [down, setDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [amount, setAmount] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [busy, setBusy] = useState(false);

  const notify = useCallback(
    (text) => {
      if (onNotify) onNotify(text);
      else setMsg(text);
    },
    [onNotify],
  );

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/drivers/me/payouts");
    setLoading(false);
    if (r.ok) {
      setData(r.data);
      setDown(false);
    } else setDown(true);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const wallet =
    earnings?.wallet != null
      ? Number(earnings.wallet) || 0
      : Number(data?.wallet ?? data?.balance_payable) || 0;
  const payoutReserve =
    Number(data?.payout_reserve ?? earnings?.payout_reserve) || 0;
  const balance =
    earnings?.withdrawable != null
      ? Number(earnings.withdrawable) || 0
      : data?.withdrawable != null
        ? Number(data.withdrawable) || 0
        : wallet - payoutReserve;
  const bonus = earnings?.bonus != null ? Number(earnings.bonus) || 0 : null;
  const min = Number(data?.payout_min) || 25000;
  const hasActive = Boolean(data?.has_active_request);
  const payouts = Array.isArray(data?.payouts) ? data.payouts : [];

  const statusLabel = (code) =>
    code === "PAID"
      ? td("drv.pay.statusPaid")
      : code === "REJECTED"
        ? td("drv.pay.statusRejected")
        : td("drv.pay.statusRequested");
  const statusClass = (code) =>
    code === "PAID" ? " ok" : code === "REJECTED" ? " bad" : " warn";

  async function submit() {
    const value = Number(String(amount).replace(/[^0-9]/g, ""));
    if (!Number.isInteger(value) || value < min || value > balance) {
      notify(td("drv.pay.amountInvalid", { min: rupiah(min) }));
      return;
    }
    if (!bankName.trim() || !accountNumber.trim() || !accountHolder.trim()) {
      notify(td("drv.pay.bankRequired"));
      return;
    }
    if (
      !confirm(
        td("drv.pay.confirm", {
          amount: rupiah(value),
          bank: bankName.trim(),
        }),
      )
    )
      return;
    setBusy(true);
    setMsg("");
    const r = await apiFetch("/drivers/me/payouts", {
      method: "POST",
      body: {
        amount: value,
        bank_name: bankName.trim(),
        account_number: accountNumber.trim(),
        account_holder: accountHolder.trim(),
      },
    });
    setBusy(false);
    if (r.ok) {
      notify(td("drv.pay.success", { amount: rupiah(value) }));
      setAmount("");
      setBankName("");
      setAccountNumber("");
      setAccountHolder("");
      await load();
    } else {
      notify(
        `${td("drv.pay.failed")}: ${r.error === "unavailable" ? td("drv.pay.unavailable") : r.error}`,
      );
    }
  }

  return (
    <div className="drv2-subscreen">
      <header className="drv2-subscreen-head">
        <button
          type="button"
          className="drv2-subscreen-back"
          onClick={() => onBack && onBack()}
          aria-label={td("drv.earn.backToEarnings")}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <h2 className="drv2-subscreen-title">{td("drv.pay.title")}</h2>
      </header>
      <div className="drv2-subscreen-body">
        {loading ? (
          <p className="drv2-earn-empty">{td("drv.pay.loading")}</p>
        ) : down ? (
          <p className="drv2-earn-empty">{td("drv.pay.unavailable")}</p>
        ) : (
          <>
            <PocketRows wallet={wallet} bonus={bonus} />
            {payoutReserve > 0 && (
              <p className="drv2-pay-note">
                {td("drv.bal.payoutReserve", { amount: rupiah(payoutReserve) })}
              </p>
            )}
            <p className="drv2-pay-note">{td("drv.pay.note", { min: rupiah(min) })}</p>
            {msg && <p className="drv2-pay-msg">{msg}</p>}
            {hasActive && <p className="drv2-pay-msg">{td("drv.pay.hasActive")}</p>}
            {!hasActive && (
              <div className="drv2-pay-form">
                <div className="drv2-pay-field">
                  <label htmlFor="drv2-pay-amount">{td("drv.pay.amount")}</label>
                  <input
                    id="drv2-pay-amount"
                    type="number"
                    inputMode="numeric"
                    min={min}
                    max={balance}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={String(min)}
                  />
                </div>
                <div className="drv2-pay-field">
                  <label htmlFor="drv2-pay-bank">{td("drv.pay.bankName")}</label>
                  <input
                    id="drv2-pay-bank"
                    type="text"
                    maxLength={100}
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder={td("drv.pay.bankNamePh")}
                  />
                </div>
                <div className="drv2-pay-field">
                  <label htmlFor="drv2-pay-account">{td("drv.pay.accountNumber")}</label>
                  <input
                    id="drv2-pay-account"
                    type="text"
                    inputMode="numeric"
                    maxLength={50}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder={td("drv.pay.accountNumberPh")}
                  />
                </div>
                <div className="drv2-pay-field">
                  <label htmlFor="drv2-pay-holder">{td("drv.pay.accountHolder")}</label>
                  <input
                    id="drv2-pay-holder"
                    type="text"
                    maxLength={100}
                    value={accountHolder}
                    onChange={(e) => setAccountHolder(e.target.value)}
                    placeholder={td("drv.pay.accountHolderPh")}
                  />
                </div>
                <button
                  type="button"
                  className="drv2-btn-primary drv2-btn-block"
                  disabled={busy || balance < min}
                  onClick={submit}
                >
                  {busy ? td("drv.pay.sending") : td("drv.pay.submit")}
                </button>
                {balance < min && <p className="drv2-pay-msg">{td("drv.pay.belowMin")}</p>}
              </div>
            )}
            <h3 className="drv2-earn-h3 drv2-earn-recent-title">{td("drv.pay.historyTitle")}</h3>
            {payouts.length === 0 && <p className="drv2-earn-empty">{td("drv.pay.noPayouts")}</p>}
            {payouts.map((p) => (
              <div className="drv2-pay-history" key={p.id}>
                <span className="drv2-pay-history-main">
                  <span className="drv2-pay-history-amount">{rupiah(p.amount)}</span>
                  <span className="drv2-pay-history-sub">
                    {formatDateTime(p.requested_at, lang)}
                    {p.bank_name ? ` · ${p.bank_name}` : ""}
                  </span>
                  {p.admin_note && <span className="drv2-pay-history-note">{p.admin_note}</span>}
                </span>
                <span className={"drv2-pay-chip" + statusClass(p.status)}>{statusLabel(p.status)}</span>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
