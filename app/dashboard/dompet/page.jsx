"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { rupiah } from "../../lib/fares";
import {
  getSession, getBalance, setBalance, getMutations, addMutation,
  TOPUP_MIN, TOPUP_MAX,
} from "../../lib/dashboard";

// Tab Dompet dashboard: saldo, top up Rp10.000–Rp500.000 via QRIS/transfer/
// e-wallet, dan riwayat mutasi. Top up di sini masih simulasi di perangkat
// (saldo dashboard lokal) — dan saldo ini BELUM tersinkron otomatis dengan
// saldo toko Bakulanku yang live.
export default function DashboardDompet() {
  const router = useRouter();
  const [balance, setBalanceState] = useState(0);
  const [mutations, setMutations] = useState([]);
  const [amount, setAmount] = useState(50000);
  const [method, setMethod] = useState("QRIS");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!getSession()) { router.replace("/dashboard/masuk"); return; }
    setBalanceState(getBalance());
    setMutations(getMutations());
  }, [router]);

  function topup(e) {
    e.preventDefault();
    if (!amount || amount < TOPUP_MIN || amount > TOPUP_MAX) {
      setMsg(`Top up Rp${TOPUP_MIN.toLocaleString("id-ID")}–Rp${TOPUP_MAX.toLocaleString("id-ID")}.`);
      return;
    }
    const next = getBalance() + amount;
    setBalance(next);
    addMutation({ kind: "topup", label: `Top up saldo via ${method}`, amount, pay: method });
    setBalanceState(next);
    setMutations(getMutations());
    setMsg(`Top up ${rupiah(amount)} berhasil. Saldo sekarang ${rupiah(next)}.`);
  }

  return (
    <>
      <h1>Dompet</h1>
      <p className="lead">Dompet Saldo Bakulanku × Tinulung.</p>
      <div className="card">
        <div className="wallet-head">
          <img src="/dompet-bakulanku-tinulung.png" alt="Dompet Bakulanku × Tinulung" className="wallet-logo" />
          <h3 style={{ margin: 0 }}>Saldo Bakulanku × Tinulung</h3>
        </div>
        <p style={{ fontSize: "1.6rem", fontWeight: 800 }}>{rupiah(balance)}</p>
        <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>
          Satu dompet untuk toko Bakulanku dan Tinulung. Catatan: saldo di dashboard
          ini belum tersinkron otomatis dengan saldo toko Bakulanku.
        </p>
        <form onSubmit={topup}>
          <div className="field"><label>Jumlah top up (Rp)</label><input type="number" min={TOPUP_MIN} max={TOPUP_MAX} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
          <div className="field">
            <label>Metode</label>
            <div className="chips">
              {["QRIS", "Transfer", "E-Wallet"].map((m) => (
                <button type="button" key={m} className={"chip" + (method === m ? " active" : "")} onClick={() => setMethod(m)}>{m}</button>
              ))}
            </div>
          </div>
          <button className="btn" type="submit" style={{ width: "100%" }}>Top Up Saldo</button>
        </form>
        {msg && <p>{msg}</p>}
      </div>
      <h2>Riwayat mutasi</h2>
      {mutations.length === 0 && <p>Belum ada mutasi saldo.</p>}
      {mutations.map((m) => (
        <div className="card" key={m.id}>
          <p><strong>{m.label}</strong></p>
          <p style={{ color: m.amount >= 0 ? "#0a7d3b" : "#c0392b" }}>
            {m.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(m.amount))} · {m.pay || ""}
          </p>
          <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{new Date(m.at).toLocaleString("id-ID")}</p>
        </div>
      ))}
    </>
  );
}
