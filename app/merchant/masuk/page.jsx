"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { merchantDict } from "../../lib/i18n/merchant";
import OtpBoxes from "../../components/OtpBoxes";
import { MerchantTopBar } from "../merchant-shared";

// Masuk merchant Tinulung — dua cara (Batch A T Merchant,
// 11 Des 2026), pola app/driver/masuk/page.jsx:
//   1. OTP nomor HP lewat WhatsApp — minta kode ke endpoint yang
//      sudah ada (POST /auth/otp/request), verifikasi ke
//      POST /auth/merchant-otp { phone, code } → { user, merchant }.
//   2. Kata sandi: email ATAU nomor HP + kata sandi
//      (POST /auth/merchant-password { identifier, password }).
// Sesi diterbitkan server sebagai cookie httpOnly; sukses →
// /merchant/dashboard. TANPA lupa kata sandi: alur reset merchant
// belum ada, jadi tautannya tidak ditampilkan (jangan tautan mati).
// Dua bahasa: kamus mrc.* di app/lib/i18n/merchant.js lewat tm().
export default function MerchantMasuk() {
  const router = useRouter();
  const { lang } = useLanguage();
  const tm = (key, vars) => {
    let s = merchantDict[lang]?.[key] ?? merchantDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [mode, setMode] = useState("otp"); // "otp" | "password"
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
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
    setError("");
    setMsg("");
    if (!phone.trim()) { setError(tm("mrc.login.errPhoneEmpty")); return; }
    setBusy(true);
    const r = await apiFetch("/auth/otp/request", { method: "POST", body: { phone: phone.trim() } });
    setBusy(false);
    if (!r.ok) { setError(r.error === "unavailable" ? tm("mrc.login.errSend") : r.error || tm("mrc.login.errSend")); return; }
    setSent(true);
    setMsg(tm("mrc.login.sent"));
  }

  async function verify(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (code.replace(/\D/g, "").length !== 6) { setError(tm("mrc.login.errCode")); return; }
    setBusy(true);
    const r = await apiFetch("/auth/merchant-otp", {
      method: "POST",
      body: { phone: phone.trim(), code: code.replace(/\D/g, "") },
    });
    setBusy(false);
    if (!r.ok) { setError(r.error === "unavailable" ? tm("mrc.login.errSend") : r.error || tm("mrc.login.errWrong")); return; }
    onLoginSuccess(r);
  }

  async function loginPassword(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (!identifier.trim() || !password) { setError(tm("mrc.login.errPasswordEmpty")); return; }
    setBusy(true);
    const r = await apiFetch("/auth/merchant-password", {
      method: "POST",
      body: { identifier: identifier.trim(), password },
    });
    setBusy(false);
    if (!r.ok) { setError(r.error === "unavailable" ? tm("mrc.login.errSend") : r.error || tm("mrc.login.errCredentials")); return; }
    onLoginSuccess(r);
  }

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.login.title")} backHref="/merchant" />
      <p className="lead">{tm("mrc.login.lead")}</p>
      <div className="drv-seg" role="tablist" aria-label={tm("mrc.login.title")}>
        <button type="button" role="tab" aria-selected={mode === "otp"} className={"drv-seg-opt" + (mode === "otp" ? " active" : "")} onClick={() => switchMode("otp")}>
          {tm("mrc.login.modeOtp")}
        </button>
        <button type="button" role="tab" aria-selected={mode === "password"} className={"drv-seg-opt" + (mode === "password" ? " active" : "")} onClick={() => switchMode("password")}>
          {tm("mrc.login.modePassword")}
        </button>
      </div>
      {mode === "otp" && !sent ? (
        <form onSubmit={requestCode} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>{tm("mrc.login.phone")}</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={tm("mrc.login.phonePh")} inputMode="tel" autoComplete="tel" /></div>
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
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      )}
      <p>{tm("mrc.login.notRegistered")} <Link href="/merchant/daftar">{tm("mrc.login.registerHere")}</Link></p>
    </>
  );
}
