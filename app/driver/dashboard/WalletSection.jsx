"use client";
import { useState } from "react";
import { rupiah } from "../../lib/fares";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";

// Saldo driver dua kantong di Pendapatan — tampilan 100% pratinjau
// final (Andrea 11 Des 2026): kartu dua baris tanpa judul/keterangan
// di atasnya, "Saldo" (ikon kartu, badge hijau Bisa ditarik) dan
// "Saldo bonus" (ikon hadiah, badge kuning Tidak bisa ditarik),
// tanpa deskripsi di bawah nama kantong. Angka dari
// GET /drivers/me/earnings (wallet, bonus, promo, account_balance).
// Top up adalah layar/panel tersendiri (TopUpPanel di bawah):
// panah kembali + judul "Top up Saldo" tanpa chip ×, kartu sumber
// Saldo akun Tinulung/Bakulanku, input nominal + chip preset,
// minimal Rp10.000, tombol pill "Top up dari Saldo".
// POST /drivers/me/deposit-topup {amount, idempotency_key} dari
// saldo akun yang sama, masuk ke Saldo; top up QRIS menyusul.
// Umpan balik lewat bubble toast dashboard (onNotify).
const TOPUP_PRESETS = [10000, 25000, 50000, 100000];
const TOPUP_MIN = 10000;

function useTd() {
  const { lang } = useLanguage();
  return (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars)
      for (const [k, v] of Object.entries(vars))
        s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
}

function CardIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="3" />
      <path d="M2.5 10h19" />
      <path d="M6 15h4" />
    </svg>
  );
}

function GiftIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8" />
      <path d="M12 8v13" />
      <path d="M12 8a3 3 0 1 1 3-3c0 2-3 3-3 3Z" />
      <path d="M12 8a3 3 0 1 0-3-3c0 2 3 3 3 3Z" />
    </svg>
  );
}

// Dua baris kantong persis pratinjau — dipakai kartu Pendapatan dan
// rincian panel Tarik saldo.
export function PocketRows({ wallet = null, bonus = null }) {
  const td = useTd();
  return (
    <div className="drv2-pockets">
      <div className="drv2-pocket">
        <span className="drv2-pocket-icon is-wallet" aria-hidden="true">
          <CardIcon />
        </span>
        <span className="drv2-pocket-name">{td("drv.bal.wallet")}</span>
        <span className="drv2-pocket-right">
          <span className="drv2-pocket-amount">
            {wallet != null ? rupiah(wallet) : "—"}
          </span>
          <span className="drv2-pocket-badge ok">{td("drv.bal.walletBadge")}</span>
        </span>
      </div>
      <div className="drv2-pocket">
        <span className="drv2-pocket-icon is-bonus" aria-hidden="true">
          <GiftIcon />
        </span>
        <span className="drv2-pocket-name">{td("drv.bal.bonus")}</span>
        <span className="drv2-pocket-right">
          <span className="drv2-pocket-amount">
            {bonus != null ? rupiah(bonus) : "—"}
          </span>
          <span className="drv2-pocket-badge warn">{td("drv.bal.bonusBadge")}</span>
        </span>
      </div>
    </div>
  );
}

// Kartu kantong + tombol masuk panel Top up / Tarik saldo di
// Pendapatan (setelah grafik, sebelum Order terakhir — urutan
// pratinjau final).
export default function WalletSection({ earnings = null, onTopUp = null, onPayout = null }) {
  const td = useTd();
  const wallet = earnings?.wallet != null ? Number(earnings.wallet) || 0 : null;
  const bonus = earnings?.bonus != null ? Number(earnings.bonus) || 0 : null;
  const promo = earnings?.promo || null;
  const payoutReserve =
    earnings?.payout_reserve != null ? Number(earnings.payout_reserve) || 0 : 0;

  return (
    <section className="drv2-wallet" aria-label={td("drv.bal.wallet")}>
      <PocketRows wallet={wallet} bonus={bonus} />
      {payoutReserve > 0 && (
        <p className="drv2-pay-note">
          {td("drv.bal.payoutReserve", { amount: rupiah(payoutReserve) })}
        </p>
      )}
      {promo?.received && Number(promo.amount) > 0 && (
        <p className="drv2-pay-note">
          {td("drv.bal.promoReceived", { amount: rupiah(promo.amount) })}
        </p>
      )}
      <div className="drv2-wallet-actions">
        <button type="button" className="drv2-btn-primary" onClick={() => onTopUp && onTopUp()}>
          {td("drv.topup.title")}
        </button>
        <button type="button" className="drv2-btn-ghost" onClick={() => onPayout && onPayout()}>
          {td("drv.pay.title")}
        </button>
      </div>
    </section>
  );
}

