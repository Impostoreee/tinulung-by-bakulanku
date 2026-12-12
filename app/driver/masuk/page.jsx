"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, setDriverSession } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import OtpBoxes from "../../components/OtpBoxes";

// Masuk driver Tinulung — dua cara (11 Des 2026):
//   1. OTP nomor HP lewat WhatsApp (migrasi 002) — cara utama.
//   2. Kata sandi: email ATAU nomor HP + kata sandi (POST
//      /auth/driver-password). Login kata sandi aktif setelah driver
//      masuk dengan OTP sekali (verifikasi nomor HP). Sesi yang
//      diterbitkan sama dengan sesi login OTP.
// Pendaftaran (POST /drivers) TIDAK membuat sesi; sesi driver dibuat di
// sini setelah kode OTP 6 digit terverifikasi server. Bila nomor terdaftar
// sebagai driver, sesi berperan DRIVER dan driver_id tersimpan di cache
// tampilan (untuk parameter URL /drivers/[id]/...) — bukti login tetap
// cookie httpOnly di server.
// Lupa kata sandi memakai alur reset yang sudah ada
// (/auth/password-reset/*): kode OTP ke nomor HP terdaftar, lalu kata
// sandi baru. Token reset sekali pakai; semua sesi dicabut setelah kata
// sandi diganti lewat alur ini.
// Dua bahasa (10 Des 2026, i18n batch kedua): kamus drv.* di
// app/lib/i18n/driver.js, dipakai lewat helper td() di bawah.
export default function DriverMasuk() {
  // JANGAN prefetch /dashboard sebelum login (bug video 12 Des
  // 2026 putaran 4): middleware mengalihkan tamu ke /masuk dan
  // hasil pengalihan itu tersimpan di router cache Next — sesudah
  // login sukses router.push("/dashboard") memakai cache lama dan
  // halaman KEMBALI ke form OTP kosong, driver harus login dua
  // kali. Navigasi sesudah login memakai muat penuh
  // (location.replace) supaya cookie sesi baru selalu terbaca
  // middleware dan cache pengalihan tidak pernah dipakai.
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [mode, setMode] = useState("otp"); // "otp" | "password" | "forgot"
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  // Masuk kata sandi.
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  // Lupa kata sandi: langkah 1 identifier, 2 kode, 3 kata sandi baru.
  const [resetStep, setResetStep] = useState(1);
  const [resetCode, setResetCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  // Kirim ulang kode (audit 12 Des 2026): sebelumnya tidak ada tombol
  // kirim ulang di layar kode masuk/lupa — kode tidak sampai =
  // buntu (harus ganti nomor lalu mulai lagi). Cooldown 60 detik
  // selaras server (OTP_RESEND_COOLDOWN_SECONDS).
  const [resendUntil, setResendUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const resendLeft = Math.max(0, Math.ceil((resendUntil - nowMs) / 1000));
  useEffect(() => {
    if (resendUntil <= Date.now()) return undefined;
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(t);
  }, [resendUntil]);
  function armResendCooldown(waitSeconds = 60) {
    const now = Date.now();
    setNowMs(now);
    setResendUntil(now + waitSeconds * 1000);
  }
  function cooldownFromError(error) {
    const m = /(\d+)\s*(detik|second)/i.exec(String(error || ""));
    return m ? Math.min(60, Math.max(1, Number(m[1]))) : 60;
  }

  function switchMode(next) {
    setMode(next);
    setError("");
    setMsg("");
    if (next === "forgot") setResetStep(1);
  }

  async function requestCode(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (!phone.trim()) { setError(td("drv.login.errPhoneEmpty")); return; }
    setBusy(true);
    const r = await apiFetch("/auth/otp/request", { method: "POST", body: { phone: phone.trim() } });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 429) { armResendCooldown(cooldownFromError(r.error)); setSent(true); }
      setError(r.error || td("drv.login.errSend"));
      return;
    }
    armResendCooldown();
    setSent(true);
    setMsg(td("drv.login.sent"));
  }

  async function verify(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (code.replace(/\D/g, "").length !== 6) { setError(td("drv.login.errCode")); return; }
    setBusy(true);
    const r = await apiFetch("/auth/otp/verify", {
      method: "POST",
      body: { phone: phone.trim(), code },
    });
    if (!r.ok || !r.data?.user) setBusy(false);
    if (!r.ok || !r.data?.user) { setError(r.error || td("drv.login.errWrong")); return; }
    const u = r.data.user;
    if (u.role !== "DRIVER" || !u.driver_id) {
      setBusy(false);
      setError(td("drv.login.errNotDriver"));
      return;
    }
    setDriverSession({ id: u.driver_id, name: u.name || "", phone: u.phone || phone.trim() });
    setMsg(td("drv.login.ok"));
    window.location.replace("/dashboard");
  }

  async function loginPassword(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (!identifier.trim() || !password) { setError(td("drv.login.errPasswordEmpty")); return; }
    setBusy(true);
    const r = await apiFetch("/auth/driver-password", {
      method: "POST",
      body: { identifier: identifier.trim(), password },
    });
    if (!r.ok || !r.data?.user) setBusy(false);
    if (!r.ok || !r.data?.user) { setError(r.error || td("drv.login.errCredentials")); return; }
    const u = r.data.user;
    if (u.role !== "DRIVER" || !u.driver_id) {
      setBusy(false);
      setError(td("drv.login.errNotDriver"));
      return;
    }
    setDriverSession({ id: u.driver_id, name: u.name || "", phone: u.phone || "" });
    setMsg(td("drv.login.ok"));
    window.location.replace("/dashboard");
  }

  async function requestReset(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (!identifier.trim()) { setError(td("drv.login.errPasswordEmpty")); return; }
    setBusy(true);
    await apiFetch("/auth/password-reset/request", {
      method: "POST",
      body: { identifier: identifier.trim() },
    });
    setBusy(false);
    armResendCooldown();
    // Respons selalu generik (anti-enumerasi) — tampilkan pesan yang sama.
    setResetStep(2);
    setMsg(td("drv.login.resetSent"));
  }

  async function verifyReset(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (resetCode.replace(/\D/g, "").length !== 6) { setError(td("drv.login.errResetCode")); return; }
    setBusy(true);
    const r = await apiFetch("/auth/password-reset/verify", {
      method: "POST",
      body: { identifier: identifier.trim(), code: resetCode },
    });
    setBusy(false);
    if (!r.ok || !r.data?.reset_token) { setError(r.error || td("drv.login.errWrong")); return; }
    setResetToken(r.data.reset_token);
    setResetStep(3);
  }

  async function confirmReset(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (newPassword.length < 8 || newPassword !== newPasswordConfirm) {
      setError(td("drv.login.errResetPassword"));
      return;
    }
    setBusy(true);
    const r = await apiFetch("/auth/password-reset/confirm", {
      method: "POST",
      body: { reset_token: resetToken, password: newPassword, password_confirm: newPasswordConfirm },
    });
    setBusy(false);
    if (!r.ok) { setError(r.error || td("drv.login.errWrong")); return; }
    setResetStep(4);
    setMsg(td("drv.login.resetDone"));
  }

  return (
    <div className="drv2-page drv2-auth">
      <div className="drv2-auth-hero">
        <h1>{mode === "forgot" ? td("drv.login.resetTitle") : td("drv.login.title")}</h1>
        <p>{mode === "forgot" ? td("drv.login.resetLead") : td("drv.login.lead")}</p>
      </div>
      <div className="drv2-auth-body">
      {mode !== "forgot" && (
        <div className="drv-seg" role="tablist" aria-label={td("drv.login.title")}>
          <button type="button" role="tab" aria-selected={mode === "otp"} className={"drv-seg-opt" + (mode === "otp" ? " active" : "")} onClick={() => switchMode("otp")}>
            {td("drv.login.modeOtp")}
          </button>
          <span className="drv-seg-divider" aria-hidden="true" />
          <button type="button" role="tab" aria-selected={mode === "password"} className={"drv-seg-opt" + (mode === "password" ? " active" : "")} onClick={() => switchMode("password")}>
            {td("drv.login.modePassword")}
          </button>
        </div>
      )}
      {mode === "otp" && !sent ? (
        <form onSubmit={requestCode} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>{td("drv.login.phone")}</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={td("drv.login.phonePh")} inputMode="tel" /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? td("drv.login.sending") : td("drv.login.sendCode")}</button>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : mode === "otp" ? (
        <form onSubmit={verify} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label htmlFor="drv-code-0">{td("drv.login.codeLabel", { phone })}</label><OtpBoxes idPrefix="drv-code" value={code} onChange={setCode} disabled={busy} autoFocus /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}><span key={busy ? "busy" : "idle"}>{busy ? td("drv.login.checking") : td("drv.login.submit")}</span></button>
          <p style={{ fontSize: "0.85rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-ghost" disabled={busy || resendLeft > 0} onClick={(e) => { setCode(""); requestCode(e); }}>
              {resendLeft > 0 ? td("drv.login.resendIn", { seconds: resendLeft }) : td("drv.login.resend")}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => { setSent(false); setCode(""); }}>{td("drv.login.changeNumber")}</button>
          </p>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : mode === "password" ? (
        <form onSubmit={loginPassword} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>{td("drv.login.identifier")}</label><input value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder={td("drv.login.identifierPh")} autoComplete="username" /></div>
          <div className="field"><label>{td("drv.login.password")}</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}><span key={busy ? "busy" : "idle"}>{busy ? td("drv.login.checking") : td("drv.login.passwordSubmit")}</span></button>
          <p style={{ fontSize: "0.85rem" }}>
            <button type="button" className="btn btn-ghost" onClick={() => switchMode("forgot")}>{td("drv.login.forgot")}</button>
          </p>
          <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{td("drv.login.passwordHint")}</p>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : resetStep === 1 ? (
        <form onSubmit={requestReset} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>{td("drv.login.identifier")}</label><input value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder={td("drv.login.identifierPh")} autoComplete="username" /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? td("drv.login.sending") : td("drv.login.sendCode")}</button>
          <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => switchMode("password")}>{td("drv.login.backToLogin")}</button></p>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : resetStep === 2 ? (
        <form onSubmit={verifyReset} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label htmlFor="drv-reset-0">{td("drv.login.resetCodeLabel")}</label><OtpBoxes idPrefix="drv-reset" value={resetCode} onChange={setResetCode} disabled={busy} autoFocus /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}><span key={busy ? "busy" : "idle"}>{busy ? td("drv.login.checking") : td("drv.login.submit")}</span></button>
          <p style={{ fontSize: "0.85rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-ghost" disabled={busy || resendLeft > 0} onClick={(e) => { setResetCode(""); requestReset(e); }}>
              {resendLeft > 0 ? td("drv.login.resendIn", { seconds: resendLeft }) : td("drv.login.resend")}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setResetStep(1)}>{td("drv.login.changeNumber")}</button>
          </p>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : resetStep === 3 ? (
        <form onSubmit={confirmReset} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>{td("drv.login.newPassword")}</label><input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" /></div>
          <div className="field"><label>{td("drv.login.passwordConfirm")}</label><input type="password" value={newPasswordConfirm} onChange={(e) => setNewPasswordConfirm(e.target.value)} autoComplete="new-password" /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? td("drv.login.sending") : td("drv.login.resetSubmit")}</button>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : (
        <div className="card" style={{ maxWidth: 560 }}>
          <p>{msg || td("drv.login.resetDone")}</p>
          <button type="button" className="btn" style={{ width: "100%" }} onClick={() => switchMode("password")}>{td("drv.login.passwordMode")}</button>
        </div>
      )}
      <p className="drv2-auth-alt">{td("drv.login.notRegistered")} <Link href="/daftar">{td("drv.login.registerHere")}</Link></p>
      <p className="drv2-auth-alt"><Link href="/">{td("drv.login.back")}</Link></p>
      </div>
    </div>
  );
}
