"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, setDriverSession } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import LanguageChip from "../LanguageChip";
import OtpBoxes from "../../components/OtpBoxes";

// Masuk driver Tinulung — OTP nomor HP lewat WhatsApp (migrasi 002).
// Pendaftaran (POST /drivers) TIDAK membuat sesi; sesi driver dibuat di
// sini setelah kode OTP 6 digit terverifikasi server. Bila nomor terdaftar
// sebagai driver, sesi berperan DRIVER dan driver_id tersimpan di cache
// tampilan (untuk parameter URL /drivers/[id]/...) — bukti login tetap
// cookie httpOnly di server.
// Dua bahasa (10 Des 2026, i18n batch kedua): kamus drv.* di
// app/lib/i18n/driver.js, dipakai lewat helper td() di bawah.
export default function DriverMasuk() {
  const router = useRouter();
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function requestCode(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (!phone.trim()) { setError(td("drv.login.errPhoneEmpty")); return; }
    setBusy(true);
    const r = await apiFetch("/auth/otp/request", { method: "POST", body: { phone: phone.trim() } });
    setBusy(false);
    if (!r.ok) { setError(r.error || td("drv.login.errSend")); return; }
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
    setBusy(false);
    if (!r.ok || !r.data?.user) { setError(r.error || td("drv.login.errWrong")); return; }
    const u = r.data.user;
    if (u.role !== "DRIVER" || !u.driver_id) {
      setError(td("drv.login.errNotDriver"));
      return;
    }
    setDriverSession({ id: u.driver_id, name: u.name || "", phone: u.phone || phone.trim() });
    setMsg(td("drv.login.ok"));
    setTimeout(() => router.push("/driver/dashboard"), 600);
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.75rem" }}>
        <LanguageChip />
      </div>
      <h1>{td("drv.login.title")}</h1>
      <p className="lead">{td("drv.login.lead")}</p>
      {!sent ? (
        <form onSubmit={requestCode} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>{td("drv.login.phone")}</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={td("drv.login.phonePh")} inputMode="tel" /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? td("drv.login.sending") : td("drv.login.sendCode")}</button>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : (
        <form onSubmit={verify} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label htmlFor="drv-code-0">{td("drv.login.codeLabel", { phone })}</label><OtpBoxes idPrefix="drv-code" value={code} onChange={setCode} disabled={busy} autoFocus /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? td("drv.login.checking") : td("drv.login.submit")}</button>
          <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setSent(false); setCode(""); }}>{td("drv.login.changeNumber")}</button></p>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      )}
      <p>{td("drv.login.notRegistered")} <Link href="/driver/daftar">{td("drv.login.registerHere")}</Link></p>
      <p><Link href="/driver">{td("drv.login.back")}</Link></p>
    </>
  );
}
