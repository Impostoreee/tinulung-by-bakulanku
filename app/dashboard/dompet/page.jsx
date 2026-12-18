"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { rupiah } from "../../lib/services-public";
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
// + catatan jujur. Top up TETAP simulasi lokal + label simulasi
// jelas di tombol, pesan sukses, dan tiap baris riwayat (inspeksi
// 30) — gateway belum terhubung, saldo server tidak berubah, dan
// mutasi simulasi tidak pernah tampil sebagai riwayat resmi.
// Poin dibaca dari GET /api/tinulung/points (saldo + entri riwayat
// poin ditampilkan apa adanya dari server, inspeksi 22)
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
  // Entri riwayat poin dari GET /points (entries): null = belum
  // dimuat/gagal -> riwayat tidak ditampilkan, bukan daftar contoh.
  const [pointsEntries, setPointsEntries] = useState(null);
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
  // Kunci sinkron anti klik-ganda: state busy baru ter-render
  // sesudah klik kedua bisa masuk, ref menutup celah itu.
  const topupLockRef = useRef(false);
  const redeemLockRef = useRef(false);
  const payoutLockRef = useRef(false);
  const [topupBusy, setTopupBusy] = useState(false);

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
        setPointsEntries(Array.isArray(r.data.entries) ? r.data.entries : []);
      } else {
        setPoints(null);
        setPointsEntries(null);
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
        setPointsEntries(Array.isArray(r.data.entries) ? r.data.entries : []);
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
    if (!redeemValid || redeemBusy || redeemLockRef.current) return;
    redeemLockRef.current = true;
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
    redeemLockRef.current = false;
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
    if (payoutBusy || payoutLockRef.current) return;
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
    payoutLockRef.current = true;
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
    payoutLockRef.current = false;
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

  // Mutasi simulasi perangkat: top-up lokal (kind "topup" lama
  // maupun simulated:true baru) — selalu ditandai simulasi per
  // baris, tidak pernah dicampur ke riwayat resmi server.
  const isSimMutation = (m) => Boolean(m && (m.simulated === true || m.kind === "topup"));
  const simMutations = mutations.filter(isSimMutation);

  function renderLocalMutationRow(m) {
    const sim = isSimMutation(m);
    return (
      <div className="ui-row dm-row-static" key={m.id}>
        <span className={`ui-tile ${m.amount >= 0 ? "ui-tile--green" : "ui-tile--peach"}`}>
          <ServiceIcon name={m.amount >= 0 ? "plus" : "receipt"} size={22} />
        </span>
        <span className="ui-row-main">
          <span className="ui-row-title">{m.label}</span>
          <span className="ui-row-sub">
            {new Date(m.at).toLocaleString(numLocale)}{m.pay ? ` · ${m.pay}` : ""}
            {sim && <span className="dm-sim-badge">{t("dash.wallet.simBadge")}</span>}
          </span>
        </span>
        <span className="ui-row-right">
          <span className={`ui-row-value ${m.amount >= 0 ? "dm-amt-pos" : "dm-amt-neg"}`}>
            {m.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(m.amount))}
          </span>
        </span>
      </div>
    );
  }

  function topup(e) {
    e.preventDefault();
    if (topupLockRef.current) return;
    if (!amount || amount < TOPUP_MIN || amount > TOPUP_MAX) {
      setMsg(t("dash.wallet.topUpRange").replace("{min}", TOPUP_MIN.toLocaleString(numLocale)).replace("{max}", TOPUP_MAX.toLocaleString(numLocale)));
      return;
    }
    // Top-up masih simulasi lokal (gateway belum terhubung) — dicatat
    // di perangkat saja, bukan ke server. Pesan sukses TIDAK menyebut
    // "Saldo sekarang" dari saldo lokal: kartu saldo menampilkan
    // saldo server yang tidak berubah oleh simulasi ini (inspeksi 30).
    topupLockRef.current = true;
    setTopupBusy(true);
    const next = getBalance() + amount;
    setBalance(next);
    addMutation({ kind: "topup", simulated: true, label: t("dash.wallet.tx.topupLabel").replace("{method}", method), amount, pay: method });
    if (!synced) setBalanceState(next);
    setMutations(getMutations());
    setMsg(t("dash.wallet.topUpRecorded").replace("{amount}", rupiah(amount)));
    // Lepas kunci sesudah jeda singkat supaya klik ganda tidak
    // mencatat dua kali; top up berikutnya tetap bisa disengaja.
    setTimeout(() => { topupLockRef.current = false; setTopupBusy(false); }, 800);
  }

  return (
    <div className="ui-page dm-page">
      <div>
        <h1 className="ui-screen-title">{t("dash.wallet.title")}</h1>
        <p className="dm-lead">{t("dash.wallet.lead")}</p>
      </div>
      {/* Kartu saldo pola kartu dompet referensi UI: gradasi biru
          Tinulung radius 18, label + nominal besar, poin asli (hanya
          bila API poin menjawab), baris aksi ikon lingkaran tembus
          pandang + label ke bagian yang sudah ada di halaman ini. */}
      <div className="dm-wallet">
        <p className="dm-wallet-label">
          <ServiceIcon name="wallet" size={20} /> {t("dash.wallet.balanceLabel")}
        </p>
        {loading && <p className="dm-wallet-balance dm-wallet-balance--loading">{t("dash.wallet.loadingBalance")}</p>}
        {!loading && <p className="dm-wallet-balance">{rupiah(balance)}</p>}
        <p className="dm-wallet-sub">{t("dash.wallet.sharedBalance")}</p>
        {!loading && !synced && (
          <p className="dm-wallet-sub">
            {t("dash.wallet.notSynced")}
          </p>
        )}
        {synced && (
          <p className="dm-wallet-sub">
            {t("dash.wallet.synced")}
          </p>
        )}
        {typeof points === "number" && !pointsError && (
          <span className="dm-wallet-points">
            <ServiceIcon name="star" size={16} />
            {t("dash.wallet.redeem.balance").replace("{points}", points.toLocaleString(numLocale))}
          </span>
        )}
        <div className="dm-wallet-actions">
          <a className="dm-wallet-action" href="#topup" aria-label={t("dash.wallet.topUp")}>
            <span className="dm-wallet-action-icon"><ServiceIcon name="plus" size={22} /></span>
            {t("dash.wallet.action.topUp")}
          </a>
          <a className="dm-wallet-action" href="#tarik-saldo" aria-label={t("dash.wallet.payout.title")}>
            <span className="dm-wallet-action-icon"><ServiceIcon name="wallet" size={22} /></span>
            {t("dash.wallet.action.withdraw")}
          </a>
          <a className="dm-wallet-action" href="#tukar-poin" aria-label={t("dash.wallet.redeem.title")}>
            <span className="dm-wallet-action-icon"><ServiceIcon name="star" size={22} /></span>
            {t("dash.wallet.action.redeem")}
          </a>
        </div>
      </div>
      <section className="ui-card dm-anchor" id="topup">
        <div className="dm-section-head">
          <h2 className="ui-section-title">{t("dash.wallet.topUp")}</h2>
          <span className="dm-sim-badge dm-sim-badge--head">{t("dash.wallet.simBadge")}</span>
        </div>
        <form onSubmit={topup}>
          <div className="dm-field">
            <label htmlFor="topup-amount">{t("dash.wallet.topUpAmount")}</label>
            <div className="dm-amount-grid">
              {[10000, 20000, 50000, 100000, 200000, 500000].map((v) => (
                <button
                  type="button"
                  key={v}
                  className={"ui-chip dm-chip-btn" + (amount === v ? " ui-chip--on" : "")}
                  aria-pressed={amount === v}
                  onClick={() => setAmount(v)}
                >
                  {rupiah(v)}
                </button>
              ))}
            </div>
            <input
              id="topup-amount"
              className="ui-field"
              type="number"
              min={TOPUP_MIN}
              max={TOPUP_MAX}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
            />
          </div>
          <div className="dm-field">
            <label>{t("dash.wallet.method")}</label>
            <div className="dm-chips">
              {["QRIS", "Transfer", "E-Wallet"].map((m) => (
                <button type="button" key={m} className={"ui-chip dm-chip-btn" + (method === m ? " ui-chip--on" : "")} aria-pressed={method === m} onClick={() => setMethod(m)}>{m}</button>
              ))}
            </div>
          </div>
          <button className="ui-cta dm-cta" type="submit" disabled={topupBusy}>
            <span className="ui-cta-main">
              <span className="ui-cta-label">{t("dash.wallet.topUpBtn")}</span>
            </span>
            {amount > 0 && <span className="ui-cta-price">{rupiah(amount)}</span>}
            <span className="ui-cta-arrow"><ServiceIcon name="chevron" size={20} /></span>
          </button>
          <p className="ui-meta dm-note">{t("dash.wallet.topUpSim")}</p>
        </form>
        {msg && <p className="dm-msg">{msg}</p>}
      </section>
      <section className="dm-anchor" id="riwayat">
        <h2 className="ui-section-title">{t("dash.wallet.tx.title")}</h2>
        {txLoading && <p className="ui-meta">{t("dash.wallet.tx.loading")}</p>}
        {!txLoading && serverTx && (
          <>
            <p className="ui-meta" style={{ marginBottom: "0.65rem" }}>{t("dash.wallet.tx.serverNote")}</p>
            {serverTx.length === 0 && (
              <div className="ui-card ui-card--flat dm-empty">
                <p className="ui-meta">{t("dash.wallet.tx.empty")}</p>
              </div>
            )}
            {serverTx.length > 0 && (
              <div className="ui-card ui-card--flush">
                <div className="ui-list">
                  {serverTx.map((tx) => (
                    <div className="ui-row dm-row-static" key={tx.id}>
                      <span className={`ui-tile ${tx.amount >= 0 ? "ui-tile--green" : "ui-tile--peach"}`}>
                        <ServiceIcon name={tx.amount >= 0 ? "plus" : "receipt"} size={22} />
                      </span>
                      <span className="ui-row-main">
                        <span className="ui-row-title">{tx.description || tx.ref_type || tx.entry_type || t("dash.wallet.tx.fallback")}</span>
                        <span className="ui-row-sub">{new Date(tx.created_at).toLocaleString(numLocale)}</span>
                      </span>
                      <span className="ui-row-right">
                        <span className={`ui-row-value ${tx.amount >= 0 ? "dm-amt-pos" : "dm-amt-neg"}`}>
                          {tx.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(tx.amount))}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {simMutations.length > 0 && (
              <>
                <h3 className="ui-section-title dm-subhead">{t("dash.wallet.tx.simTitle")}</h3>
                <p className="ui-meta" style={{ marginBottom: "0.65rem" }}>{t("dash.wallet.tx.simNote")}</p>
                <div className="ui-card ui-card--flush">
                  <div className="ui-list">{simMutations.map(renderLocalMutationRow)}</div>
                </div>
              </>
            )}
          </>
        )}
        {!txLoading && !serverTx && (
          <>
            <p className="ui-meta" style={{ marginBottom: "0.65rem" }}>{t("dash.wallet.tx.localNote")}</p>
            {mutations.length === 0 && (
              <div className="ui-card ui-card--flat dm-empty">
                <p className="ui-meta">{t("dash.wallet.tx.empty")}</p>
              </div>
            )}
            {mutations.length > 0 && (
              <div className="ui-card ui-card--flush">
                <div className="ui-list">{mutations.map(renderLocalMutationRow)}</div>
              </div>
            )}
          </>
        )}
      </section>
      {/* Tukar Poin — 100 poin = Rp1.000 Saldo, min. 100, kelipatan 100.
          Saldo poin ASLI dari GET /points; gagal -> tombol nonaktif. */}
      <section className="ui-card dm-anchor" id="tukar-poin">
        <div className="dm-section-head">
          <span className="ui-tile ui-tile--yellow">
            <img src="/tinulung-poin.png" alt="Poin Tinulung" width={34} height={34} loading="lazy" decoding="async" />
          </span>
          <h2 className="ui-section-title">{t("dash.wallet.redeem.title")}</h2>
        </div>
        <p className="dm-msg" style={{ marginTop: 0 }}>
          {pointsLoading
            ? t("dash.wallet.redeem.loading")
            : pointsError
              ? t("dash.wallet.redeem.error")
              : t("dash.wallet.redeem.balance").replace("{points}", points.toLocaleString(numLocale))}
        </p>
        <form onSubmit={redeem}>
          <div className="dm-field" style={{ marginTop: "0.9rem" }}>
            <label htmlFor="redeem-points">{t("dash.wallet.redeem.amountLabel")}</label>
            <input
              id="redeem-points"
              className="ui-field"
              type="number"
              min={100}
              step={100}
              value={redeemPoints}
              onChange={(e) => setRedeemPoints(Number(e.target.value))}
              disabled={pointsLoading || pointsError}
            />
          </div>
          <div className="dm-field">
            <label>{t("dash.wallet.redeem.quick")}</label>
            <div className="dm-chips">
              {[100, 200, 500, 1000].map((p) => (
                <button
                  type="button"
                  key={p}
                  className={"ui-chip dm-chip-btn" + (redeemPoints === p ? " ui-chip--on" : "")}
                  aria-pressed={redeemPoints === p}
                  disabled={pointsLoading || pointsError}
                  onClick={() => setRedeemPoints(p)}
                >
                  {p.toLocaleString(numLocale)}
                </button>
              ))}
            </div>
          </div>
          <p className="dm-preview">
            {Number.isFinite(redeemPoints) && redeemPoints > 0
              ? t("dash.wallet.redeem.preview").replace("{points}", redeemPoints.toLocaleString(numLocale)).replace("{rupiah}", rupiah(redeemRupiah))
              : t("dash.wallet.redeem.enterAmount")}
          </p>
          <p className="ui-meta">
            {t("dash.wallet.redeem.rule")}
          </p>
          {!redeemValid && !pointsLoading && !pointsError && (
            <p className="dm-warn">
              {typeof points === "number" && redeemPoints > points
                ? t("dash.wallet.redeem.exceeds")
                : t("dash.wallet.redeem.invalid")}
            </p>
          )}
          <button
            className="ui-cta dm-cta"
            type="submit"
            disabled={!redeemValid || redeemBusy}
          >
            <span className="ui-cta-main">
              <span className="ui-cta-label">{redeemBusy ? t("dash.wallet.redeem.busy") : t("dash.wallet.redeem.btn")}</span>
            </span>
            {redeemRupiah > 0 && <span className="ui-cta-price">{rupiah(redeemRupiah)}</span>}
            <span className="ui-cta-arrow"><ServiceIcon name="chevron" size={20} /></span>
          </button>
        </form>
        {redeemMsg && (
          <p role="alert" className={`auth-msg ${redeemMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
            {redeemMsg}
          </p>
        )}
        {/* Riwayat poin ASLI dari entri GET /points (inspeksi 22):
            bonus daftar, poin order selesai, penukaran — angka dari
            server, bukan hitungan klien. API gagal -> tidak tampil. */}
        {!pointsLoading && !pointsError && pointsEntries !== null && (
          <>
            <h3 className="ui-section-title dm-subhead">{t("dash.wallet.pointsHistory.title")}</h3>
            {pointsEntries.length === 0 ? (
              <p className="ui-meta">{t("dash.wallet.pointsHistory.empty")}</p>
            ) : (
              <div className="ui-card ui-card--flush">
                <div className="ui-list">
                  {pointsEntries.map((entry) => {
                    const pts = Number(entry.points) || 0;
                    const label =
                      entry.entry_type === "SIGNUP"
                        ? t("dash.wallet.pointsHistory.signup")
                        : entry.entry_type === "EARN"
                          ? t("dash.wallet.pointsHistory.earn")
                          : entry.entry_type === "REDEEM"
                            ? t("dash.wallet.pointsHistory.redeem")
                            : entry.description || t("dash.wallet.pointsHistory.title");
                    return (
                      <div className="ui-row dm-row-static" key={entry.id}>
                        <span className={`ui-tile ${pts >= 0 ? "ui-tile--yellow" : "ui-tile--peach"}`}>
                          <ServiceIcon name="star" size={22} />
                        </span>
                        <span className="ui-row-main">
                          <span className="ui-row-title">{label}</span>
                          <span className="ui-row-sub">
                            {entry.created_at ? new Date(entry.created_at).toLocaleString(numLocale) : ""}
                            {typeof entry.balance_after === "number" &&
                              ` · ${t("dash.wallet.pointsHistory.balanceAfter").replace("{points}", entry.balance_after.toLocaleString(numLocale))}`}
                          </span>
                        </span>
                        <span className="ui-row-right">
                          <span className={`ui-row-value ${pts >= 0 ? "dm-amt-pos" : "dm-amt-neg"}`}>
                            {pts >= 0 ? "+" : "−"}
                            {t("dash.wallet.pointsHistory.amount").replace("{points}", Math.abs(pts).toLocaleString(numLocale))}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </section>
      {/* Tarik Saldo — min Rp25.000, tanpa biaya, satu permintaan
          PENDING; diproses admin (transfer manual), saldo terpotong
          saat admin menandai dibayar. API: /wallet/payouts. */}
      <section className="ui-card dm-anchor" id="tarik-saldo">
        <h2 className="ui-section-title">{t("dash.wallet.payout.title")}</h2>
        {payoutLoading ? (
          <p className="dm-msg" style={{ marginTop: 0 }}>{t("dash.wallet.payout.loading")}</p>
        ) : payoutDown ? (
          <p className="dm-msg" style={{ marginTop: 0 }}>{t("dash.wallet.payout.unavailable")}</p>
        ) : (
          <>
            <p className="ui-meta" style={{ marginBottom: "0.9rem" }}>
              {t("dash.wallet.payout.lead").replace("{min}", rupiah(payoutMin))}
            </p>
            {payoutHasActive ? (
              <p className="dm-msg" style={{ marginTop: 0 }}>{t("dash.wallet.payout.hasActive")}</p>
            ) : (
              <form onSubmit={submitPayout}>
                <div className="dm-field">
                  <label htmlFor="payout-amount">{t("dash.wallet.payout.amount")}</label>
                  <input
                    id="payout-amount"
                    className="ui-field"
                    type="number"
                    inputMode="numeric"
                    min={payoutMin}
                    max={payoutBalance}
                    value={payoutAmount}
                    onChange={(e) => setPayoutAmount(e.target.value)}
                    placeholder={String(payoutMin)}
                  />
                </div>
                <div className="dm-field">
                  <label htmlFor="payout-bank">{t("dash.wallet.payout.bankName")}</label>
                  <input
                    id="payout-bank"
                    className="ui-field"
                    type="text"
                    maxLength={100}
                    value={payoutBank}
                    onChange={(e) => setPayoutBank(e.target.value)}
                    placeholder={t("dash.wallet.payout.bankNamePh")}
                  />
                </div>
                <div className="dm-field">
                  <label htmlFor="payout-account">{t("dash.wallet.payout.accountNumber")}</label>
                  <input
                    id="payout-account"
                    className="ui-field"
                    type="text"
                    inputMode="numeric"
                    maxLength={50}
                    value={payoutAccount}
                    onChange={(e) => setPayoutAccount(e.target.value)}
                    placeholder={t("dash.wallet.payout.accountNumberPh")}
                  />
                </div>
                <div className="dm-field">
                  <label htmlFor="payout-holder">{t("dash.wallet.payout.accountHolder")}</label>
                  <input
                    id="payout-holder"
                    className="ui-field"
                    type="text"
                    maxLength={100}
                    value={payoutHolder}
                    onChange={(e) => setPayoutHolder(e.target.value)}
                    placeholder={t("dash.wallet.payout.accountHolderPh")}
                  />
                </div>
                <button
                  className="ui-cta dm-cta"
                  type="submit"
                  disabled={payoutBusy || payoutBalance < payoutMin}
                >
                  <span className="ui-cta-main">
                    <span className="ui-cta-label">{payoutBusy ? t("dash.wallet.payout.sending") : t("dash.wallet.payout.submit")}</span>
                  </span>
                  <span className="ui-cta-arrow"><ServiceIcon name="chevron" size={20} /></span>
                </button>
                {payoutBalance < payoutMin && (
                  <p className="dm-warn">
                    {t("dash.wallet.payout.belowMin").replace("{min}", rupiah(payoutMin))}
                  </p>
                )}
                {payoutBalance >= payoutMin &&
                  payoutAmount !== "" &&
                  (Number(String(payoutAmount).replace(/[^0-9]/g, "")) < payoutMin ||
                    Number(String(payoutAmount).replace(/[^0-9]/g, "")) > payoutBalance) && (
                    <p className="dm-warn">
                      {t("dash.wallet.payout.amountInvalid").replace("{min}", rupiah(payoutMin))}
                    </p>
                  )}
              </form>
            )}
            {payoutMsg && (
              <p role="alert" className={`auth-msg ${payoutMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
                {payoutMsg}
              </p>
            )}
            <h3 className="ui-section-title dm-subhead">{t("dash.wallet.payout.historyTitle")}</h3>
            {payoutList.length === 0 && (
              <div className="ui-card ui-card--flat dm-empty">
                <p className="ui-meta">{t("dash.wallet.payout.noPayouts")}</p>
              </div>
            )}
            {payoutList.length > 0 && (
              <div className="ui-card ui-card--flush">
                <div className="ui-list">
                  {payoutList.map((p) => (
                    <div className="ui-row dm-row-static" key={p.id}>
                      <span className={`ui-tile ${p.status === "PAID" ? "ui-tile--green" : p.status === "REJECTED" ? "ui-tile--red" : "ui-tile--yellow"}`}>
                        <ServiceIcon name={p.status === "PAID" ? "check" : "clock"} size={22} />
                      </span>
                      <span className="ui-row-main">
                        <span className="ui-row-title">{p.bank_name} {maskAccount(p.account_number)}</span>
                        <span className="ui-row-sub">
                          {formatDateTime(p.created_at, lang)}
                          {p.admin_note ? ` · ${p.admin_note}` : ""}
                        </span>
                      </span>
                      <span className="ui-row-right">
                        <span className="ui-row-value">{rupiah(p.amount)}</span>
                        <span className={`ui-chip dm-status ${p.status === "PAID" ? "dm-status--paid" : p.status === "REJECTED" ? "dm-status--rejected" : "dm-status--pending"}`}>
                          {payoutStatusLabel(p.status)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
