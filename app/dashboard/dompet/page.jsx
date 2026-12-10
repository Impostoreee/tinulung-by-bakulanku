"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { rupiah } from "../../lib/fares";
import ServiceIcon from "../../components/ServiceIcon";
import {
  getSession, getBalance, setBalance, getMutations, addMutation,
  TOPUP_MIN, TOPUP_MAX,
} from "../../lib/dashboard";
import { apiFetch, customerHeaders } from "../../lib/tinulung-api";

// Tab Dompet dashboard: saldo dibaca dari GET /api/tinulung/wallet
// (saldo bersama Bakulanku × Tinulung di server). Bila API belum
// menjawab, tampilkan saldo lokal lama + catatan jujur bahwa saldo
// belum tersinkron. Riwayat mutasi dibaca dari
// GET /api/tinulung/wallet/transactions (ledger server, paginasi);
// bila endpoint itu belum menjawab, tampilkan mutasi perangkat lama
// + catatan jujur. Top up TETAP simulasi lokal + label jelas —
// gateway belum terhubung.
export default function DashboardDompet() {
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
    return () => { cancelled = true; };
  }, [router]);

  function topup(e) {
    e.preventDefault();
    if (!amount || amount < TOPUP_MIN || amount > TOPUP_MAX) {
      setMsg(`Top up Rp${TOPUP_MIN.toLocaleString("id-ID")} sampai Rp${TOPUP_MAX.toLocaleString("id-ID")}.`);
      return;
    }
    // Top-up masih simulasi lokal (gateway belum terhubung) — dicatat
    // di perangkat saja, bukan ke server.
    const next = getBalance() + amount;
    setBalance(next);
    addMutation({ kind: "topup", label: `Top up saldo via ${method} (simulasi)`, amount, pay: method });
    if (!synced) setBalanceState(next);
    setMutations(getMutations());
    setMsg(`Top up simulasi ${rupiah(amount)} tercatat di perangkat. Saldo sekarang ${rupiah(next)}.`);
  }

  return (
    <>
      <h1>Dompet</h1>
      <p className="lead">Dompet Saldo Bakulanku × Tinulung.</p>
      {/* Kartu saldo ala GoPay: navy gelap, saldo putih besar, aksi pill. */}
      <div className="wallet-hero">
        <p className="wallet-hero-label">
          <ServiceIcon name="wallet" size={22} /> Saldo Bakulanku
        </p>
        {loading && <p className="wallet-balance">Memuat saldo…</p>}
        {!loading && <p className="wallet-balance">{rupiah(balance)}</p>}
        <p className="wallet-hero-sub">Satu saldo untuk belanja di Bakulanku dan perjalanan Tinulung.</p>
        {!loading && !synced && (
          <p className="wallet-hero-sub">
            Saldo belum tersinkron, masih saldo perangkat. Saldo server belum bisa dibaca.
          </p>
        )}
        {synced && (
          <p className="wallet-hero-sub">
            Saldo tersinkron dengan server.
          </p>
        )}
        <div className="wallet-hero-actions">
          <a className="btn btn-light" href="#topup">Isi Saldo</a>
          <a className="btn btn-outline-light" href="#riwayat">Riwayat</a>
        </div>
      </div>
      <div className="card" id="topup">
        <form onSubmit={topup}>
          <div className="field"><label>Jumlah top up (Rp)</label><input type="number" min={TOPUP_MIN} max={TOPUP_MAX} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
          <div className="field">
            <label>Metode</label>
            <div className="chips">
              {["QRIS", "Transfer", "E-Wallet"].map((m) => (
                <button type="button" key={m} className={"chip" + (method === m ? " active" : "")} aria-pressed={method === m} onClick={() => setMethod(m)}>{m}</button>
              ))}
            </div>
          </div>
          <button className="btn" type="submit" style={{ width: "100%" }}>Top Up Saldo</button>
          <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>Top-up masih simulasi, gateway belum terhubung. Uang tidak benar-benar berpindah.</p>
        </form>
        {msg && <p>{msg}</p>}
      </div>
      <h2 id="riwayat">Aktivitas saldo terakhir</h2>
      {txLoading && <p>Memuat riwayat mutasi…</p>}
      {!txLoading && serverTx && (
        <>
          <p style={{ fontSize: "0.85rem" }}>Mutasi di bawah ini dari server (ledger), riwayat resmi dompetmu.</p>
          {serverTx.length === 0 && <p>Belum ada mutasi saldo.</p>}
          <div className="tx-list">
            {serverTx.map((t) => (
              <div className="tx-row" key={t.id}>
                <span className="tx-row-icon"><ServiceIcon name="wallet" size={20} /></span>
                <span className="tx-row-body">
                  <strong>{t.description || t.ref_type || t.entry_type || "Mutasi"}</strong>
                  <span>{new Date(t.created_at).toLocaleString("id-ID")}</span>
                </span>
                <span className={`tx-row-amt ${t.amount >= 0 ? "pos" : "neg"}`}>
                  {t.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(t.amount))}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {!txLoading && !serverTx && (
        <>
          <p style={{ fontSize: "0.85rem" }}>Mutasi di bawah ini dari perangkat ini, riwayat mutasi server belum bisa dibaca.</p>
          {mutations.length === 0 && <p>Belum ada mutasi saldo.</p>}
          <div className="tx-list">
            {mutations.map((m) => (
              <div className="tx-row" key={m.id}>
                <span className="tx-row-icon"><ServiceIcon name="wallet" size={20} /></span>
                <span className="tx-row-body">
                  <strong>{m.label}</strong>
                  <span>{new Date(m.at).toLocaleString("id-ID")}{m.pay ? ` · ${m.pay}` : ""}</span>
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
