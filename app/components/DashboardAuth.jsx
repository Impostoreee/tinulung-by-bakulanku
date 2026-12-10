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
// nomor HP lewat WhatsApp (kode 6 digit, 5 menit). Daftar juga bisa
// lewat OTP HP (nama + nomor HP -> kode -> akun dibuat, tanpa endpoint
// baru: POST /auth/otp/verify sudah menerima `name` opsional).
// Reset kata sandi: tautan "Lupa kata sandi?" membuka panel 3 langkah
// (minta kode OTP WhatsApp -> verifikasi -> kata sandi baru, migrasi 007)
// — lihat app/lib/tinulung-password-reset.js. Akun Google-only (tanpa
// kata sandi) bisa reset lewat jalur ini juga, asal punya nomor HP
// terdaftar.
// CATATAN: akun lokal lama (hanya di localStorage, belum pernah terdaftar
// di server) harus daftar ulang — kata sandi lama tidak tersimpan di
// server, jadi tidak ada yang bisa diverifikasi.
//
// VALIDASI KLIEN (10 Des 2026): tiap kolom divalidasi sebelum submit
// (format email, HP Indonesia, kata sandi) dengan pesan error inline
// per kolom; tombol Masuk/Daftar nonaktif sampai semua valid. Pesan
// error server yang teknis (nama env/tabel, mis. DATABASE_URL) TIDAK
// PERNAH tampil — dipetakan ke kalimat ramah lewat friendlyServerError.
// Pindah panel (OTP / reset / daftar-OTP) selalu membersihkan pesan
// status supaya error basi tidak bocor antar-panel.

// ---------- validasi klien ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Normalisasi nomor HP Indonesia ke E.164 — cerminan server
// (app/lib/tinulung-helpers.js normalizePhone). null = tidak valid.
function normalizePhoneClient(raw) {
  let d = String(raw ?? "").replace(/[\s\-().]/g, "");
  if (d.startsWith("+62")) d = d.slice(1);
  else if (d.startsWith("62")) d = d;
  else if (d.startsWith("0")) d = "62" + d.slice(1);
  else return null;
  if (!/^62[8-9]\d{7,12}$/.test(d)) return null;
  return `+${d}`;
}

function passwordCheck(pw) {
  const s = String(pw ?? "");
  return { len: s.length >= 8, mix: /[A-Za-z]/.test(s) && /\d/.test(s) };
}

function errNama(v) {
  return String(v ?? "").trim() ? "" : "Nama lengkap wajib diisi.";
}
function errEmail(v) {
  const s = String(v ?? "").trim();
  if (!s) return "Email wajib diisi.";
  return EMAIL_RE.test(s) ? "" : "Format email tidak valid. Contoh: nama@email.com";
}
function errHp(v) {
  const s = String(v ?? "").trim();
  if (!s) return "Nomor HP wajib diisi.";
  return normalizePhoneClient(s) ? "" : "Nomor HP tidak valid. Contoh: 0812xxxx";
}
// Masuk: server hanya memeriksa panjang (>= 8) + kecocokan hash —
// campuran huruf+angka TIDAK dipaksa di sini supaya akun lama yang
// kata sandinya tanpa angka tetap bisa masuk.
function errPasswordMasuk(v) {
  if (!v) return "Kata sandi wajib diisi.";
  return String(v).length >= 8 ? "" : "Kata sandi minimal 8 karakter.";
}
// Daftar: min 8 karakter + huruf + angka (sesuai syarat yang
// ditampilkan di panel reset kata sandi).
function errPasswordDaftar(v) {
  if (!v) return "Kata sandi wajib diisi.";
  const c = passwordCheck(v);
  if (!c.len) return "Kata sandi minimal 8 karakter.";
  if (!c.mix) return "Kata sandi harus ada huruf dan angka.";
  return "";
}

