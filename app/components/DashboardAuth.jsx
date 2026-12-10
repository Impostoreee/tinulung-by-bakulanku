"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  GOOGLE_CLIENT_ID,
  getAccount,
  setSession,
  writeJSON,
} from "../lib/dashboard";

// Form Masuk / Daftar dashboard pelanggan, dipakai di /dashboard/masuk,
// /dashboard/daftar, dan di /masuk & /daftar di website Tinulung (tanpa
// redirect — form tampil langsung di domain yang dibuka). Login Google
// memakai Google Identity Services dengan Client ID "Tinulung Dashboard
// Web". Consent screen masih Testing, jadi Google membatasi login ke test
// user terdaftar.
//
// AUTH BACKEND (migrasi 002, 10 Des 2026): login TIDAK LAGI hanya menulis
// localStorage — credential dikirim ke server (POST /auth/google,
// /auth/email, /auth/otp/verify) dan server membuat sesi cookie httpOnly.
// localStorage 'tinulung-session' / 'tinulung-account' yang tersisa hanya
// cache tampilan (nama/email/HP untuk header) — bukan bukti login.
// Jalur masuk: Google, email + kata sandi (min 8 karakter), atau OTP
// nomor HP lewat WhatsApp (kode 6 digit, 5 menit).
// CATATAN: akun lokal lama (hanya di localStorage, belum terdaftar di
// server) harus daftar ulang — kata sandi lama tidak tersimpan di server.
export default function DashboardAuth({ mode, authBase = "/dashboard" }) {
  const isLogin = mode === "masuk";
  const router = useRouter();
  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [password, setPassword] = useState("");
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState("");
  const [googleReady, setGoogleReady] = useState(false);
  const googleBtn = useRef(null);
  const otpPhoneRef = useRef(null);
  // OTP HP (jalur tambahan untuk mode masuk).
  const [showOtp, setShowOtp] = useState(false);
  const [otpPhone, setOtpPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);

  // Cache tampilan saja (bukan bukti login — sesi ada di cookie httpOnly).
  function saveSession(name, emailValue, hpValue, via) {
    const acc = getAccount();
    if (!acc || acc.email !== emailValue) {
      writeJSON("tinulung-account", { name, email: emailValue, hp: hpValue || (acc && acc.hp) || "" });
    }
    setSession({ name, email: emailValue, via });
    router.push("/dashboard");
  }

  async function postAuth(path, body) {
    const res = await fetch(`/api/tinulung${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    return { ok: res.ok, status: res.status, data: raw?.data ?? null, error: raw?.error || null };
  }

  useEffect(() => {
    let cancelled = false;
    function init() {
      if (cancelled || !window.google || !googleBtn.current) return;
      try {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: async (res) => {
            // id_token diverifikasi server (POST /auth/google) — payload
            // JWT tidak lagi dipercaya dari hasil decode klien.
            setMsg("Memverifikasi login Google…");
            const r = await postAuth("/auth/google", { id_token: res.credential || "" });
            if (!r.ok || !r.data?.user) {
              setMsg(r.error || "Login Google gagal. Coba pakai email.");
              return;
            }
            const u = r.data.user;
            window.__tinulungVia = { google: true };
            saveSession(u.name || u.email.split("@")[0], u.email, u.phone || "", "google");
          },
        });
        window.google.accounts.id.renderButton(googleBtn.current, {
          theme: "outline",
          size: "large",
          width: 320,
          text: isLogin ? "signin_with" : "signup_with",
        });
        setGoogleReady(true);
      } catch {
        setMsg("Tombol Google belum bisa dimuat. Coba pakai email.");
      }
    }
    if (window.google) { init(); return; }
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.defer = true;
    s.onload = init;
    document.head.appendChild(s);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (!agree) { setMsg("Centang dulu persetujuan Syarat & Ketentuan dan Kebijakan Privasi."); return; }
    if (!email || !password || (!isLogin && (!nama || !hp))) {
      setMsg("Mohon lengkapi semua kolom dulu ya.");
      return;
    }
    if (password.length < 8) {
      setMsg("Kata sandi minimal 8 karakter.");
      return;
    }
    setMsg(isLogin ? "Masuk…" : "Membuat akun…");
    const r = await postAuth("/auth/email", {
      mode: isLogin ? "masuk" : "daftar",
      email,
      password,
      name: isLogin ? undefined : nama,
      phone: isLogin ? undefined : hp,
    });
    if (!r.ok || !r.data?.user) {
      setMsg(r.error || "Tidak bisa masuk. Coba lagi.");
      return;
    }
    const u = r.data.user;
    saveSession(u.name || nama || u.email.split("@")[0], u.email, u.phone || hp, "email");
  }

  async function requestOtpCode(e) {
    e.preventDefault();
    if (!otpPhone.trim()) { setMsg("Isi nomor HP dulu (contoh: 0812xxxx)."); return; }
    setOtpBusy(true);
    setMsg("Mengirim kode OTP lewat WhatsApp…");
    const r = await postAuth("/auth/otp/request", { phone: otpPhone.trim() });
    setOtpBusy(false);
    if (!r.ok) { setMsg(r.error || "Kode OTP gagal dikirim. Coba lagi."); return; }
    setOtpSent(true);
    setMsg("Kode OTP dikirim lewat WhatsApp — berlaku 5 menit.");
  }

  async function verifyOtpCode(e) {
    e.preventDefault();
    if (otpCode.replace(/\D/g, "").length !== 6) { setMsg("Kode OTP 6 digit."); return; }
    setOtpBusy(true);
    setMsg("Memeriksa kode…");
    const r = await postAuth("/auth/otp/verify", { phone: otpPhone.trim(), code: otpCode });
    setOtpBusy(false);
    if (!r.ok || !r.data?.user) { setMsg(r.error || "Kode salah. Periksa lagi."); return; }
    const u = r.data.user;
    saveSession(u.name || u.phone, u.email || "", u.phone || "", "otp");
  }

  return (
    <div className="auth-wrap">
      <img src="/tinulung-logo-hd.png" alt="Tinulung" className="auth-logo" />
      <h1>{isLogin ? "Masuk ke akunmu" : "Buat akunmu"}</h1>
      <p className="lead">
        {isLogin
          ? "Masuk ke dashboard pelanggan Tinulung — pesan T-Bike, T-Car, T-Delivere, dan T-Food di Karesidenan Madiun."
          : "Daftar ke dashboard pelanggan Tinulung — satu akun untuk toko Bakulanku dan Tinulung, dengan nama Google dan dompet yang sama."}
      </p>
      <div className="card auth-card">
        <div ref={googleBtn} className="google-btn" />
        {!googleReady && (
          <div className="google-skeleton" role="status">
            <span className="spin" aria-hidden="true" />
            Memuat tombol Google…
          </div>
        )}
        <p style={{ textAlign: "center", color: "#5b6b8c" }}>— atau pakai email —</p>
        <form onSubmit={submit}>
          {!isLogin && (
            <>
              <div className="field"><label>Nama lengkap</label><input value={nama} onChange={(e) => setNama(e.target.value)} /></div>
              <div className="field"><label>No. HP / WhatsApp</label><input value={hp} onChange={(e) => setHp(e.target.value)} /></div>
            </>
          )}
          <div className="field"><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="field"><label>Kata sandi</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          {isLogin && (
            <p style={{ textAlign: "right", margin: "0.25rem 0 0" }}>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setShowOtp(true);
                  setTimeout(() => otpPhoneRef.current && otpPhoneRef.current.focus(), 50);
                }}
              >
                Lupa kata sandi?
              </button>
            </p>
          )}
          <label className="agree">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>Saya menyetujui Syarat &amp; Ketentuan dan Kebijakan Privasi Tinulung by Bakulanku.</span>
          </label>
          <button className="btn" type="submit" style={{ width: "100%" }} disabled={!agree}>
            {isLogin ? "Masuk" : "Daftar"}
          </button>
        </form>
        {isLogin && (
          <div style={{ marginTop: "1rem", borderTop: "1px solid #e5e9f2", paddingTop: "1rem" }}>
            {!showOtp ? (
              <button type="button" className="btn btn-ghost" style={{ width: "100%" }} onClick={() => setShowOtp(true)}>
                Masuk pakai nomor HP (OTP WhatsApp)
              </button>
            ) : !otpSent ? (
              <form onSubmit={requestOtpCode}>
                <p style={{ fontSize: "0.9rem" }}>Masuk dengan OTP tidak memerlukan kata sandi.</p>
                <div className="field"><label>No. HP / WhatsApp</label><input ref={otpPhoneRef} value={otpPhone} onChange={(e) => setOtpPhone(e.target.value)} placeholder="0812xxxx" inputMode="tel" /></div>
                <button className="btn" type="submit" style={{ width: "100%" }} disabled={otpBusy}>{otpBusy ? "Mengirim…" : "Kirim kode OTP"}</button>
              </form>
            ) : (
              <form onSubmit={verifyOtpCode}>
                <div className="field"><label>Kode OTP (6 digit, dikirim ke WhatsApp {otpPhone})</label><input value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="••••••" inputMode="numeric" maxLength={6} /></div>
                <button className="btn" type="submit" style={{ width: "100%" }} disabled={otpBusy}>{otpBusy ? "Memeriksa…" : "Masuk dengan OTP"}</button>
                <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setOtpSent(false); setOtpCode(""); }}>Minta kode baru</button></p>
              </form>
            )}
          </div>
        )}
        {msg && <p>{msg}</p>}
        <p>
          {isLogin ? (
            <>Belum punya akun? <Link href={`${authBase}/daftar`}>Daftar di sini</Link></>
          ) : (
            <>Sudah punya akun? <Link href={`${authBase}/masuk`}>Masuk di sini</Link></>
          )}
        </p>
      </div>
    </div>
  );
}
