"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { rupiah } from "../../lib/fares";
import ServiceIcon from "../../components/ServiceIcon";
import {
  getSession, getBalance, setBalance, getMutations, addMutation,
  TOPUP_MIN, TOPUP_MAX,
} from "../../lib/dashboard";
import { apiFetch, customerHeaders, formatDateTime } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";

// Tab Dompet dashboard: saldo dibaca dari GET /api/tinulung/wallet
// (saldo bersama Bakulanku × Tinulung di server). Bila API belum
// menjawab, tampilkan saldo lokal lama + catatan jujur bahwa saldo
// belum tersinkron. Riwayat mutasi dibaca dari
// GET /api/tinulung/wallet/transactions (ledger server, paginasi);
// bila endpoint itu belum menjawab, tampilkan mutasi perangkat lama
// + catatan jujur. Top up TETAP simulasi lokal + label jelas —
// gateway belum terhubung. Poin dibaca dari GET /api/tinulung/points
// (daftar +100; order SELESAI +1 per Rp1.000; tukar 100 poin =
// Rp1.000 Saldo, min. 100, kelipatan 100). Bila API poin belum
// menjawab, bagian Tukar Poin tetap tampil tapi tombol nonaktif —
// tidak pernah menampilkan angka poin contoh.
export default function DashboardDompet() {
  const { lang, t } = useLanguage();
  const router = useRouter();
  const [balance, setBalanceState] = useState(0);
  const [synced, setSynced] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mutations, setMutations] = useState([]);
  const [serverTx, setServerTx] = useState(null); // null = API belum menjawab / gagal
  const [txLoading, setTxLoading] = useState(true);
  const [amount, setAmount] = useState(50000);
  const [method, setMethod] = useState("QRIS");
  const [msg, setMsg] = useState("");
  // Poin (GET /points): null = belum dimuat / gagal — jangan tampilkan 0.
  const [points, setPoints] = useState(null);
  const [pointsLoading, setPointsLoading] = useState(true);
  const [pointsError, setPointsError] = useState(false);
  const [redeemPoints, setRedeemPoints] = useState(100);
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemMsg, setRedeemMsg] = useState("");
  const [redeemMsgErr, setRedeemMsgErr] = useState(false);
  // Tarik saldo (GET/POST /wallet/payouts): null = belum dimuat/gagal.
  const [payoutData, setPayoutData] = useState(null);
  const [payoutLoading, setPayoutLoading] = useState(true);
  const [payoutDown, setPayoutDown] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutBank, setPayoutBank] = useState("");
  const [payoutAccount, setPayoutAccount] = useState("");
  const [payoutHolder, setPayoutHolder] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutMsg, setPayoutMsg] = useState("");
  const [payoutMsgErr, setPayoutMsgErr] = useState(false);

  useEffect(() => {
    if (!getSession()) { router.replace("/dashboard/masuk"); return; }
    let cancelled = false;
    setMutations(getMutations());
    apiFetch("/wallet", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setLoading(false);
      if (r.ok) {
        const d = r.data || {};
        const v = d.balance ?? d.saldo;
        if (typeof v === "number" && v >= 0) {
          setBalanceState(v);
          setSynced(true);
        } else {
          setBalanceState(getBalance());
        }
      } else {
        setBalanceState(getBalance());
      }
    });
    // Riwayat mutasi server (ledger). Gagal -> null -> fallback lokal.
    apiFetch("/wallet/transactions?limit=20", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setTxLoading(false);
      if (r.ok && Array.isArray(r.data?.transactions)) setServerTx(r.data.transactions);
      else setServerTx(null);
    });
    // Saldo poin (GET /points). Gagal -> tetap tampil, tombol nonaktif.
    apiFetch("/points", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setPointsLoading(false);
      if (r.ok && typeof r.data?.points_balance === "number") {
        setPoints(r.data.points_balance);
      } else {
        setPoints(null);
        setPointsError(true);
      }
    });
    // Penarikan saldo (GET /wallet/payouts). Gagal -> bagian tetap
    // tampil dengan catatan jujur, form disembunyikan.
    apiFetch("/wallet/payouts", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setPayoutLoading(false);
      if (r.ok) {
        setPayoutData(r.data);
        setPayoutDown(false);
      } else setPayoutDown(true);
    });
    return () => { cancelled = true; };
  }, [router]);

  function loadPayouts() {
    return apiFetch("/wallet/payouts", { headers: customerHeaders() }).then((r) => {
      if (r.ok) {
        setPayoutData(r.data);
        setPayoutDown(false);
      } else setPayoutDown(true);
    });
  }

  // Muat ulang saldo uang + riwayat + poin setelah penukaran berhasil.
  function refreshAfterRedeem() {
    apiFetch("/wallet", { headers: customerHeaders() }).then((r) => {
      if (r.ok) {
        const v = r.data?.balance ?? r.data?.saldo;
        if (typeof v === "number" && v >= 0) {
          setBalanceState(v);
          setSynced(true);
        }
      }
    });
    apiFetch("/wallet/transactions?limit=20", { headers: customerHeaders() }).then((r) => {
      if (r.ok && Array.isArray(r.data?.transactions)) setServerTx(r.data.transactions);
    });
    apiFetch("/points", { headers: customerHeaders() }).then((r) => {
      if (r.ok && typeof r.data?.points_balance === "number") {
        setPoints(r.data.points_balance);
        setPointsError(false);
      }
    });
  }

  const numLocale = lang === "en" ? "en-US" : "id-ID";
  // Aturan tukar poin: 100 poin = Rp1.000 Saldo, min. 100, kelipatan 100.
  const redeemValid =
    typeof points === "number" &&
    !pointsError &&
    Number.isInteger(redeemPoints) &&
    redeemPoints >= 100 &&
    redeemPoints % 100 === 0 &&
    redeemPoints <= points;
  const redeemRupiah =
    Number.isFinite(redeemPoints) && redeemPoints > 0
      ? Math.floor(redeemPoints / 100) * 1000
      : 0;

  async function redeem(e) {
    e.preventDefault();
    if (!redeemValid || redeemBusy) return;
    setRedeemBusy(true);
    setRedeemMsg("");
    setRedeemMsgErr(false);
    const idempotencyKey =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `redeem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const r = await apiFetch("/points/redeem", {
      method: "POST",
      headers: customerHeaders(),
      body: { points: redeemPoints, idempotency_key: idempotencyKey },
    });
    setRedeemBusy(false);
    if (!r.ok) {
      const friendly =
        r.error === "unavailable" || r.error === "not-configured"
          ? t("dash.wallet.redeem.unavailable")
          : r.error;
      setRedeemMsg(friendly || t("dash.wallet.redeem.failed"));
      setRedeemMsgErr(true);
      return;
    }
    const d = r.data || {};
    const pts = d.points ?? redeemPoints;
    const rp = d.rupiah ?? redeemRupiah;
    const left = d.points_balance ?? (typeof points === "number" ? points - redeemPoints : null);
    if (typeof d.points_balance === "number") setPoints(d.points_balance);
    if (typeof d.balance === "number") {
      setBalanceState(d.balance);
      setSynced(true);
    }
    refreshAfterRedeem();
    setRedeemPoints(100);
    setRedeemMsg(
      t("dash.wallet.redeem.success")
        .replace("{points}", pts.toLocaleString(numLocale))
        .replace("{rupiah}", rupiah(rp)) +
        (typeof left === "number" ? t("dash.wallet.redeem.left").replace("{points}", left.toLocaleString(numLocale)) : ""),
    );
  }

  // Tarik saldo: min dari server (Rp25.000), maks = saldo server,
  // satu permintaan PENDING, tanpa biaya penarikan.
  const payoutMin = Number(payoutData?.payout_min) || 25000;
  const payoutBalance =
    typeof payoutData?.balance === "number" ? payoutData.balance : balance;
  const payoutHasActive = Boolean(payoutData?.has_active_request);
  const payoutList = Array.isArray(payoutData?.payouts) ? payoutData.payouts : [];
  const payoutStatusLabel = (code) =>
    code === "PAID"
      ? t("dash.wallet.payout.statusPaid")
      : code === "REJECTED"
        ? t("dash.wallet.payout.statusRejected")
        : t("dash.wallet.payout.statusPending");
  // Nomor rekening di riwayat ditampilkan tersensor (4 digit terakhir).
  const maskAccount = (num) => {
    const s = String(num || "");
    return s.length > 4 ? `••••${s.slice(-4)}` : s;
  };

  async function submitPayout(e) {
    e.preventDefault();
    if (payoutBusy) return;
    const value = Number(String(payoutAmount).replace(/[^0-9]/g, ""));
    if (!Number.isInteger(value) || value < payoutMin || value > payoutBalance) {
      setPayoutMsg(t("dash.wallet.payout.amountInvalid").replace("{min}", rupiah(payoutMin)));
      setPayoutMsgErr(true);
      return;
    }
    if (!payoutBank.trim() || !payoutAccount.trim() || !payoutHolder.trim()) {
      setPayoutMsg(t("dash.wallet.payout.bankRequired"));
      setPayoutMsgErr(true);
      return;
    }
    if (
      !confirm(
        t("dash.wallet.payout.confirm")
          .replace("{amount}", rupiah(value))
          .replace("{bank}", payoutBank.trim())
          .replace("{account}", payoutAccount.trim())
          .replace("{holder}", payoutHolder.trim()),
      )
    )
      return;
    setPayoutBusy(true);
    setPayoutMsg("");
    setPayoutMsgErr(false);
    const r = await apiFetch("/wallet/payouts", {
      method: "POST",
      headers: customerHeaders(),
      body: {
        amount: value,
        bank_name: payoutBank.trim(),
        account_number: payoutAccount.trim(),
        account_holder: payoutHolder.trim(),
      },
    });
    setPayoutBusy(false);
    if (r.ok) {
      setPayoutMsg(t("dash.wallet.payout.success").replace("{amount}", rupiah(value)));
      setPayoutAmount("");
      setPayoutBank("");
      setPayoutAccount("");
      setPayoutHolder("");
      await loadPayouts();
    } else {
      const friendly =
        r.error === "unavailable" || r.error === "not-configured"
          ? t("dash.wallet.payout.unavailable")
          : r.error;
      setPayoutMsg(`${t("dash.wallet.payout.failed")}: ${friendly || ""}`);
      setPayoutMsgErr(true);
    }
  }

  function topup(e) {
    e.preventDefault();
    if (!amount || amount < TOPUP_MIN || amount > TOPUP_MAX) {
      setMsg(t("dash.wallet.topUpRange").replace("{min}", TOPUP_MIN.toLocaleString(numLocale)).replace("{max}", TOPUP_MAX.toLocaleString(numLocale)));
      return;
    }
    // Top-up masih simulasi lokal (gateway belum terhubung) — dicatat
    // di perangkat saja, bukan ke server.
    const next = getBalance() + amount;
    setBalance(next);
    addMutation({ kind: "topup", label: t("dash.wallet.tx.topupLabel").replace("{method}", method), amount, pay: method });
    if (!synced) setBalanceState(next);
    setMutations(getMutations());
    setMsg(t("dash.wallet.topUpRecorded").replace("{amount}", rupiah(amount)).replace("{balance}", rupiah(next)));
  }

  return (
    <>
      <h1>{t("dash.wallet.title")}</h1>
      <p className="lead">{t("dash.wallet.lead")}</p>
      {/* Kartu saldo: gradasi identitas Tinulung #274BA7 -> #1B9BFF
          (penyelarasan Figma 11 Des 2026, Kelompok D) — menimpa navy
          lama .wallet-hero di globals.css tanpa mengubah susunan
          kartu; saldo putih besar, aksi pill. */}
      <div className="wallet-hero" style={{ background: "linear-gradient(135deg, var(--grad1), var(--grad2))" }}>
        <p className="wallet-hero-label">
          <ServiceIcon name="wallet" size={22} /> {t("dash.wallet.balanceLabel")}
        </p>
        {loading && <p className="wallet-balance">{t("dash.wallet.loadingBalance")}</p>}
        {!loading && <p className="wallet-balance">{rupiah(balance)}</p>}
        <p className="wallet-hero-sub">{t("dash.wallet.sharedBalance")}</p>
        {!loading && !synced && (
          <p className="wallet-hero-sub">
            {t("dash.wallet.notSynced")}
          </p>
        )}
        {synced && (
          <p className="wallet-hero-sub">
            {t("dash.wallet.synced")}
          </p>
        )}
        <div className="wallet-hero-actions">
          <a className="btn btn-light" href="#topup">{t("dash.wallet.topUp")}</a>
          <a className="btn btn-outline-light" href="#riwayat">{t("dash.wallet.history")}</a>
        </div>
      </div>
      <div className="card" id="topup">
        <form onSubmit={topup}>
          <div className="field"><label>{t("dash.wallet.topUpAmount")}</label><input type="number" min={TOPUP_MIN} max={TOPUP_MAX} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
          <div className="field">
            <label>{t("dash.wallet.method")}</label>
            <div className="chips">
              {["QRIS", "Transfer", "E-Wallet"].map((m) => (
                <button type="button" key={m} className={"chip" + (method === m ? " active" : "")} aria-pressed={method === m} onClick={() => setMethod(m)}>{m}</button>
              ))}
            </div>
          </div>
          <button className="btn" type="submit" style={{ width: "100%" }}>{t("dash.wallet.topUpBtn")}</button>
          <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}>{t("dash.wallet.topUpSim")}</p>
        </form>
        {msg && <p>{msg}</p>}
      </div>
      {/* Tukar Poin — 100 poin = Rp1.000 Saldo, min. 100, kelipatan 100.
          Saldo poin ASLI dari GET /points; gagal -> tombol nonaktif. */}
      <div className="card" id="tukar-poin">
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <img src="/tinulung-poin.png" alt="Poin Tinulung" width={40} height={40} style={{ objectFit: "contain", flexShrink: 0 }} />
          <h2 style={{ margin: 0 }}>{t("dash.wallet.redeem.title")}</h2>
        </div>
        <p>
          {pointsLoading
            ? t("dash.wallet.redeem.loading")
            : pointsError
              ? t("dash.wallet.redeem.error")
              : t("dash.wallet.redeem.balance").replace("{points}", points.toLocaleString(numLocale))}
        </p>
        <form onSubmit={redeem}>
          <div className="field">
            <label htmlFor="redeem-points">{t("dash.wallet.redeem.amountLabel")}</label>
            <input
              id="redeem-points"
              type="number"
              min={100}
              step={100}
              value={redeemPoints}
              onChange={(e) => setRedeemPoints(Number(e.target.value))}
              disabled={pointsLoading || pointsError}
            />
          </div>
          <div className="field">
            <label>{t("dash.wallet.redeem.quick")}</label>
            <div className="chips">
              {[100, 200, 500, 1000].map((p) => (
                <button
                  type="button"
                  key={p}
                  className={"chip" + (redeemPoints === p ? " active" : "")}
                  aria-pressed={redeemPoints === p}
                  disabled={pointsLoading || pointsError}
                  onClick={() => setRedeemPoints(p)}
                >
                  {p.toLocaleString(numLocale)}
                </button>
              ))}
            </div>
          </div>
          <p>
            {Number.isFinite(redeemPoints) && redeemPoints > 0
              ? t("dash.wallet.redeem.preview").replace("{points}", redeemPoints.toLocaleString(numLocale)).replace("{rupiah}", rupiah(redeemRupiah))
              : t("dash.wallet.redeem.enterAmount")}
          </p>
          <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            {t("dash.wallet.redeem.rule")}
          </p>
          {!redeemValid && !pointsLoading && !pointsError && (
            <p style={{ fontSize: "0.85rem" }}>
              {typeof points === "number" && redeemPoints > points
                ? t("dash.wallet.redeem.exceeds")
                : t("dash.wallet.redeem.invalid")}
            </p>
          )}
          <button
            className="btn"
            type="submit"
            style={{ width: "100%" }}
            disabled={!redeemValid || redeemBusy}
          >
            {redeemBusy ? t("dash.wallet.redeem.busy") : t("dash.wallet.redeem.btn")}
          </button>
        </form>
        {redeemMsg && (
          <p role="alert" className={`auth-msg ${redeemMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
            {redeemMsg}
          </p>
        )}
      </div>
      {/* Tarik Saldo — min Rp25.000, tanpa biaya, satu permintaan
          PENDING; diproses admin (transfer manual), saldo terpotong
          saat admin menandai dibayar. API: /wallet/payouts. */}
      <div className="card" id="tarik-saldo">
        <h2 style={{ marginTop: 0 }}>{t("dash.wallet.payout.title")}</h2>
        {payoutLoading ? (
          <p>{t("dash.wallet.payout.loading")}</p>
        ) : payoutDown ? (
          <p>{t("dash.wallet.payout.unavailable")}</p>
        ) : (
          <>
            <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
              {t("dash.wallet.payout.lead").replace("{min}", rupiah(payoutMin))}
            </p>
            {payoutHasActive ? (
              <p>{t("dash.wallet.payout.hasActive")}</p>
            ) : (
              <form onSubmit={submitPayout}>
                <div className="field">
                  <label htmlFor="payout-amount">{t("dash.wallet.payout.amount")}</label>
                  <input
                    id="payout-amount"
                    type="number"
                    inputMode="numeric"
                    min={payoutMin}
                    max={payoutBalance}
                    value={payoutAmount}
                    onChange={(e) => setPayoutAmount(e.target.value)}
                    placeholder={String(payoutMin)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="payout-bank">{t("dash.wallet.payout.bankName")}</label>
                  <input
                    id="payout-bank"
                    type="text"
                    maxLength={100}
                    value={payoutBank}
                    onChange={(e) => setPayoutBank(e.target.value)}
                    placeholder={t("dash.wallet.payout.bankNamePh")}
                  />
                </div>
                <div className="field">
                  <label htmlFor="payout-account">{t("dash.wallet.payout.accountNumber")}</label>
                  <input
                    id="payout-account"
                    type="text"
                    inputMode="numeric"
                    maxLength={50}
                    value={payoutAccount}
                    onChange={(e) => setPayoutAccount(e.target.value)}
                    placeholder={t("dash.wallet.payout.accountNumberPh")}
                  />
                </div>
                <div className="field">
                  <label htmlFor="payout-holder">{t("dash.wallet.payout.accountHolder")}</label>
                  <input
                    id="payout-holder"
                    type="text"
                    maxLength={100}
                    value={payoutHolder}
                    onChange={(e) => setPayoutHolder(e.target.value)}
                    placeholder={t("dash.wallet.payout.accountHolderPh")}
                  />
                </div>
                <button
                  className="btn"
                  type="submit"
                  style={{ width: "100%", minHeight: 44 }}
                  disabled={payoutBusy || payoutBalance < payoutMin}
                >
                  {payoutBusy ? t("dash.wallet.payout.sending") : t("dash.wallet.payout.submit")}
                </button>
                {payoutBalance < payoutMin && (
                  <p style={{ fontSize: "0.85rem" }}>
                    {t("dash.wallet.payout.belowMin").replace("{min}", rupiah(payoutMin))}
                  </p>
                )}
              </form>
            )}
            {payoutMsg && (
              <p role="alert" className={`auth-msg ${payoutMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
                {payoutMsg}
              </p>
            )}
            <h3 style={{ marginBottom: "0.25rem" }}>{t("dash.wallet.payout.historyTitle")}</h3>
            {payoutList.length === 0 && <p>{t("dash.wallet.payout.noPayouts")}</p>}
            {payoutList.map((p) => (
              <p key={p.id} style={{ fontSize: "0.9rem", margin: "0.25rem 0" }}>
                {formatDateTime(p.created_at, lang)} ·{" "}
                <strong>{rupiah(p.amount)}</strong> · {p.bank_name}{" "}
                {maskAccount(p.account_number)} · {payoutStatusLabel(p.status)}
                {p.admin_note ? ` · ${p.admin_note}` : ""}
              </p>
            ))}
          </>
        )}
      </div>
      <h2 id="riwayat">{t("dash.wallet.tx.title")}</h2>
      {txLoading && <p>{t("dash.wallet.tx.loading")}</p>}
      {!txLoading && serverTx && (
        <>
          <p style={{ fontSize: "0.85rem" }}>{t("dash.wallet.tx.serverNote")}</p>
          {serverTx.length === 0 && <p>{t("dash.wallet.tx.empty")}</p>}
          <div className="tx-list">
            {serverTx.map((tx) => (
              <div className="tx-row" key={tx.id}>
                <span className="tx-row-icon"><ServiceIcon name="wallet" size={20} /></span>
                <span className="tx-row-body">
                  <strong>{tx.description || tx.ref_type || tx.entry_type || t("dash.wallet.tx.fallback")}</strong>
                  <span>{new Date(tx.created_at).toLocaleString(numLocale)}</span>
                </span>
                <span className={`tx-row-amt ${tx.amount >= 0 ? "pos" : "neg"}`}>
                  {tx.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(tx.amount))}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {!txLoading && !serverTx && (
        <>
          <p style={{ fontSize: "0.85rem" }}>{t("dash.wallet.tx.localNote")}</p>
          {mutations.length === 0 && <p>{t("dash.wallet.tx.empty")}</p>}
          <div className="tx-list">
            {mutations.map((m) => (
              <div className="tx-row" key={m.id}>
                <span className="tx-row-icon"><ServiceIcon name="wallet" size={20} /></span>
                <span className="tx-row-body">
                  <strong>{m.label}</strong>
                  <span>{new Date(m.at).toLocaleString(numLocale)}{m.pay ? ` · ${m.pay}` : ""}</span>
                </span>
                <span className={`tx-row-amt ${m.amount >= 0 ? "pos" : "neg"}`}>
                  {m.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(m.amount))}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
