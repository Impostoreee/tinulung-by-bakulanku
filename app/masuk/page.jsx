"use client";
import { useState } from "react";
import Link from "next/link";
import { DASHBOARD_URL } from "../lib/fares";

export default function Masuk() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  function submit(e) {
    e.preventDefault();
    if (!email || !password) { setMsg("Mohon isi email dan kata sandi dulu ya."); return; }
    try {
      const raw = localStorage.getItem("tinulung-account");
      const acc = raw ? JSON.parse(raw) : null;
      if (acc && acc.email === email) {
        localStorage.setItem("tinulung-session", JSON.stringify({ name: acc.name, email }));
        setMsg(`Selamat datang kembali, ${acc.name}! Sesi lokal tersimpan di perangkat ini.`);
      } else {
        setMsg("Akun dengan email itu belum terdaftar di perangkat ini. Daftar dulu lewat halaman /daftar, atau masuk lewat dashboard pelanggan.");
      }
    } catch { setMsg("Masuk gagal di perangkat ini. Coba lewat dashboard pelanggan."); }
  }
  return (
    <>
      <h1>Masuk</h1>
      <p className="lead">Masuk ke akun Bakulanku × Tinulung kamu — satu akun untuk toko Bakulanku dan Tinulung, dengan nama Google dan dompet yang sama.</p>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
        <div className="card">
          <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer" style={{ width: "100%" }}>Masuk dengan Google →</a>
          <p style={{ fontSize: "0.9rem" }}>Login Google penuh tersedia di dashboard pelanggan (ordertinulung.bakulanku.web.id) — di sana akunmu diverifikasi Google dan langsung terhubung ke dompetmu.</p>
          <p style={{ textAlign: "center", color: "#5b6b8c" }}>— atau pakai email —</p>
          <form onSubmit={submit}>
            <div className="field"><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="field"><label>Kata sandi</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <button className="btn" type="submit" style={{ width: "100%" }}>Masuk</button>
          </form>
          {msg && <p>{msg}</p>}
          <p>Belum punya akun? <Link href="/daftar">Daftar di sini</Link></p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Satu akun, satu dompet</h3>
          <p>Akun Bakulanku = akun Tinulung. Nama dari Google yang sama, saldo yang sama — bisa dipakai belanja di toko Bakulanku dan pesan ojek di Tinulung.</p>
          <p>Setelah masuk, pemesanan dilakukan lewat dashboard pelanggan.</p>
          <a className="btn btn-ghost" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Buka Dashboard Pelanggan →</a>
        </div>
      </div>
    </>
  );
}