// Panel Top up Saldo tersendiri pola pratinjau: header panah
// kembali + judul (tanpa chip ×), penjelasan, kartu sumber saldo
// akun, label NOMINAL TOP UP (RP), input + chip preset, keterangan
// minimal + pesan merah bila di bawah minimal (tombol mati),
// tombol pill gradasi "Top up dari Saldo".
export function TopUpPanel({ earnings = null, onBack = null, onNotify = null, onChanged = null }) {
  const td = useTd();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const notify = (text) => {
    if (onNotify) onNotify(text);
    else setMsg(text);
  };

  const accountBalance =
    earnings?.account_balance != null ? Number(earnings.account_balance) || 0 : null;
  const value = Number(String(amount).replace(/[^0-9]/g, "")) || 0;
  const belowMin = value > 0 && value < TOPUP_MIN;
  const insufficient =
    accountBalance != null && value > 0 && value > accountBalance;
  const canSubmit = value >= TOPUP_MIN && !insufficient && !busy;

  async function submitTopUp() {
    if (!canSubmit) return;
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
      setAmount("");
      if (onChanged) onChanged();
      if (onBack) onBack();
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
        <h2 className="drv2-subscreen-title">{td("drv.topup.title")}</h2>
      </header>
      <div className="drv2-subscreen-body">
        <p className="drv2-topup-lead">{td("drv.topup.lead")}</p>
        <div className="drv2-topup-source">
          <span className="drv2-pocket-icon is-wallet" aria-hidden="true">
            <CardIcon />
          </span>
          <span className="drv2-topup-source-main">
            <span className="drv2-topup-source-name">{td("drv.topup.sourceTitle")}</span>
            <span className="drv2-topup-source-sub">{td("drv.topup.sourceSub")}</span>
          </span>
          <span className="drv2-topup-source-amount">
            {accountBalance != null ? rupiah(accountBalance) : "—"}
          </span>
        </div>
        <div className="drv2-pay-field drv2-topup-field">
          <label htmlFor="drv2-topup-amount">{td("drv.topup.amountLabel")}</label>
          <input
            id="drv2-topup-amount"
            type="number"
            inputMode="numeric"
            min={TOPUP_MIN}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={td("drv.topup.amountPh")}
          />
        </div>
        <div className="drv2-topup-presets" role="group" aria-label={td("drv.topup.title")}>
          {TOPUP_PRESETS.map((v) => (
            <button
              key={v}
              type="button"
              className={"drv2-topup-preset" + (value === v ? " on" : "")}
              aria-pressed={value === v}
              onClick={() => setAmount(String(v))}
            >
              {rupiah(v)}
            </button>
          ))}
        </div>
        <p className="drv2-topup-after">{td("drv.topup.afterNote")}</p>
        <p className="drv2-topup-after">{td("drv.topup.minNote", { min: rupiah(TOPUP_MIN) })}</p>
        {belowMin && (
          <p className="drv2-topup-error">{td("drv.topup.minError", { min: rupiah(TOPUP_MIN) })}</p>
        )}
        {insufficient && (
          <p className="drv2-topup-error">{td("drv.topup.insufficient", { amount: rupiah(value) })}</p>
        )}
        <button
          type="button"
          className="drv2-btn-primary drv2-btn-block drv2-topup-submit"
          disabled={!canSubmit}
          onClick={submitTopUp}
        >
          {busy ? td("drv.topup.sending") : td("drv.topup.submit")}
        </button>
        {msg && <p className="drv2-pay-msg">{msg}</p>}
      </div>
    </div>
  );
}