// Pesan error server yang teknis (nama env/tabel) JANGAN pernah tampil
// ke pengguna — ganti kalimat yang dimengerti. Pesan server yang sudah
// ramah (mis. "Email atau kata sandi salah.") diteruskan apa adanya.
function friendlyServerError(res) {
  const raw = String(res?.error || "");
  if (
    res?.status === 503 ||
    res?.status === 502 ||
    res?.status === 500 ||
    /DATABASE_URL|tinulung_|belum dikonfigurasi|NOT_CONFIGURED|SEND_FAILED/i.test(raw) ||
    raw === "Kesalahan server."
  ) {
    return "Layanan masuk sedang bermasalah, coba lagi sebentar lagi.";
  }
  return raw || "Tidak bisa masuk. Coba lagi.";
}

export default function DashboardAuth({ mode, authBase = "/dashboard" }) {
  const isLogin = mode === "masuk";
  const router = useRouter();
  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [password, setPassword] = useState("");
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);
  // Error inline per kolom + kolom mana yang sudah disentuh / sudah
  // dicoba submit (error baru tampil setelah itu, supaya form kosong
  // tidak langsung merah semua).
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [tried, setTried] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const googleBtn = useRef(null);
  const googleInitDone = useRef(false);
  const otpPhoneRef = useRef(null);
  // OTP HP (jalur tambahan untuk mode masuk).
  const [showOtp, setShowOtp] = useState(false);
  const [otpPhone, setOtpPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  // Daftar via OTP HP (mode daftar): nama + HP -> kode -> akun dibuat.
  const [showRegOtp, setShowRegOtp] = useState(false);
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regCode, setRegCode] = useState("");
  const [regSent, setRegSent] = useState(false);
  const [regBusy, setRegBusy] = useState(false);
  const [regErrors, setRegErrors] = useState({});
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

  // Tampilkan pesan status; isError = true untuk kegagalan (merah),
  // false untuk info/progres (biru). say("") membersihkan pesan.
  function say(text, isError = false) {
    setMsg(text);
    setMsgError(Boolean(text) && isError);
  }

  function showFieldError(key) {
    return Boolean(errors[key]) && (touched[key] || tried);
  }
  function touchField(key, err) {
    setTouched((t) => ({ ...t, [key]: true }));
    setErrors((e) => ({ ...e, [key]: err }));
  }
  function clearFieldError(key) {
    setErrors((e) => (e[key] ? { ...e, [key]: "" } : e));
  }

  // Pindah panel SELALU membersihkan pesan status (error basi dari
  // panel sebelumnya tidak boleh bocor ke panel baru).
  function openOtpLogin() {
    say("");
    setShowOtp(true);
    setShowReset(false);
  }
  function openReset() {
    say("");
    setShowReset(true);
    setShowOtp(false);
    setResetStep(1);
    setResetCode("");
    setResetToken("");
    setNewPassword("");
    setNewPasswordConfirm("");
    setResetDone(false);
    setTimeout(() => resetIdRef.current && resetIdRef.current.focus(), 50);
  }
  function openRegOtp() {
    say("");
    setShowRegOtp(true);
  }
  function closeRegOtp() {
    say("");
    setShowRegOtp(false);
    setRegSent(false);
    setRegCode("");
    setRegErrors({});
  }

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

  // Callback Google bersama — dipakai tombol GIS maupun tombol
  // fallback (One Tap prompt).
  async function handleGoogleCredential(res) {
    // id_token diverifikasi server (POST /auth/google) — payload
    // JWT tidak lagi dipercaya dari hasil decode klien.
    say("Memverifikasi login Google…");
    const r = await postAuth("/auth/google", { id_token: res.credential || "" });
    if (!r.ok || !r.data?.user) {
      say(friendlyServerError(r), true);
      return;
    }
    const u = r.data.user;
    window.__tinulungVia = { google: true };
    saveSession(u.name || u.email.split("@")[0], u.email, u.phone || "", "google");
  }

  // Inisialisasi Google Identity Services — dibuat kokoh untuk
  // navigasi client-side (/masuk <-> /daftar): skrip GSI dimuat
  // sekali seumur halaman, init diulang sampai `accounts.id` siap
  // (window.google bisa sudah ada sementara accounts.id belum),
  // dan bila tombol GIS tetap tidak ter-render, tampil tombol
  // fallback yang memanggil One Tap prompt dengan callback yang sama.
  useEffect(() => {
    let cancelled = false;
    let timer = null;
    function initGis() {
      if (cancelled || googleInitDone.current) return googleInitDone.current;
      const g = window.google?.accounts?.id;
      if (!g || !googleBtn.current) return false;
      try {
        g.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGoogleCredential,
        });
        g.renderButton(googleBtn.current, {
          theme: "outline",
          size: "large",
          width: 320,
          text: isLogin ? "signin_with" : "signup_with",
        });
        googleInitDone.current = true;
        setGoogleReady(true);
        setGoogleFailed(false);
        return true;
      } catch {
        return false;
      }
    }
    // Muat skrip GSI sekali saja — navigasi client-side tidak boleh
    // menempel skrip kedua.
    if (!document.querySelector('script[src="https://accounts.google.com/gsi/client"]')) {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      document.head.appendChild(s);
    }
    const started = Date.now();
    timer = setInterval(() => {
      if (cancelled) return;
      if (initGis()) {
        clearInterval(timer);
        return;
      }
      if (Date.now() - started > 4000) {
        clearInterval(timer);
        if (!googleInitDone.current) {
          setGoogleFailed(true);
          say("Tombol Google belum bisa dimuat. Coba pakai email.", true);
        }
      }
    }, 150);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fallback bila tombol GIS tidak ter-render: One Tap prompt
  // (pemilih akun Google) dengan callback yang sama.
  function googleFallback() {
    say("Membuka pilihan akun Google…");
    try {
      const g = window.google?.accounts?.id;
      if (!g) {
        say("Tombol Google belum bisa dimuat. Periksa koneksi lalu coba lagi.", true);
        return;
      }
      g.initialize({ client_id: GOOGLE_CLIENT_ID, callback: handleGoogleCredential });
      googleInitDone.current = true;
      g.prompt();
    } catch {
      say("Tombol Google belum bisa dimuat. Coba pakai email.", true);
    }
  }

  // Validasi form email sebelum submit; error tampil inline per kolom.
  function validateEmailForm() {
    const errs = isLogin
      ? { email: errEmail(email), password: errPasswordMasuk(password) }
      : {
          nama: errNama(nama),
          hp: errHp(hp),
          email: errEmail(email),
          password: errPasswordDaftar(password),
        };
    setErrors(errs);
    return errs;
  }

  const emailFormValid = isLogin
    ? agree && !errEmail(email) && !errPasswordMasuk(password)
    : agree &&
      !errNama(nama) &&
      !errHp(hp) &&
      !errEmail(email) &&
      !errPasswordDaftar(password);

  async function submit(e) {
    e.preventDefault();
    setTried(true);
    const errs = validateEmailForm();
    if (Object.values(errs).some(Boolean)) {
      say("Masih ada kolom yang belum benar. Periksa lagi.", true);
      return;
    }
    if (!agree) {
      say("Centang dulu persetujuan Syarat & Ketentuan dan Kebijakan Privasi.", true);
      return;
    }
    say(isLogin ? "Masuk…" : "Membuat akun…");
    const r = await postAuth("/auth/email", {
      mode: isLogin ? "masuk" : "daftar",
      email: email.trim(),
      password,
      name: isLogin ? undefined : nama.trim(),
      phone: isLogin ? undefined : hp.trim(),
    });
    if (!r.ok || !r.data?.user) {
      say(friendlyServerError(r), true);
      return;
    }
    const u = r.data.user;
    saveSession(u.name || nama || u.email.split("@")[0], u.email, u.phone || hp, "email");
  }

  async function requestOtpCode(e) {
    e.preventDefault();
    if (!otpPhone.trim()) { say("Isi nomor HP dulu (contoh: 0812xxxx).", true); return; }
    if (!normalizePhoneClient(otpPhone)) { say("Nomor HP tidak valid. Contoh: 0812xxxx", true); return; }
    setOtpBusy(true);
    say("Mengirim kode OTP lewat WhatsApp…");
    const r = await postAuth("/auth/otp/request", { phone: otpPhone.trim() });
    setOtpBusy(false);
    if (!r.ok) { say(friendlyServerError(r), true); return; }
    setOtpSent(true);
    say("Kode OTP dikirim lewat WhatsApp — berlaku 5 menit.");
  }

  async function verifyOtpCode(e) {
    e.preventDefault();
    if (otpCode.replace(/\D/g, "").length !== 6) { say("Kode OTP 6 digit.", true); return; }
    setOtpBusy(true);
    say("Memeriksa kode…");
    const r = await postAuth("/auth/otp/verify", { phone: otpPhone.trim(), code: otpCode });
    setOtpBusy(false);
    if (!r.ok || !r.data?.user) { say(friendlyServerError(r), true); return; }
    const u = r.data.user;
    saveSession(u.name || u.phone, u.email || "", u.phone || "", "otp");
  }

  // --- Daftar via OTP HP (mode daftar) ---
  // Memakai endpoint OTP yang sama dengan login OTP; verify sudah
  // menerima `name` opsional dan membuat akun bila nomor belum
  // terdaftar — tanpa endpoint/migrasi baru.
  async function requestRegOtp(e) {
    e.preventDefault();
    const errs = { nama: errNama(regName), hp: errHp(regPhone) };
    setRegErrors(errs);
    if (errs.nama || errs.hp) {
      say("Periksa lagi nama dan nomor HP.", true);
      return;
    }
    setRegBusy(true);
    say("Mengirim kode OTP lewat WhatsApp…");
    const r = await postAuth("/auth/otp/request", { phone: regPhone.trim() });
    setRegBusy(false);
    if (!r.ok) { say(friendlyServerError(r), true); return; }
    setRegSent(true);
    say("Kode OTP dikirim lewat WhatsApp — berlaku 5 menit.");
  }

  async function verifyRegOtp(e) {
    e.preventDefault();
    if (regCode.replace(/\D/g, "").length !== 6) { say("Kode OTP 6 digit.", true); return; }
    setRegBusy(true);
    say("Memeriksa kode…");
    const r = await postAuth("/auth/otp/verify", {
      phone: regPhone.trim(),
      code: regCode,
      name: regName.trim(),
    });
    setRegBusy(false);
    if (!r.ok || !r.data?.user) { say(friendlyServerError(r), true); return; }
    const u = r.data.user;
    saveSession(u.name || regName.trim(), u.email || "", u.phone || "", "otp");
  }

  // --- Reset kata sandi (migrasi 007) ---
  // Langkah 1: minta kode reset ke email/nomor HP akun. Respons server
  // SELALU generik (akun ada/tidak ada sama saja) — tampilkan apa adanya.
  async function requestResetCode(e) {
    e.preventDefault();
    if (!resetIdentifier.trim()) { say("Isi email atau nomor HP akunmu dulu.", true); return; }
    setResetBusy(true);
    say("Meminta kode reset…");
    const r = await postAuth("/auth/password-reset/request", { identifier: resetIdentifier.trim() });
    setResetBusy(false);
    if (!r.ok) { say(friendlyServerError(r), true); return; }
    setResetStep(2);
    say(r.data?.message || "Kode reset dikirim bila akun itu ada. Berlaku 5 menit.");
  }

  // Langkah 2: verifikasi OTP reset -> terima token reset sekali pakai.
  async function verifyResetCode(e) {
    e.preventDefault();
    if (resetCode.replace(/\D/g, "").length !== 6) { say("Kode reset 6 digit.", true); return; }
    setResetBusy(true);
    say("Memeriksa kode reset…");
    const r = await postAuth("/auth/password-reset/verify", { identifier: resetIdentifier.trim(), code: resetCode });
    setResetBusy(false);
    if (!r.ok || !r.data?.reset_token) { say(friendlyServerError(r), true); return; }
    setResetToken(r.data.reset_token);
    setResetStep(3);
    say("Kode benar. Masukkan kata sandi baru.");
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
    if (newPassword.length < 8) { say("Kata sandi baru minimal 8 karakter.", true); return; }
    if (newPassword !== newPasswordConfirm) { say("Konfirmasi kata sandi tidak cocok.", true); return; }
    setResetBusy(true);
    say("Mengubah kata sandi…");
    const r = await postAuth("/auth/password-reset/confirm", {
      reset_token: resetToken,
      password: newPassword,
      password_confirm: newPasswordConfirm,
    });
    setResetBusy(false);
    if (!r.ok) { say(friendlyServerError(r), true); return; }
    setResetToken("");
    setResetDone(true);
    say(r.data?.message || "Kata sandi berhasil diubah. Masuk dengan kata sandi baru.");
  }

  function closeReset() {
    say("");
    setShowReset(false);
    setResetStep(1);
    setResetCode("");
    setResetToken("");
    setNewPassword("");
    setNewPasswordConfirm("");
    setResetDone(false);
  }

  const pwCheck = passwordCheck(password);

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
        {!googleReady && !googleFailed && (
          <div className="google-skeleton" role="status">
            <span className="spin" aria-hidden="true" />
            Memuat tombol Google…
          </div>
        )}
        {googleFailed && (
          <button type="button" className="btn btn-ghost" style={{ width: "100%", marginBottom: "0.5rem" }} onClick={googleFallback}>
            Lanjutkan dengan Google
          </button>
        )}
        <p style={{ textAlign: "center", color: "#5b6b8c" }}>— atau pakai email —</p>
        <form onSubmit={submit} noValidate>
          {!isLogin && (
            <>
              <div className={`field${showFieldError("nama") ? " invalid" : ""}`}>
                <label htmlFor="auth-nama">Nama lengkap</label>
                <input
                  id="auth-nama" value={nama} placeholder="Contoh: Budi Santoso" autoComplete="name"
                  onChange={(e) => { setNama(e.target.value); clearFieldError("nama"); }}
                  onBlur={() => touchField("nama", errNama(nama))}
                />
                {showFieldError("nama") && <p className="field-error" role="alert">{errors.nama}</p>}
              </div>
              <div className={`field${showFieldError("hp") ? " invalid" : ""}`}>
                <label htmlFor="auth-hp">No. HP / WhatsApp</label>
                <input
                  id="auth-hp" value={hp} placeholder="0812xxxx" inputMode="tel" autoComplete="tel"
                  onChange={(e) => { setHp(e.target.value); clearFieldError("hp"); }}
                  onBlur={() => touchField("hp", errHp(hp))}
                />
                {showFieldError("hp") && <p className="field-error" role="alert">{errors.hp}</p>}
              </div>
            </>
          )}
          <div className={`field${showFieldError("email") ? " invalid" : ""}`}>
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email" type="email" value={email} placeholder="nama@email.com" inputMode="email" autoComplete="email"
              onChange={(e) => { setEmail(e.target.value); clearFieldError("email"); }}
              onBlur={() => touchField("email", errEmail(email))}
            />
            {showFieldError("email") && <p className="field-error" role="alert">{errors.email}</p>}
          </div>
          <div className={`field${showFieldError("password") ? " invalid" : ""}`}>
            <label htmlFor="auth-password">Kata sandi</label>
            <input
              id="auth-password" type="password" value={password}
              placeholder={isLogin ? "Kata sandi akunmu" : "Contoh: Tinulung123"}
              autoComplete={isLogin ? "current-password" : "new-password"}
              onChange={(e) => { setPassword(e.target.value); clearFieldError("password"); }}
              onBlur={() => touchField("password", isLogin ? errPasswordMasuk(password) : errPasswordDaftar(password))}
            />
            {showFieldError("password") && <p className="field-error" role="alert">{errors.password}</p>}
            {!isLogin && (
              <ul className="pw-hints" aria-label="Syarat kata sandi">
                <li className={pwCheck.len ? "ok" : ""}>{pwCheck.len ? "✓" : "•"} Minimal 8 karakter</li>
                <li className={pwCheck.mix ? "ok" : ""}>{pwCheck.mix ? "✓" : "•"} Ada huruf dan angka</li>
              </ul>
            )}
          </div>
          {isLogin && (
            <p style={{ textAlign: "right", margin: "0.25rem 0 0" }}>
              <button type="button" className="link-btn" onClick={openReset}>
                Lupa kata sandi?
              </button>
            </p>
          )}
          <label className="agree">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>Saya menyetujui Syarat &amp; Ketentuan dan Kebijakan Privasi Tinulung by Bakulanku.</span>
          </label>
          <button className="btn" type="submit" style={{ width: "100%" }} disabled={!emailFormValid}>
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
              <button type="button" className="btn btn-ghost" style={{ width: "100%" }} onClick={openOtpLogin}>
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
        {!isLogin && (
          <div style={{ marginTop: "1rem", borderTop: "1px solid #e5e9f2", paddingTop: "1rem" }}>
            {!showRegOtp ? (
              <button type="button" className="btn btn-ghost" style={{ width: "100%" }} onClick={openRegOtp}>
                Daftar pakai nomor HP (OTP WhatsApp)
              </button>
            ) : !regSent ? (
              <form onSubmit={requestRegOtp} noValidate>
                <p style={{ fontSize: "0.9rem" }}>Daftar dengan OTP tidak memerlukan kata sandi — akun dibuat dari nomor HP-mu.</p>
                <div className={`field${regErrors.nama ? " invalid" : ""}`}>
                  <label htmlFor="reg-nama">Nama lengkap</label>
                  <input
                    id="reg-nama" value={regName} placeholder="Contoh: Budi Santoso" autoComplete="name"
                    onChange={(e) => { setRegName(e.target.value); setRegErrors((er) => ({ ...er, nama: "" })); }}
                    onBlur={() => setRegErrors((er) => ({ ...er, nama: errNama(regName) }))}
                  />
                  {regErrors.nama && <p className="field-error" role="alert">{regErrors.nama}</p>}
                </div>
                <div className={`field${regErrors.hp ? " invalid" : ""}`}>
                  <label htmlFor="reg-hp">No. HP / WhatsApp</label>
                  <input
                    id="reg-hp" value={regPhone} placeholder="0812xxxx" inputMode="tel" autoComplete="tel"
                    onChange={(e) => { setRegPhone(e.target.value); setRegErrors((er) => ({ ...er, hp: "" })); }}
                    onBlur={() => setRegErrors((er) => ({ ...er, hp: errHp(regPhone) }))}
                  />
                  {regErrors.hp && <p className="field-error" role="alert">{regErrors.hp}</p>}
                </div>
                <button className="btn" type="submit" style={{ width: "100%" }} disabled={regBusy}>{regBusy ? "Mengirim…" : "Kirim kode OTP"}</button>
                <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={closeRegOtp}>Batal, daftar pakai email</button></p>
              </form>
            ) : (
              <form onSubmit={verifyRegOtp}>
                <div className="field"><label>Kode OTP (6 digit, dikirim ke WhatsApp {regPhone})</label><input value={regCode} onChange={(e) => setRegCode(e.target.value)} placeholder="••••••" inputMode="numeric" maxLength={6} /></div>
                <button className="btn" type="submit" style={{ width: "100%" }} disabled={regBusy}>{regBusy ? "Memeriksa…" : "Buat akun dengan OTP"}</button>
                <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setRegSent(false); setRegCode(""); }}>Minta kode baru</button></p>
              </form>
            )}
          </div>
        )}
        {msg && <p role="alert" className={msgError ? "auth-msg auth-msg-error" : "auth-msg auth-msg-info"}>{msg}</p>}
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
