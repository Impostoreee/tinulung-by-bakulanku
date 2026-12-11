"use client";
import { useState } from "react";
import { getDeviceSignals } from "../../lib/device-signals";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { merchantDict } from "../../lib/i18n/merchant";
import { MerchantTopBar, PhotoUploadField, useSyncGuard } from "../merchant-shared";

// Formulir pendaftaran merchant (Batch A T Merchant, 11 Des 2026).
// POST /api/tinulung/merchants/register sebagai multipart/form-data
// (foto outlet opsional) — fetch langsung dengan credentials include
// dan envelope { ok, data, error } dibaca manual, pola upload
// app/driver/dokumen/page.jsx. Sukses 201 { user, merchant } + cookie
// sesi dari server → lanjut ke /merchant/dashboard (status warung
// PENDING sampai admin memverifikasi manual).
// Verifikasi OTP nomor HP memakai alur REGISTRATION yang sudah ada,
// pola persis app/driver/daftar/page.jsx: nomor HP wajib terbukti
// milik pendaftar sebelum akun + kata sandi dibuat.
// Dua bahasa: kamus mrc.* di app/lib/i18n/merchant.js lewat tm().
export default function MerchantDaftar() {
  const router = useRouter();
  const { lang } = useLanguage();
  const tm = (key, vars) => {
    let s = merchantDict[lang]?.[key] ?? merchantDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [form, setForm] = useState({
    owner_name: "", phone: "", email: "",
    password: "", passwordConfirm: "",
    nama: "", alamat: "", telepon: "",
    bank_name: "", account_number: "", account_holder: "",
  });
  const [foto, setFoto] = useState(null);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  // Verifikasi OTP pendaftaran — sama seperti driver: server menolak
  // pendaftaran bila tidak ada kode REGISTRATION terverifikasi.
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpMsg, setOtpMsg] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  const guard = useSyncGuard();
  const otpGuard = useSyncGuard();

  function normalizePhoneInput(p) {
    const digits = String(p || "").replace(/[^0-9]/g, "");
    if (digits.startsWith("62")) return `+${digits}`;
    if (digits.startsWith("08")) return `+62${digits.slice(1)}`;
    return `+${digits}`;
  }

  function validPhone(p) {
    // +62 / 62 / 08… → normalisasi ke +62…
    const d = p.replace(/[^0-9]/g, "");
    return d.startsWith("62") || d.startsWith("08");
  }

  async function requestRegOtp() {
    if (otpBusy || !otpGuard.tryLock()) return;
    if (!validPhone(form.phone)) {
      setOtpMsg(tm("mrc.register.errPhone"));
      otpGuard.unlock();
      return;
    }
    setOtpBusy(true);
    setOtpMsg("");
    const r = await apiFetch("/auth/otp/registration/request", {
      method: "POST",
      body: { phone: normalizePhoneInput(form.phone) },
    });
    setOtpBusy(false); otpGuard.unlock();
    if (r.ok) {
      setOtpSent(true);
      setOtpMsg(tm("mrc.register.otpSent"));
    } else {
      setOtpMsg(r.error === "unavailable" ? tm("mrc.register.errUnavailable") : tm("mrc.register.errFailed", { error: r.error }));
    }
  }

  async function verifyRegOtp() {
    if (otpBusy || !otpGuard.tryLock()) return;
    if (otpCode.replace(/\D/g, "").length !== 6) {
      setOtpMsg(tm("mrc.register.errOtpCode"));
      otpGuard.unlock();
      return;
    }
    setOtpBusy(true);
    setOtpMsg("");
    const r = await apiFetch("/auth/otp/registration/verify", {
      method: "POST",
      body: { phone: normalizePhoneInput(form.phone), code: otpCode.replace(/\D/g, "") },
    });
    setOtpBusy(false); otpGuard.unlock();
    if (r.ok) {
      setOtpVerified(true);
      setOtpMsg(tm("mrc.register.phoneVerified"));
    } else {
      setOtpMsg(r.error === "unavailable" ? tm("mrc.register.errUnavailable") : tm("mrc.register.errFailed", { error: r.error }));
    }
  }

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    if (!guard.tryLock()) return;
    try {
    setError("");
    setMsg("");
    if (
      !form.owner_name.trim() || !form.phone.trim() || !form.email.trim() ||
      !form.nama.trim() || !form.alamat.trim() ||
      !form.bank_name.trim() || !form.account_number.trim() || !form.account_holder.trim()
    ) {
      setError(tm("mrc.register.errRequired"));
      guard.unlock(); return;
    }
    if (!validPhone(form.phone)) {
      setError(tm("mrc.register.errPhone"));
      guard.unlock(); return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError(tm("mrc.register.errEmail"));
      guard.unlock(); return;
    }
    if (form.password.length < 8 || form.password !== form.passwordConfirm) {
      setError(tm("mrc.register.errPassword"));
      guard.unlock(); return;
    }
    if (!otpVerified) {
      setError(tm("mrc.register.errPhoneNotVerified"));
      guard.unlock(); return;
    }
    if (foto && foto.size > 5 * 1024 * 1024) {
      setError(tm("mrc.register.errPhotoTooBig"));
      guard.unlock(); return;
    }
    setSending(true);
    const body = new FormData();
    body.append("owner_name", form.owner_name.trim());
    body.append("phone", normalizePhoneInput(form.phone));
    body.append("email", form.email.trim());
    body.append("password", form.password);
    body.append("password_confirm", form.passwordConfirm);
    body.append("nama", form.nama.trim());
    body.append("alamat", form.alamat.trim());
    if (form.telepon.trim()) body.append("telepon", form.telepon.trim());
    body.append("bank_name", form.bank_name.trim());
    body.append("account_number", form.account_number.trim());
    body.append("account_holder", form.account_holder.trim());
    for (const [k, v] of Object.entries(getDeviceSignals())) body.append(k, v);
    if (foto) body.append("foto", foto);
    let res;
    try {
      res = await fetch("/api/tinulung/merchants/register", {
        method: "POST",
        credentials: "include",
        body,
      });
    } catch {
      setSending(false);
      setError(tm("mrc.register.errUnavailable"));
      return;
    }
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    setSending(false);
    if (res.ok && raw?.ok) {
      setMsg(tm("mrc.register.ok"));
      setTimeout(() => router.push("/merchant/dashboard"), 800);
    } else if (res.status === 503) {
      setError(tm("mrc.register.errUnavailable"));
    } else {
      // Error server ditampilkan apa adanya.
      setError(tm("mrc.register.errFailed", { error: raw?.error || raw?.message || `HTTP ${res.status}` }));
    }
    } finally { guard.unlock(); }
  }

  const sectionTitle = { fontSize: "1.05rem", fontWeight: 800, margin: "1.25rem 0 0.75rem" };

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.register.title")} backHref="/merchant" />
      <p className="lead">{tm("mrc.register.lead")}</p>
      <form onSubmit={submit} className="card" style={{ maxWidth: 560 }}>
        <h2 style={{ ...sectionTitle, marginTop: 0 }}>{tm("mrc.register.ownerTitle")}</h2>
        <div className="field"><label>{tm("mrc.register.ownerName")}</label><input value={form.owner_name} onChange={(e) => set("owner_name", e.target.value)} placeholder={tm("mrc.register.ownerNamePh")} autoComplete="name" /></div>
        <div className="field"><label>{tm("mrc.register.phone")}</label><input value={form.phone} onChange={(e) => { set("phone", e.target.value); if (otpVerified) { setOtpVerified(false); setOtpSent(false); setOtpCode(""); setOtpMsg(""); } }} placeholder="+62…" inputMode="tel" autoComplete="tel" /><small style={{ color: "#5b6b8c" }}>{tm("mrc.register.phoneHint")}</small></div>
        <div className="field" style={{ background: "#F0F6FF", border: "1px solid #DCEBFF", borderRadius: 14, padding: "0.85rem" }}>
          <label>{tm("mrc.register.phoneVerify")}</label>
          {otpVerified ? (
            <p style={{ margin: "0.25rem 0 0" }}>✓ {tm("mrc.register.phoneVerified")}</p>
          ) : (
            <>
              <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", margin: "0.25rem 0 0" }}>
                <button type="button" className="btn btn-ghost" onClick={requestRegOtp} disabled={otpBusy}>{otpBusy ? tm("mrc.register.sending") : tm("mrc.register.sendOtp")}</button>
              </p>
              {otpSent && (
                <div style={{ marginTop: "0.5rem" }}>
                  <input value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" autoComplete="one-time-code" />
                  <p style={{ display: "flex", gap: "0.5rem", margin: "0.5rem 0 0" }}>
                    <button type="button" className="btn" onClick={verifyRegOtp} disabled={otpBusy}>{otpBusy ? tm("mrc.register.sending") : tm("mrc.register.verifyOtp")}</button>
                  </p>
                </div>
              )}
              {otpMsg && <p style={{ margin: "0.5rem 0 0" }}>{otpMsg}</p>}
            </>
          )}
        </div>
        <div className="field"><label>{tm("mrc.register.email")}</label><input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="nama@email.com" autoComplete="email" /></div>
        <div className="field"><label>{tm("mrc.register.password")}</label><input type="password" value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" /><small style={{ color: "#5b6b8c" }}>{tm("mrc.register.passwordHint")}</small></div>
        <div className="field"><label>{tm("mrc.register.passwordConfirm")}</label><input type="password" value={form.passwordConfirm} onChange={(e) => set("passwordConfirm", e.target.value)} autoComplete="new-password" /></div>

        <h2 style={sectionTitle}>{tm("mrc.register.shopTitle")}</h2>
        <div className="field"><label>{tm("mrc.register.shopName")}</label><input value={form.nama} onChange={(e) => set("nama", e.target.value)} placeholder={tm("mrc.register.shopNamePh")} /></div>
        <div className="field"><label>{tm("mrc.register.shopAddress")}</label><textarea value={form.alamat} onChange={(e) => set("alamat", e.target.value)} placeholder={tm("mrc.register.shopAddressPh")} rows={3} /></div>
        <div className="field"><label>{tm("mrc.register.shopPhone")}</label><input value={form.telepon} onChange={(e) => set("telepon", e.target.value)} placeholder={tm("mrc.register.shopPhonePh")} inputMode="tel" /></div>
        <PhotoUploadField
          tm={tm} id="mrc-daftar-foto" label={tm("mrc.register.shopPhoto")}
          hint={tm("mrc.register.shopPhotoHint")} file={foto} onPick={setFoto}
        />

        <h2 style={sectionTitle}>{tm("mrc.register.bankTitle")}</h2>
        <div className="mrc-warnbox"><b>{tm("mrc.register.accountHolder")}</b> — {tm("mrc.register.ktpWarn")}</div>
        <div className="field"><label>{tm("mrc.register.bankName")}</label><input value={form.bank_name} onChange={(e) => set("bank_name", e.target.value)} placeholder={tm("mrc.register.bankNamePh")} /></div>
        <div className="field"><label>{tm("mrc.register.accountNumber")}</label><input value={form.account_number} onChange={(e) => set("account_number", e.target.value)} placeholder={tm("mrc.register.accountNumberPh")} inputMode="numeric" /></div>
        <div className="field"><label>{tm("mrc.register.accountHolder")}</label><input value={form.account_holder} onChange={(e) => set("account_holder", e.target.value)} placeholder={tm("mrc.register.accountHolderPh")} /><small style={{ color: "#5b6b8c" }}>{tm("mrc.register.bankHint")}</small></div>

        <button className="btn" type="submit" disabled={sending} style={{ width: "100%" }}>{sending ? tm("mrc.register.sending") : tm("mrc.register.submit")}</button>
        {msg && <p>{msg}</p>}
        {error && <p>{error}</p>}
      </form>
      <p>{tm("mrc.register.alreadyRegistered")} <Link href="/merchant/masuk">{tm("mrc.register.loginHere")}</Link></p>
    </>
  );
}
