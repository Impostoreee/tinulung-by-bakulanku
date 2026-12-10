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
// nomor HP lewat WhatsApp (kode 6 digit, 5 menit). Reset kata sandi:
// tautan "Lupa kata sandi?" membuka panel 3 langkah (minta kode OTP
// WhatsApp -> verifikasi -> kata sandi baru, migrasi 007) — lihat
// app/lib/tinulung-password-reset.js. Akun Google-only (tanpa kata sandi)
// bisa reset lewat jalur ini juga, asal punya nomor HP terdaftar.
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
  // Reset kata sandi (3 langkah: minta kode -> verifikasi OTP -> kata sandi
  // baru). Token reset hanya disimpan di state komponen (bukan localStorage)
  // dan hanya hidup selama panel ini terbuka.
  const [showReset, setShowReset] = useState(false);
  const [resetStep, setResetStep] = useState(1);
  const [resetIdentifier, setResetIdentifier] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const resetIdRef = useRef(null);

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

  // --- Reset kata sandi (migrasi 007) ---
  // Langkah 1: minta kode reset ke email/nomor HP akun. Respons server
  // SELALU generik (akun ada/tidak ada sama saja) — tampilkan apa adanya.
  async function requestResetCode(e) {
    e.preventDefault();
    if (!resetIdentifier.trim()) { setMsg("Isi email atau nomor HP akunmu dulu."); return; }
    setResetBusy(true);
    setMsg("Meminta kode reset…");
    const r = await postAuth("/auth/password-reset/request", { identifier: resetIdentifier.trim() });
    setResetBusy(false);
    if (!r.ok) { setMsg(r.error || "Tidak bisa meminta kode reset. Coba lagi."); return; }
    setResetStep(2);
    setMsg(r.data?.message || "Kode reset dikirim bila akun itu ada. Berlaku 5 menit.");
  }

  // Langkah 2: verifikasi OTP reset -> terima token reset sekali pakai.
  async function verifyResetCode(e) {
    e.preventDefault();
    if (resetCode.replace(/\D/g, "").length !== 6) { setMsg("Kode reset 6 digit."); return; }
    setResetBusy(true);
    setMsg("Memeriksa kode reset…");
    const r = await postAuth("/auth/password-reset/verify", { identifier: resetIdentifier.trim(), code: resetCode });
    setResetBusy(false);
    if (!r.ok || !r.data?.reset_token) { setMsg(r.error || "Kode salah. Periksa lagi."); return; }
    setResetToken(r.data.reset_token);
    setResetStep(3);
    setMsg("Kode benar. Masukkan kata sandi baru.");
  }

  // Langkah 3: kata sandi baru (2x). Server yang memvalidasi; klien hanya
  // menampilkan aturan. Berhasil -> semua sesi lama dicabut server.
  function resetStrength(pw) {
    return {
      len: pw.length >= 8,
      mix: /[A-Za-z]/.test(pw) && /\d/.test(pw),
    };
  }

  async function confirmReset(e) {
    e.preventDefault();
    if (newPassword.length < 8) { setMsg("Kata sandi baru minimal 8 karakter."); return; }
    if (newPassword !== newPasswordConfirm) { setMsg("Konfirmasi kata sandi tidak cocok."); return; }
    setResetBusy(true);
    setMsg("Mengubah kata sandi…");
    const r = await postAuth("/auth/password-reset/confirm", {
      reset_token: resetToken,
      password: newPassword,
      password_confirm: newPasswordConfirm,
    });
    setResetBusy(false);
    if (!r.ok) { setMsg(r.error || "Kata sandi gagal diubah. Coba lagi."); return; }
    setResetToken("");
    setResetDone(true);
    setMsg(r.data?.message || "Kata sandi berhasil diubah. Masuk dengan kata sandi baru.");
  }

  function closeReset() {
    setShowReset(false);
    setResetStep(1);
    setResetCode("");
    setResetToken("");
    setNewPassword("");
    setNewPasswordConfirm("");
    setResetDone(false);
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
                  setShowReset(true);
                  setShowOtp(false);
                  setTimeout(() => resetIdRef.current && resetIdRef.current.focus(), 50);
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
            {showReset ? (
              // Panel reset kata sandi (3 langkah). Terpisah dari masuk OTP:
              // reset mengganti kata sandi, masuk OTP tidak.
              <div>
                <p style={{ fontWeight: 700, marginTop: 0 }}>Reset kata sandi</p>
                {resetDone ? (
                  <>
                    <p>Kata sandi berhasil diubah. Semua perangkat lain keluar otomatis — masuk lagi dengan kata sandi baru.</p>
                    <button type="button" className="btn" style={{ width: "100%" }} onClick={closeReset}>
                      Masuk dengan kata sandi baru
                    </button>
                  </>
                ) : resetStep === 1 ? (
                  <form onSubmit={requestResetCode}>
                    <p style={{ fontSize: "0.9rem" }}>Masukkan email atau nomor HP akunmu. Kode reset dikirim lewat WhatsApp ke nomor HP yang terdaftar di akun itu.</p>
                    <div className="field"><label>Email atau nomor HP</label><input ref={resetIdRef} value={resetIdentifier} onChange={(e) => setResetIdentifier(e.target.value)} placeholder="email@contoh.id atau 0812xxxx" inputMode="email" /></div>
                    <button className="btn" type="submit" style={{ width: "100%" }} disabled={resetBusy}>{resetBusy ? "Mengirim…" : "Kirim kode reset"}</button>
                  </form>
                ) : resetStep === 2 ? (
                  <form onSubmit={verifyResetCode}>
                    <p style={{ fontSize: "0.9rem" }}>Kode reset 6 digit dikirim lewat WhatsApp — berlaku 5 menit. Bila akun itu tidak punya nomor HP terdaftar, kode tidak akan sampai; hubungi dukungan Tinulung.</p>
                    <div className="field"><label>Kode reset (6 digit)</label><input value={resetCode} onChange={(e) => setResetCode(e.target.value)} placeholder="••••••" inputMode="numeric" maxLength={6} /></div>
                    <button className="btn" type="submit" style={{ width: "100%" }} disabled={resetBusy}>{resetBusy ? "Memeriksa…" : "Verifikasi kode"}</button>
                    <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setResetStep(1); setResetCode(""); }}>Minta kode baru</button></p>
                  </form>
                ) : (
                  <form onSubmit={confirmReset}>
                    <p style={{ fontSize: "0.9rem" }}>Kata sandi baru berlaku 15 menit sejak kode diverifikasi.</p>
                    <div className="field"><label>Kata sandi baru</label><input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></div>
                    <div className="field"><label>Ulangi kata sandi baru</label><input type="password" value={newPasswordConfirm} onChange={(e) => setNewPasswordConfirm(e.target.value)} /></div>
                    <ul style={{ fontSize: "0.85rem", margin: "0 0 0.75rem", paddingLeft: "1.25rem", color: "#5b6b8c" }}>
                      <li>{resetStrength(newPassword).len ? "✓" : "•"} Minimal 8 karakter</li>
                      <li>{resetStrength(newPassword).mix ? "✓" : "•"} Ada huruf dan angka</li>
                      <li>{newPassword && newPassword === newPasswordConfirm ? "✓" : "•"} Kedua kolom sama</li>
                    </ul>
                    <button className="btn" type="submit" style={{ width: "100%" }} disabled={resetBusy}>{resetBusy ? "Mengubah…" : "Ubah kata sandi"}</button>
                  </form>
                )}
                {!resetDone && (
                  <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={closeReset}>Batal, kembali masuk</button></p>
                )}
              </div>
            ) : !showOtp ? (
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
