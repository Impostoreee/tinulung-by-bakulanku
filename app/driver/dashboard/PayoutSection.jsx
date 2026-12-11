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
// Aturan: min Rp50.000, maks = saldo saat ini, hanya satu
// permintaan aktif (REQUESTED) dalam satu waktu.
// API: GET/POST /drivers/me/payouts
export default function PayoutSection() {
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

  const balance = Number(data?.balance_payable) || 0;
  const min = Number(data?.payout_min) || 50000;
  const hasActive = Boolean(data?.has_active_request);
  const payouts = Array.isArray(data?.payouts) ? data.payouts : [];

  const statusLabel = (code) =>
    code === "PAID"
      ? td("drv.pay.statusPaid")
      : code === "REJECTED"
        ? td("drv.pay.statusRejected")
        : td("drv.pay.statusRequested");

  async function submit() {
    const value = Number(String(amount).replace(/[^0-9]/g, ""));
    if (!Number.isInteger(value) || value < min || value > balance) {
      setMsg(td("drv.pay.amountInvalid", { min: rupiah(min) }));
      return;
    }
    if (!bankName.trim() || !accountNumber.trim() || !accountHolder.trim()) {
      setMsg(td("drv.pay.bankRequired"));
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
      setMsg(td("drv.pay.success", { amount: rupiah(value) }));
      setAmount("");
      setBankName("");
      setAccountNumber("");
      setAccountHolder("");
      await load();
    } else {
      setMsg(
        `${td("drv.pay.failed")}: ${r.error === "unavailable" ? td("drv.pay.unavailable") : r.error}`,
      );
    }
  }

  return (
    <div style={{ marginTop: "1rem" }}>
      <h3 style={{ marginBottom: "0.25rem" }}>{td("drv.pay.title")}</h3>
      {loading ? (
        <p>{td("drv.pay.loading")}</p>
      ) : down ? (
        <p>{td("drv.pay.unavailable")}</p>
      ) : (
        <>
          <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>
            {td("drv.pay.lead", { min: rupiah(min) })}
          </p>
          <p>
            {td("drv.pay.balance")}: <strong>{rupiah(balance)}</strong>
          </p>
          {msg && <p>{msg}</p>}
          {hasActive ? (
            <p>{td("drv.pay.hasActive")}</p>
          ) : (
            <div className="card">
              <div className="field">
                <label>{td("drv.pay.amount")}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={min}
                  max={balance}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={String(min)}
                />
              </div>
              <div className="field">
                <label>{td("drv.pay.bankName")}</label>
                <input
                  type="text"
                  maxLength={100}
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder={td("drv.pay.bankNamePh")}
                />
              </div>
              <div className="field">
                <label>{td("drv.pay.accountNumber")}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={50}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder={td("drv.pay.accountNumberPh")}
                />
              </div>
              <div className="field">
                <label>{td("drv.pay.accountHolder")}</label>
                <input
                  type="text"
                  maxLength={100}
                  value={accountHolder}
                  onChange={(e) => setAccountHolder(e.target.value)}
                  placeholder={td("drv.pay.accountHolderPh")}
                />
              </div>
              <button
                type="button"
                className="btn"
                disabled={busy || balance < min}
                onClick={submit}
              >
                {busy ? td("drv.pay.sending") : td("drv.pay.submit")}
              </button>
              {balance < min && <p>{td("drv.pay.belowMin")}</p>}
            </div>
          )}
          {payouts.length > 0 && (
            <>
              <h3 style={{ marginBottom: "0.25rem" }}>
                {td("drv.pay.historyTitle")}
              </h3>
              {payouts.map((p) => (
                <p key={p.id} style={{ fontSize: "0.9rem", margin: "0.25rem 0" }}>
                  {formatDateTime(p.requested_at, lang)} ·{" "}
                  <strong>{rupiah(p.amount)}</strong> · {p.bank_name} ·{" "}
                  {statusLabel(p.status)}
                  {p.admin_note ? ` · ${p.admin_note}` : ""}
                </p>
              ))}
            </>
          )}
          {payouts.length === 0 && <p>{td("drv.pay.noPayouts")}</p>}
        </>
      )}
    </div>
  );
}
