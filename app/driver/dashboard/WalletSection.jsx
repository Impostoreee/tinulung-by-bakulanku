"use client";
import { useRef, useState } from "react";
import { rupiah } from "../../lib/services-public";
import { apiFetch } from "../../lib/tinulung-api";
import {
  parseRupiahAmount,
  isAmountFormatError,
} from "../../lib/tinulung-rupiah-amount";
import { createTopupAttempt } from "../../lib/tinulung-topup-attempt";
import { driverCanTopup } from "../../lib/tinulung-driver-payout-account";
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
// Top up hanya driver APPROVED (poin 3): status dikenal bukan
// APPROVED -> panel menampilkan catatan jujur dan form mati;
// server menegakkan aturan yang sama (403 DRIVER_NOT_APPROVED).
const TOPUP_PRESETS = [10000, 25000, 50000, 100000];
const TOPUP_MIN = 10000;
const TOPUP_MAX = 10000000;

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
export function TopUpPanel({ earnings = null, driverStatus = null, onBack = null, onNotify = null, onChanged = null }) {
  const td = useTd();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  // Satu percobaan top up = satu kunci idempotensi yang stabil
  // selama nominalnya sama (tinulung-topup-attempt.js). Retry
  // sesudah gagal jaringan memakai kunci yang SAMA sehingga server
  // me-replay hasil lama, bukan mendebit dua kali. Kunci baru hanya
  // sesudah sukses terkonfirmasi atau nominal berubah.
  const attemptRef = useRef(null);
  if (attemptRef.current === null) attemptRef.current = createTopupAttempt();

  const notify = (text) => {
    if (onNotify) onNotify(text);
    else setMsg(text);
  };

  const accountBalance =
    earnings?.account_balance != null ? Number(earnings.account_balance) || 0 : null;
  // Parsing ketat bersama server: "25.000" sah; "10000.5",
  // "-50000", "1e5", huruf/simbol ditolak dengan pesan jelas —
  // tidak lagi dibuang diam-diam menjadi angka lain.
  const parsed = parseRupiahAmount(amount);
  const value = parsed.ok ? parsed.amount : 0;
  const formatError =
    String(amount).trim() !== "" && isAmountFormatError(parsed);
  const belowMin = parsed.ok && value > 0 && value < TOPUP_MIN;
  const aboveMax = parsed.ok && value > TOPUP_MAX;
  const insufficient =
    accountBalance != null && parsed.ok && value > 0 && value > accountBalance;
  // Status belum dikenal (null/kosong, data belum termuat): jangan
  // memblokir palsu — server yang memutuskan. Status dikenal bukan
  // APPROVED: top up mati dengan catatan jujur.
  const topupBlocked = Boolean(driverStatus) && !driverCanTopup(driverStatus);
  const canSubmit =
    !topupBlocked &&
    parsed.ok && value >= TOPUP_MIN && !aboveMax && !insufficient && !busy;

  async function submitTopUp() {
    const attempt = attemptRef.current;
    // Kunci sinkron: klik kedua sebelum tombol ter-render disabled
    // langsung ditolak, bukan menunggu state busy.
    if (!attempt.begin()) return;
    try {
      if (!canSubmit) return;
      if (!confirm(td("drv.topup.confirm", { amount: rupiah(value) }))) return;
      setBusy(true);
      setMsg("");
      const r = await apiFetch("/drivers/me/deposit-topup", {
        method: "POST",
        body: { amount: value, idempotency_key: attempt.keyFor(value) },
      });
      if (r.ok) {
        // Sukses terkonfirmasi (termasuk replay idempoten): percobaan
        // selesai, top up berikutnya memakai kunci baru.
        attempt.clear(value);
        notify(td("drv.topup.success", { amount: rupiah(value) }));
        setAmount("");
        if (onChanged) onChanged();
        if (onBack) onBack();
      } else if (r.status === 409) {
        // Kunci sudah tercatat dengan nominal lain: percobaan ini
        // tidak akan pernah bisa memakai kunci itu lagi.
        attempt.clear(value);
        notify(td("drv.topup.failed", { error: r.error }));
      } else if (
        r.status === 402 ||
        /INSUFFICIENT/i.test(String(r.error || "")) ||
        /INSUFFICIENT/i.test(String(r.data?.code || r.data?.error || ""))
      ) {
        // Belum tercatat di server; kunci yang sama tetap aman
        // dipakai lagi sesudah saldo akun cukup.
        notify(td("drv.topup.insufficient", { amount: rupiah(value) }));
      } else {
        // Gagal jaringan / server: hasil belum tentu belum tercatat,
        // jadi kunci TIDAK diganti — retry adalah percobaan yang sama.
        notify(
          r.error === "unavailable"
            ? td("drv.topup.retrySame")
            : td("drv.topup.failed", { error: r.error }),
        );
      }
    } finally {
      attempt.end();
      setBusy(false);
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
        <h2 className="drv2-subscreen-title">{td("drv.topup.title")}</h2>
      </header>
      <div className="drv2-subscreen-body">
        <p className="drv2-topup-lead">{td("drv.topup.lead")}</p>
        {topupBlocked && (
          <p className="drv2-pay-msg">{td("drv.topup.notApproved")}</p>
        )}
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
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={formatError || undefined}
            disabled={busy || topupBlocked}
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
              className={"drv2-topup-preset" + (parsed.ok && value === v ? " on" : "")}
              aria-pressed={parsed.ok && value === v}
              disabled={busy || topupBlocked}
              onClick={() => setAmount(String(v))}
            >
              {rupiah(v)}
            </button>
          ))}
        </div>
        <p className="drv2-topup-after">{td("drv.topup.afterNote")}</p>
        <p className="drv2-topup-after">{td("drv.topup.minNote", { min: rupiah(TOPUP_MIN), max: rupiah(TOPUP_MAX) })}</p>
        {formatError && (
          <p className="drv2-topup-error">{td("drv.topup.amountFormat")}</p>
        )}
        {belowMin && (
          <p className="drv2-topup-error">{td("drv.topup.minError", { min: rupiah(TOPUP_MIN) })}</p>
        )}
        {aboveMax && (
          <p className="drv2-topup-error">{td("drv.topup.maxError", { max: rupiah(TOPUP_MAX) })}</p>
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
