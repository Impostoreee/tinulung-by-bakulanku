"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { rupiah } from "../../lib/services-public";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import {
  parseRupiahAmount,
  isAmountFormatError,
} from "../../lib/tinulung-rupiah-amount";
import {
  DRIVER_PAYOUT_BANKS,
  findPayoutBank,
  validatePayoutBankAccount,
  driverCanRequestPayout,
} from "../../lib/tinulung-driver-payout-account";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import { PocketRows } from "./WalletSection";
import { mergeHistoryByKey, pageHistoryHasMore } from "../../lib/tinulung-driver-history";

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
// Rekening (poin 3): bank dipilih dari daftar tetap, nomor digit
// saja dengan panjang wajar per bank, nama pemilik wajib —
// validasi modul bersama server (tinulung-driver-payout-account)
// ditampilkan inline sebelum kirim. Status driver dari GET:
// PENDING belum bisa mengajukan (form disembunyikan + catatan
// jujur); SUSPENDED/REJECTED tetap bisa mengajukan saldo sisa,
// cair hanya sesudah admin menyetujui. Permintaan REQUESTED bisa
// dibatalkan driver sendiri (poin 4): tombol batal + catatan
// proses manual admin tanpa janji waktu; reserve lepas seketika.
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
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // Riwayat penarikan tidak mentok 20 (poin 7): halaman berikutnya
  // dari GET payouts ?page=, digabung tanpa duplikat.
  const [extraPayouts, setExtraPayouts] = useState([]);
  const [payoutsMeta, setPayoutsMeta] = useState(null);
  const [loadingMorePayouts, setLoadingMorePayouts] = useState(false);
  const [loadMorePayoutsError, setLoadMorePayoutsError] = useState(false);
  const loadingMorePayoutsRef = useRef(false);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const busyRef = useRef(false); // kunci sinkron anti klik-ganda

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
      setExtraPayouts([]);
      setPayoutsMeta(r.data?.pagination || null);
      setLoadMorePayoutsError(false);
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
  const payouts = mergeHistoryByKey(
    Array.isArray(data?.payouts) ? data.payouts : [],
    extraPayouts,
    "id",
  );
  async function loadMorePayouts() {
    if (loadingMorePayoutsRef.current || !pageHistoryHasMore(payoutsMeta)) return;
    loadingMorePayoutsRef.current = true;
    setLoadingMorePayouts(true);
    setLoadMorePayoutsError(false);
    const r = await apiFetch(
      `/drivers/me/payouts?page=${Number(payoutsMeta.page) + 1}&limit=${payoutsMeta.limit || 20}`,
    );
    loadingMorePayoutsRef.current = false;
    setLoadingMorePayouts(false);
    if (!r.ok) {
      setLoadMorePayoutsError(true);
      return;
    }
    setExtraPayouts((prev) => mergeHistoryByKey(prev, r.data?.payouts, "id"));
    setPayoutsMeta(r.data?.pagination || null);
  }
  // Parsing ketat bersama server: "25.000" sah; "10000.5",
  // "-50000", "1e5", huruf/simbol ditolak dengan pesan jelas —
  // tidak lagi dibuang diam-diam menjadi angka lain.
  const parsedAmount = parseRupiahAmount(amount);
  const amountFormatError =
    String(amount).trim() !== "" && isAmountFormatError(parsedAmount);
  // Status driver dari GET payouts (otoritatif server). Belum
  // termuat -> null: form tetap tampil, server yang memutuskan.
  const driverStatus = data?.driver_status ?? null;
  const canRequest =
    driverStatus == null ? true : driverCanRequestPayout(driverStatus);
  const inactiveDriver =
    driverStatus === "SUSPENDED" || driverStatus === "REJECTED";
  const activePayout =
    data?.active_payout ??
    payouts.find((p) => p.status === "REQUESTED") ??
    null;
  // Validasi rekening yang sama persis dengan server.
  const bankEntry = findPayoutBank(bankCode);
  const bankAccount = validatePayoutBankAccount({
    bank: bankCode,
    accountNumber,
    accountHolder,
  });
  const lengthText = bankEntry
    ? bankEntry.minLength === bankEntry.maxLength
      ? String(bankEntry.minLength)
      : `${bankEntry.minLength}–${bankEntry.maxLength}`
    : "";
  const bankError =
    triedSubmit && !bankAccount.ok && bankAccount.field === "bank"
      ? td("drv.pay.bankInvalid")
      : "";
  const accountError =
    (triedSubmit || accountNumber.trim() !== "") &&
    !bankAccount.ok &&
    bankAccount.field === "account_number" &&
    bankEntry
      ? td("drv.pay.accountNumberInvalid", {
          length: lengthText,
          bank: bankEntry.label,
        })
      : "";
  const holderError =
    triedSubmit && !bankAccount.ok && bankAccount.field === "account_holder"
      ? td("drv.pay.accountHolderInvalid")
      : "";

  const statusLabel = (code) =>
    code === "PAID"
      ? td("drv.pay.statusPaid")
      : code === "REJECTED"
        ? td("drv.pay.statusRejected")
        : code === "CANCELLED"
          ? td("drv.pay.statusCancelled")
          : td("drv.pay.statusRequested");
  const statusClass = (code) =>
    code === "PAID"
      ? " ok"
      : code === "REJECTED" || code === "CANCELLED"
        ? " bad"
        : " warn";

  async function submit() {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      if (amountFormatError || !parsedAmount.ok) {
        notify(td("drv.pay.amountFormat"));
        return;
      }
      const value = parsedAmount.amount;
      if (value < min || value > balance) {
        notify(td("drv.pay.amountInvalid", { min: rupiah(min) }));
        return;
      }
      setTriedSubmit(true);
      if (!bankAccount.ok) {
        notify(
          bankAccount.field === "bank"
            ? td("drv.pay.bankInvalid")
            : bankAccount.field === "account_number" && bankEntry
              ? td("drv.pay.accountNumberInvalid", {
                  length: lengthText,
                  bank: bankEntry.label,
                })
              : td("drv.pay.accountHolderInvalid"),
        );
        return;
      }
      if (
        !confirm(
          td("drv.pay.confirm", {
            amount: rupiah(value),
            bank: bankAccount.bank_name,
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
          bank_code: bankAccount.bank_code,
          account_number: bankAccount.account_number,
          account_holder: bankAccount.account_holder,
        },
      });
      if (r.ok) {
        notify(td("drv.pay.success", { amount: rupiah(value) }));
        setAmount("");
        setBankCode("");
        setAccountNumber("");
        setAccountHolder("");
        setTriedSubmit(false);
        await load();
      } else {
        notify(
          `${td("drv.pay.failed")}: ${r.error === "unavailable" ? td("drv.pay.unavailable") : r.error}`,
        );
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // Batalkan permintaan REQUESTED sendiri: reserve lepas seketika
  // di server (saldo efektif kembali), lalu muat ulang angka +
  // riwayat dari GET supaya yang tampil persis keadaan server.
  async function cancelActive() {
    if (!activePayout || busyRef.current) return;
    busyRef.current = true;
    try {
      if (
        !confirm(
          td("drv.pay.cancelConfirm", { amount: rupiah(activePayout.amount) }),
        )
      )
        return;
      setCancelling(true);
      setMsg("");
      const r = await apiFetch(
        `/drivers/me/payouts/${activePayout.id}/cancel`,
        { method: "POST", body: {} },
      );
      if (r.ok) {
        notify(
          td("drv.pay.cancelSuccess", { amount: rupiah(activePayout.amount) }),
        );
        await load();
      } else {
        notify(
          td("drv.pay.cancelFailed", {
            error:
              r.error === "unavailable" ? td("drv.pay.unavailable") : r.error,
          }),
        );
        // Status mungkin sudah berubah di server (mis. baru
        // diproses admin) — segarkan supaya tampilan jujur.
        await load();
      }
    } finally {
      busyRef.current = false;
      setCancelling(false);
    }
  }

  return (
    <div className="drv2-subscreen">
      <header className="drv2-subscreen-head">
        <button
          type="button"
          className="drv2-subscreen-back"
          disabled={busy}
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
            {!canRequest && <p className="drv2-pay-msg">{td("drv.pay.pendingNote")}</p>}
            {inactiveDriver && <p className="drv2-pay-note">{td("drv.pay.inactiveNote")}</p>}
            {hasActive && (
              <div className="drv2-pay-active">
                <p className="drv2-pay-msg">{td("drv.pay.hasActive")}</p>
                <p className="drv2-pay-note">{td("drv.pay.processNote")}</p>
                {activePayout && (
                  <button
                    type="button"
                    className="drv2-btn-ghost drv2-btn-block"
                    disabled={cancelling || busy}
                    onClick={cancelActive}
                  >
                    {cancelling ? td("drv.pay.cancelling") : td("drv.pay.cancel")}
                  </button>
                )}
              </div>
            )}
            {!hasActive && canRequest && (
              <div className="drv2-pay-form">
                <div className="drv2-pay-field">
                  <label htmlFor="drv2-pay-amount">{td("drv.pay.amount")}</label>
                  <input
                    id="drv2-pay-amount"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    aria-invalid={amountFormatError || undefined}
                    disabled={busy}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={String(min)}
                  />
                  {amountFormatError && (
                    <p className="drv2-topup-error">{td("drv.pay.amountFormat")}</p>
                  )}
                </div>
                <div className="drv2-pay-field">
                  <label htmlFor="drv2-pay-bank">{td("drv.pay.bankName")}</label>
                  <select
                    id="drv2-pay-bank"
                    value={bankCode}
                    disabled={busy}
                    aria-invalid={bankError ? true : undefined}
                    onChange={(e) => setBankCode(e.target.value)}
                  >
                    <option value="">{td("drv.pay.bankChoose")}</option>
                    {DRIVER_PAYOUT_BANKS.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                  {bankError && <p className="drv2-topup-error">{bankError}</p>}
                </div>
                <div className="drv2-pay-field">
                  <label htmlFor="drv2-pay-account">{td("drv.pay.accountNumber")}</label>
                  <input
                    id="drv2-pay-account"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={24}
                    value={accountNumber}
                    disabled={busy}
                    aria-invalid={accountError ? true : undefined}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder={td("drv.pay.accountNumberPh")}
                  />
                  {bankEntry && !accountError && (
                    <p className="drv2-pay-note">
                      {td("drv.pay.accountNumberHint", { length: lengthText })}
                    </p>
                  )}
                  {accountError && <p className="drv2-topup-error">{accountError}</p>}
                </div>
                <div className="drv2-pay-field">
                  <label htmlFor="drv2-pay-holder">{td("drv.pay.accountHolder")}</label>
                  <input
                    id="drv2-pay-holder"
                    type="text"
                    maxLength={100}
                    value={accountHolder}
                    disabled={busy}
                    aria-invalid={holderError ? true : undefined}
                    onChange={(e) => setAccountHolder(e.target.value)}
                    placeholder={td("drv.pay.accountHolderPh")}
                  />
                  {holderError && <p className="drv2-topup-error">{holderError}</p>}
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
            {pageHistoryHasMore(payoutsMeta) && (
              <>
                <button
                  type="button"
                  className="drv2-btn-ghost drv2-btn-block"
                  disabled={loadingMorePayouts}
                  onClick={loadMorePayouts}
                >
                  {loadingMorePayouts ? td("drv.earn.loadingMore") : td("drv.earn.loadMore")}
                </button>
                {loadMorePayoutsError && (
                  <p className="drv2-earn-empty" role="alert">{td("drv.earn.loadMoreFailed")}</p>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
