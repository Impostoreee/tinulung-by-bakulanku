"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { merchantDict } from "../../lib/i18n/merchant";
import OtpBoxes from "../../components/OtpBoxes";
import { MerchantTopBar, useSyncGuard } from "../merchant-shared";

// Masuk merchant Tinulung — dua cara (Batch A T Merchant,
// 11 Des 2026), pola app/driver/masuk/page.jsx:
//   1. OTP nomor HP lewat WhatsApp — minta kode ke endpoint yang
//      sudah ada (POST /auth/otp/request), verifikasi ke
//      POST /auth/merchant-otp { phone, code } → { user, merchant }.
//   2. Kata sandi: email ATAU nomor HP + kata sandi
//      (POST /auth/merchant-password { identifier, password }).
// Sesi diterbitkan server sebagai cookie httpOnly; sukses →
// /merchant/dashboard. Lupa kata sandi (audit 12 Des 2026): alur
// reset yang sama dengan driver — POST /auth/password-reset/
// request|verify|confirm (kode WhatsApp 6 digit, respons generik
// anti-enumerasi).
// Dua bahasa: kamus mrc.* di app/lib/i18n/merchant.js lewat tm().
export default function MerchantMasuk() {
  const router = useRouter();
  const { lang } = useLanguage();
  const tm = (key, vars) => {
    let s = merchantDict[lang]?.[key] ?? merchantDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [mode, setMode] = useState("otp"); // "otp" | "password" | "forgot"
  const guard = useSyncGuard();
  const [resetStep, setResetStep] = useState(1); // 1 minta, 2 kode, 3 kata sandi baru, 4 selesai
  const [resetCode, setResetCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  // Terima undangan staf pending (bug 5): akun dibuat server saat
  // undangan diterima dengan OTP; nama diisi penerima sendiri.
  const [acceptInvite, setAcceptInvite] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  // Masuk kata sandi.
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  function switchMode(next) {
    setMode(next);
    setError("");
    setMsg("");
  }

  function onLoginSuccess(r) {
    if (!r.data?.user && !r.data?.merchant) {
      setError(tm("mrc.login.errNotMerchant"));
      return;
    }
    setMsg(tm("mrc.login.ok"));
    setTimeout(() => router.push("/merchant/dashboard"), 600);
  }

  async function requestCode(e) {
    e.preventDefault();
    if (!guard.tryLock()) return;
    try {
    setError("");
    setMsg("");
    if (!phone.trim()) { setError(tm("mrc.login.errPhoneEmpty")); guard.unlock(); return; }
    setBusy(true);
    const r = await apiFetch("/auth/otp/request", { method: "POST", body: { phone: phone.trim() } });
    setBusy(false); guard.unlock();
    if (!r.ok) { setError(r.error === "unavailable" ? tm("mrc.login.errSend") : r.error || tm("mrc.login.errSend")); return; }
    setSent(true);
    setMsg(tm("mrc.login.sent"));
    } finally { guard.unlock(); }
  }

  async function verify(e) {
    e.preventDefault();
    if (!guard.tryLock()) return;
    try {
    setError("");
    setMsg("");
    if (code.replace(/\D/g, "").length !== 6) { setError(tm("mrc.login.errCode")); guard.unlock(); return; }
    setBusy(true);
    const r = acceptInvite
      ? await apiFetch("/merchants/staff-invitations/accept", {
          method: "POST",
          body: {
            phone: phone.trim(),
            code: code.replace(/\D/g, ""),
            name: inviteName.trim(),
          },
        })
      : await apiFetch("/auth/merchant-otp", {
          method: "POST",
          body: { phone: phone.trim(), code: code.replace(/\D/g, "") },
        });
    setBusy(false); guard.unlock();
    if (!r.ok) { setError(r.error === "unavailable" ? tm("mrc.login.errSend") : r.error || tm("mrc.login.errWrong")); return; }
    onLoginSuccess(r);
    } finally { guard.unlock(); }
  }

  async function loginPassword(e) {
    e.preventDefault();
    if (!guard.tryLock()) return;
    try {
    setError("");
    setMsg("");
    if (!identifier.trim() || !password) { setError(tm("mrc.login.errPasswordEmpty")); guard.unlock(); return; }
    setBusy(true);
    const r = await apiFetch("/auth/merchant-password", {
      method: "POST",
      body: { identifier: identifier.trim(), password },
    });
    setBusy(false); guard.unlock();
    if (!r.ok) { setError(r.error === "unavailable" ? tm("mrc.login.errSend") : r.error || tm("mrc.login.errCredentials")); return; }
    onLoginSuccess(r);
    } finally { guard.unlock(); }
  }

  async function requestReset(e) {
    e.preventDefault();
    if (!guard.tryLock()) return;
    setError(""); setMsg("");
    if (!identifier.trim()) { setError(tm("mrc.login.errPasswordEmpty")); guard.unlock(); return; }
    setBusy(true);
    try {
      await apiFetch("/auth/password-reset/request", {
        method: "POST",
        body: { identifier: identifier.trim() },
      });
      // Respons selalu generik (anti-enumerasi).
      setResetStep(2);
      setMsg(tm("mrc.login.resetSent"));
    } finally {
      setBusy(false);
      guard.unlock();
    }
  }

  async function verifyReset(e) {
    e.preventDefault();
    if (!guard.tryLock()) return;
    setError(""); setMsg("");
    if (resetCode.replace(/\D/g, "").length !== 6) {
      setError(tm("mrc.login.errResetCode")); guard.unlock(); return;
    }
    setBusy(true);
    try {
      const r = await apiFetch("/auth/password-reset/verify", {
        method: "POST",
        body: { identifier: identifier.trim(), code: resetCode.replace(/\D/g, "") },
      });
      if (!r.ok || !r.data?.reset_token) {
        setError(r.error || tm("mrc.login.errWrong"));
        return;
      }
      setResetToken(r.data.reset_token);
      setResetStep(3);
    } finally {
      setBusy(false);
      guard.unlock();
    }
  }

  async function confirmReset(e) {
    e.preventDefault();
    if (!guard.tryLock()) return;
    setError(""); setMsg("");
    if (newPassword.length < 8 || newPassword !== newPasswordConfirm) {
      setError(tm("mrc.login.errResetPassword")); guard.unlock(); return;
    }
    setBusy(true);
    try {
      const r = await apiFetch("/auth/password-reset/confirm", {
        method: "POST",
        body: { reset_token: resetToken, password: newPassword, password_confirm: newPasswordConfirm },
      });
      if (!r.ok) { setError(r.error || tm("mrc.login.errWrong")); return; }
      setResetStep(4);
      setMsg(tm("mrc.login.resetDone"));
    } finally {
      setBusy(false);
      guard.unlock();
    }
  }

  return (
    <>
      <MerchantTopBar tm={tm} title={mode === "forgot" ? tm("mrc.login.resetTitle") : tm("mrc.login.title")} backHref="/merchant" />
      <p className="lead">{mode === "forgot" ? tm("mrc.login.resetLead") : tm("mrc.login.lead")}</p>
      {mode !== "forgot" && (
      <div className="drv-seg" role="tablist" aria-label={tm("mrc.login.title")}>
        <button type="button" role="tab" aria-selected={mode === "otp"} className={"drv-seg-opt" + (mode === "otp" ? " active" : "")} onClick={() => switchMode("otp")}>
          {tm("mrc.login.modeOtp")}
        </button>
        <button type="button" role="tab" aria-selected={mode === "password"} className={"drv-seg-opt" + (mode === "password" ? " active" : "")} onClick={() => switchMode("password")}>
          {tm("mrc.login.modePassword")}
        </button>
      </div>
      )}
      {mode === "forgot" ? (
        resetStep === 1 ? (
          <form onSubmit={requestReset} className="card" style={{ maxWidth: 560 }}>
            <div className="field"><label>{tm("mrc.login.identifier")}</label><input value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder={tm("mrc.login.identifierPh")} autoComplete="username" /></div>
            <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? tm("mrc.login.sending") : tm("mrc.login.resetSend")}</button>
            {error && <p>{error}</p>}
            {msg && <p>{msg}</p>}
          </form>
        ) : resetStep === 2 ? (
          <form onSubmit={verifyReset} className="card" style={{ maxWidth: 560 }}>
            <div className="field"><label htmlFor="mrc-reset-0">{tm("mrc.login.resetCode")}</label><OtpBoxes idPrefix="mrc-reset" value={resetCode} onChange={setResetCode} disabled={busy} autoFocus /></div>
            <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? tm("mrc.login.checking") : tm("mrc.login.resetVerify")}</button>
            {error && <p>{error}</p>}
            {msg && <p>{msg}</p>}
          </form>
        ) : resetStep === 3 ? (
          <form onSubmit={confirmReset} className="card" style={{ maxWidth: 560 }}>
            <div className="field"><label>{tm("mrc.login.resetNewPassword")}</label><input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" /></div>
            <div className="field"><label>{tm("mrc.login.resetConfirmPassword")}</label><input type="password" value={newPasswordConfirm} onChange={(e) => setNewPasswordConfirm(e.target.value)} autoComplete="new-password" /></div>
            <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? tm("mrc.login.checking") : tm("mrc.login.resetSubmit")}</button>
            {error && <p>{error}</p>}
            {msg && <p>{msg}</p>}
          </form>
        ) : (
          <div className="card" style={{ maxWidth: 560 }}>
            {msg && <p>{msg}</p>}
            <button type="button" className="btn" style={{ width: "100%" }} onClick={() => { setMode("password"); setResetStep(1); setMsg(""); }}>
              {tm("mrc.login.backToLogin")}
            </button>
          </div>
        )
      ) : mode === "otp" && !sent ? (
        <form onSubmit={requestCode} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>{tm("mrc.login.phone")}</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={tm("mrc.login.phonePh")} inputMode="tel" autoComplete="tel" /></div>
          <label className="mrc-check-row">
            <input type="checkbox" checked={acceptInvite} onChange={(e) => setAcceptInvite(e.target.checked)} />
            {tm("mrc.login.acceptInvite")}
          </label>
          {acceptInvite && (
            <>
              <p style={{ fontSize: "0.88rem", color: "#5b6b8c", margin: "0.25rem 0 0.75rem" }}>{tm("mrc.login.acceptInviteHint")}</p>
              <div className="field"><label>{tm("mrc.login.yourName")}</label><input value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder={tm("mrc.login.yourNamePh")} autoComplete="name" /></div>
            </>
          )}
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? tm("mrc.login.sending") : tm("mrc.login.sendCode")}</button>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : mode === "otp" ? (
        <form onSubmit={verify} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label htmlFor="mrc-code-0">{tm("mrc.login.codeLabel", { phone })}</label><OtpBoxes idPrefix="mrc-code" value={code} onChange={setCode} disabled={busy} autoFocus /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? tm("mrc.login.checking") : tm("mrc.login.submit")}</button>
          <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setSent(false); setCode(""); }}>{tm("mrc.login.changeNumber")}</button></p>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : (
        <form onSubmit={loginPassword} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>{tm("mrc.login.identifier")}</label><input value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder={tm("mrc.login.identifierPh")} autoComplete="username" /></div>
          <div className="field"><label>{tm("mrc.login.password")}</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? tm("mrc.login.checking") : tm("mrc.login.passwordSubmit")}</button>
          <p style={{ fontSize: "0.9rem" }}>
            <button type="button" className="btn btn-ghost" onClick={() => { setMode("forgot"); setResetStep(1); setError(""); setMsg(""); }}>
              {tm("mrc.login.forgot")}
            </button>
          </p>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      )}
      {mode === "forgot" && resetStep !== 4 && (
        <p>
          <button type="button" className="btn btn-ghost" onClick={() => { setMode("password"); setError(""); setMsg(""); }}>
            {tm("mrc.login.backToLogin")}
          </button>
        </p>
      )}
      <p>{tm("mrc.login.notRegistered")} <Link href="/merchant/daftar">{tm("mrc.login.registerHere")}</Link></p>
    </>
  );
}
