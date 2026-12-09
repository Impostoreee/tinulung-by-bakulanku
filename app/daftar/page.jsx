"use client";
import { useState } from "react";
import Link from "next/link";
import { DASHBOARD_URL } from "../lib/fares";

export default function Daftar() {
  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  function submit(e) {
    e.preventDefault();
    if (!nama || !email || !hp || !password) { setMsg("Mohon lengkapi semua kolom dulu ya."); return; }
    try {
      localStorage.setItem("tinulung-account", JSON.stringify({ name: nama, email, hp }));
      localStorage.setItem("tinulung-session", JSON.stringify({ name: nama, email }));
      setMsg(`Akun ${nama} berhasil dibuat di perangkat ini. Dompetmu dibuka dengan saldo Rp0 — top up dan pemesanan penuh tersedia di dashboard pelanggan.`);
    } catch { setMsg("Pendaftaran gagal di perangkat ini. Daftar lewat dashboard pelanggan."); }
  }
  return (
    <>
      <h1>Daftar</h1>
      <p className="lead">Buat akun Bakulanku × Tinulung — satu akun untuk toko Bakulanku dan Tinulung, dengan nama Google dan dompet yang sama.</p>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
        <div className="card">
          <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer" style={{ width: "100%" }}>Daftar dengan Google →</a>
          <p style={{ fontSize: "0.9rem" }}>Pendaftaran dengan Google tersedia di dashboard pelanggan (ordertinulung.bakulanku.web.id) — nama dan emailmu diambil langsung dari akun Google, dan dompet langsung dibuat.</p>
          <p style={{ textAlign: "center", color: "#5b6b8c" }}>— atau daftar pakai email —</p>
          <form onSubmit={submit}>
            <div className="field"><label>Nama lengkap</label><input value={nama} onChange={(e) => setNama(e.target.value)} /></div>
            <div className="field"><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="field"><label>No. HP / WhatsApp</label><input value={hp} onChange={(e) => setHp(e.target.value)} /></div>
            <div className="field"><label>Kata sandi</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <button className="btn" type="submit" style={{ width: "100%" }}>Buat Akun</button>
          </form>
          {msg && <p>{msg}</p>}
          <p>Sudah punya akun? <Link href="/masuk">Masuk di sini</Link></p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Yang kamu dapatkan</h3>
          <p>Dompet Saldo Bakulanku × Tinulung — top up sekali, bisa dipakai di toko dan di ojek.</p>
          <p>Pesan T-Bike, T-Car, T-Delivere, dan T-Food (segera) di Karesidenan Madiun, bayar Tunai, QRIS, atau Saldo.</p>
        </div>
      </div>
    </>
  );
}
