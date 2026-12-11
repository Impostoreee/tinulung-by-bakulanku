"use client";
import { useCallback, useEffect, useState } from "react";
import { rupiah } from "../../lib/fares";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";

// Penarikan saldo driver (Andrea 11 Des 2026) — dipakai di tab
// Pendapatan dashboard driver. Driver mengisi jumlah + rekening
// bank; permintaan diproses admin (transfer bank manual di luar
// aplikasi, lalu admin menandai dibayar — saldo terpotong saat itu).
// Aturan: min Rp25.000, maks = Dompet saat ini (dua kantong saldo,
// 11 Des 2026: penarikan hanya dari Dompet — Saldo bonus tidak ikut
// terhitung), hanya satu permintaan aktif (REQUESTED) dalam satu
// waktu. Bisa ditarik = earnings.withdrawable (= wallet); fallback
// balance_payable dari GET payouts bila earnings belum termuat.
// API: GET/POST /drivers/me/payouts
//
// Tampilan gaya pratinjau (Paket B, 11 Des 2026): kartu saldo
// gradasi biru + tombol putih "Tarik saldo" yang membuka form
// sebagai seksi mengembang di bawah kartu (logika form lama utuh),
// grid ringkasan dari earnings (bila dimuat), riwayat penarikan
// kartu + chip status. Umpan balik lewat bubble toast dashboard
// (onNotify); tanpa onNotify jatuh ke teks inline.
export default function PayoutSection({ earnings = null, onNotify = null }) {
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
  const [formOpen, setFormOpen] = useState(false);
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

  const balance =
    earnings?.withdrawable != null
      ? Number(earnings.withdrawable) || 0
      : earnings?.wallet != null
        ? Number(earnings.wallet) || 0
        : Number(data?.balance_payable) || 0;
  const min = Number(data?.payout_min) || 25000;
  const hasActive = Boolean(data?.has_active_request);
  const payouts = Array.isArray(data?.payouts) ? data.payouts : [];
  const ratingAvg = earnings?.rating_avg != null ? Number(earnings.rating_avg) : null;
  const ratingText =
    ratingAvg == null
      ? null
      : lang === "en"
        ? ratingAvg.toFixed(1)
        : ratingAvg.toFixed(1).replace(".", ",");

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
      setFormOpen(false);
      await load();
    } else {
      notify(
        `${td("drv.pay.failed")}: ${r.error === "unavailable" ? td("drv.pay.unavailable") : r.error}`,
      );
    }
  }

  return (
    <section className="drv2-pay" aria-label={td("drv.pay.title")}>
      <h3 className="drv2-earn-h3 drv2-earn-recent-title">{td("drv.pay.title")}</h3>
      {loading ? (
        <p className="drv2-earn-empty">{td("drv.pay.loading")}</p>
      ) : down ? (
        <p className="drv2-earn-empty">{td("drv.pay.unavailable")}</p>
      ) : (
        <>
          <div className="drv2-pay-card">
            <span className="drv2-pay-balance-label">{td("drv.pay.balanceLabel")}</span>
            <p className="drv2-pay-balance">{rupiah(balance)}</p>
            <button
              type="button"
              className="drv2-pay-open"
              disabled={hasActive}
              aria-expanded={formOpen}
              onClick={() => setFormOpen((v) => !v)}
            >
              {formOpen ? td("drv.pay.cancel") : td("drv.pay.title")}
            </button>
          </div>
          <div className="drv2-pay-breakdown">
            <p>
              <span>{td("drv.pay.breakdownWallet", { amount: rupiah(balance) })}</span>
            </p>
            <p className="drv2-pay-breakdown-note">{td("drv.pay.bonusExcluded")}</p>
          </div>
          <p className="drv2-pay-note">{td("drv.pay.note", { min: rupiah(min) })}</p>
          {msg && <p className="drv2-pay-msg">{msg}</p>}
          {hasActive && <p className="drv2-pay-msg">{td("drv.pay.hasActive")}</p>}
          {formOpen && !hasActive && (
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
          {earnings && (
            <div className="drv2-pay-grid">
              <div className="drv2-pay-cell">
                <span className="drv2-pay-cell-label">{td("drv.dash.today")}</span>
                <span className="drv2-pay-cell-value">{rupiah(earnings.earned_today ?? 0)}</span>
              </div>
              <div className="drv2-pay-cell">
                <span className="drv2-pay-cell-label">{td("drv.dash.thisMonth")}</span>
                <span className="drv2-pay-cell-value">{rupiah(earnings.earned_this_month ?? 0)}</span>
              </div>
              <div className="drv2-pay-cell">
                <span className="drv2-pay-cell-label">{td("drv.earn.tripsToday")}</span>
                <span className="drv2-pay-cell-value">
                  {(earnings.trips_today ?? 0) === 1
                    ? td("drv.dash.tripOne", { n: earnings.trips_today ?? 0 })
                    : td("drv.dash.tripMany", { n: earnings.trips_today ?? 0 })}
                </span>
              </div>
              <div className="drv2-pay-cell">
                <span className="drv2-pay-cell-label">{td("drv.earn.statRating")}</span>
                {ratingText != null ? (
                  <span className="drv2-pay-cell-value">
                    {ratingText} <span className="drv2-earn-star" aria-hidden="true">★</span>
                  </span>
                ) : (
                  <span className="drv2-pay-cell-value drv2-pay-cell-none">{td("drv.earn.ratingNone")}</span>
                )}
              </div>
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
    </section>
  );
}
