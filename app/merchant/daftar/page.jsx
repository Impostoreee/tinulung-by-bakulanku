"use client";
import { useState } from "react";
import { getDeviceSignals } from "../../lib/device-signals";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { merchantDict } from "../../lib/i18n/merchant";
import {
  MerchantTopBar, PhotoUploadField, useSyncGuard, BankSelect, FieldError,
} from "../merchant-shared";
import {
  isValidIndonesianMobile, isValidShopPhone, isValidAccountNumber,
  isValidBankName, accountHolderMatchesKtp, accountDigits,
} from "../../lib/tinulung-merchant-ui-logic";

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
// Bug sisa C (12 Des 2026): validasi klien selaras server per field
// (aria-invalid + pesan di fieldnya, label htmlFor/id) — HP 08 total
// 10-15 digit, rekening digit saja 8-20, bank daftar pilihan +
// Lainnya tervalidasi, dan nama rekening vs KTP dicek SEBELUM OTP
// diminta (normalisasi sama persis server) supaya kode OTP tidak
// terbuang untuk pendaftaran yang pasti ditolak.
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
    nama: "", alamat: "", telepon: "", latitude: "", longitude: "",
    bank_name: "", account_number: "", account_holder: "",
  });
  const [foto, setFoto] = useState(null);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  // Verifikasi OTP pendaftaran — sama seperti driver: server menolak
  // pendaftaran bila tidak ada kode REGISTRATION terverifikasi.
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpMsg, setOtpMsg] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  // Titik lokasi warung (Jalur A #2): opsional saat daftar, tapi
  // wajib di checklist aktivasi — tanpa koordinat warung tidak
  // tampil/tidak bisa dipesan. Diisi lewat GPS perangkat atau
  // manual; server menyimpan bila diberikan (register route
  // sudah menerima latitude/longitude tervalidasi).
  const [locating, setLocating] = useState(false);
  const [locationMsg, setLocationMsg] = useState("");
  const guard = useSyncGuard();
  const otpGuard = useSyncGuard();

  function normalizePhoneInput(p) {
    const digits = String(p || "").replace(/[^0-9]/g, "");
    if (digits.startsWith("62")) return `+${digits}`;
    if (digits.startsWith("08")) return `+62${digits.slice(1)}`;
    return `+${digits}`;
  }

  // Error per field; keys = nama field form. forOtp=true hanya
  // memeriksa yang menentukan OTP tidak terbuang: HP wajar + nama
  // pemilik/rekening lengkap dan sama (aturan KTP server).
  function validate(f, { forOtp = false } = {}) {
    const errs = {};
    const req = (k) => { if (!String(f[k] || "").trim()) errs[k] = tm("mrc.bugC.required"); };
    const max = (k, n) => {
      if (!errs[k] && String(f[k] || "").trim().length > n) {
        errs[k] = tm("mrc.bugC.tooLong", { max: n });
      }
    };
    req("owner_name"); max("owner_name", 100);
    req("phone");
    if (!errs.phone && !isValidIndonesianMobile(f.phone)) {
      errs.phone = tm("mrc.bugC.phoneInvalid");
    }
    req("bank_name");
    if (!errs.bank_name && !isValidBankName(f.bank_name)) {
      errs.bank_name = tm("mrc.bugC.bankInvalid");
    }
    req("account_number");
    if (!errs.account_number && !isValidAccountNumber(f.account_number)) {
      errs.account_number = tm("mrc.bugC.accountInvalid");
    }
    req("account_holder"); max("account_holder", 100);
    if (
      !errs.owner_name && !errs.account_holder &&
      !accountHolderMatchesKtp(f.owner_name, f.account_holder)
    ) {
      errs.account_holder = tm("mrc.bugC.ktpMismatch");
    }
    if (forOtp) return errs;

    req("email"); max("email", 254);
    if (!errs.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) {
      errs.email = tm("mrc.register.errEmail");
    }
    if (!f.password) errs.password = tm("mrc.bugC.required");
    else if (f.password.length < 8) errs.password = tm("mrc.register.errPassword");
    else if (f.password.length > 128) errs.password = tm("mrc.bugC.passwordTooLong");
    if (!f.passwordConfirm) errs.passwordConfirm = tm("mrc.bugC.required");
    else if (f.password !== f.passwordConfirm) {
      errs.passwordConfirm = tm("mrc.bugC.passwordMismatch");
    }
    req("nama"); max("nama", 120);
    req("alamat"); max("alamat", 500);
    if (f.telepon.trim() && !isValidShopPhone(f.telepon)) {
      errs.telepon = tm("mrc.bugC.shopPhoneInvalid");
    }
    // Koordinat: kosong keduanya boleh (dilengkapi di Profil,
    // checklist menegakkan); terisi harus berpasangan + valid.
    const latEmpty = !String(f.latitude || "").trim();
    const lngEmpty = !String(f.longitude || "").trim();
    const lat = Number(f.latitude);
    const lng = Number(f.longitude);
    if (
      latEmpty !== lngEmpty ||
      (!latEmpty &&
        (!Number.isFinite(lat) || !Number.isFinite(lng) ||
          lat < -90 || lat > 90 || lng < -180 || lng > 180))
    ) {
      errs.latitude = tm("mrc.profile.errCoords");
      errs.longitude = tm("mrc.profile.errCoords");
    }
    return errs;
  }

  // Tampilkan error field + fokus field pertama yang salah.
  function showErrors(errs) {
    setFieldErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) {
      const el = document.getElementById(`mrc-daftar-${first}`) ||
        document.getElementById(`mrc-daftar-${first}-other`);
      if (el) { el.focus(); el.scrollIntoView({ block: "center", behavior: "smooth" }); }
    }
    return Object.keys(errs).length > 0;
  }

  async function requestRegOtp() {
    if (otpBusy || !otpGuard.tryLock()) return;
    // Cek KTP + rekening + HP SEBELUM OTP: pendaftaran dengan nama
    // rekening beda KTP pasti ditolak server, jangan buang OTP.
    const errs = validate(form, { forOtp: true });
    if (Object.keys(errs).length > 0) {
      showErrors(errs);
      setOtpMsg(Object.values(errs)[0]);
      otpGuard.unlock();
      return;
    }
    setFieldErrors((e) => {
      const next = { ...e };
      for (const k of ["owner_name", "phone", "bank_name", "account_number", "account_holder"]) delete next[k];
      return next;
    });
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

  function useMyLocation() {
    if (locating) return;
    if (!navigator.geolocation) {
      setLocationMsg(tm("mrc.register.locationFailed"));
      return;
    }
    setLocating(true);
    setLocationMsg("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setForm((f) => ({
          ...f,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        setFieldErrors((e) => ({ ...e, latitude: undefined, longitude: undefined }));
        setLocationMsg(tm("mrc.register.locationDone"));
      },
      () => {
        setLocating(false);
        setLocationMsg(tm("mrc.register.locationFailed"));
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  function set(k, v) {
    setForm((f) => ({ ...f, [k]: v }));
    setFieldErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  }

  async function submit(e) {
    e.preventDefault();
    if (!guard.tryLock()) return;
    try {
    setError("");
    setMsg("");
    const errs = validate(form);
    if (Object.keys(errs).length > 0) {
      showErrors(errs);
      setError(Object.values(errs)[0]);
      guard.unlock(); return;
    }
    setFieldErrors({});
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
    if (form.latitude.trim() && form.longitude.trim()) {
      body.append("latitude", form.latitude.trim());
      body.append("longitude", form.longitude.trim());
    }
    body.append("bank_name", form.bank_name.trim());
    body.append("account_number", accountDigits(form.account_number) || form.account_number.trim());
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
  const fe = (k) => fieldErrors[k] || undefined;
  const describedBy = (k) => (fe(k) ? `mrc-daftar-${k}-error` : undefined);

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.register.title")} backHref="/merchant" />
      <p className="lead">{tm("mrc.register.lead")}</p>
      <form onSubmit={submit} className="card" style={{ maxWidth: 560 }} noValidate>
        <h2 style={{ ...sectionTitle, marginTop: 0 }}>{tm("mrc.register.ownerTitle")}</h2>
        <div className="field"><label htmlFor="mrc-daftar-owner_name">{tm("mrc.register.ownerName")}</label><input id="mrc-daftar-owner_name" value={form.owner_name} aria-invalid={fe("owner_name") ? true : undefined} aria-describedby={describedBy("owner_name")} onChange={(e) => set("owner_name", e.target.value)} placeholder={tm("mrc.register.ownerNamePh")} autoComplete="name" /><FieldError id="mrc-daftar-owner_name-error" error={fe("owner_name")} /></div>
        <div className="field"><label htmlFor="mrc-daftar-phone">{tm("mrc.register.phone")}</label><input id="mrc-daftar-phone" value={form.phone} aria-invalid={fe("phone") ? true : undefined} aria-describedby={describedBy("phone")} onChange={(e) => { set("phone", e.target.value); if (otpVerified) { setOtpVerified(false); setOtpSent(false); setOtpCode(""); setOtpMsg(""); } }} placeholder="+62…" inputMode="tel" autoComplete="tel" /><small style={{ color: "#5b6b8c" }}>{tm("mrc.register.phoneHint")}</small><FieldError id="mrc-daftar-phone-error" error={fe("phone")} /></div>
        <div className="field" style={{ background: "#F0F6FF", border: "1px solid #DCEBFF", borderRadius: 14, padding: "0.85rem" }}>
          <label htmlFor="mrc-daftar-otp">{tm("mrc.register.phoneVerify")}</label>
          {otpVerified ? (
            <p style={{ margin: "0.25rem 0 0" }}>✓ {tm("mrc.register.phoneVerified")}</p>
          ) : (
            <>
              <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", margin: "0.25rem 0 0" }}>
                <button type="button" className="btn btn-ghost" onClick={requestRegOtp} disabled={otpBusy}>{otpBusy ? tm("mrc.register.sending") : tm("mrc.register.sendOtp")}</button>
              </p>
              {otpSent && (
                <div style={{ marginTop: "0.5rem" }}>
                  <input id="mrc-daftar-otp" value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" autoComplete="one-time-code" />
                  <p style={{ display: "flex", gap: "0.5rem", margin: "0.5rem 0 0" }}>
                    <button type="button" className="btn" onClick={verifyRegOtp} disabled={otpBusy}>{otpBusy ? tm("mrc.register.sending") : tm("mrc.register.verifyOtp")}</button>
                  </p>
                </div>
              )}
              {otpMsg && <p style={{ margin: "0.5rem 0 0" }} role="alert">{otpMsg}</p>}
            </>
          )}
        </div>
        <div className="field"><label htmlFor="mrc-daftar-email">{tm("mrc.register.email")}</label><input id="mrc-daftar-email" type="email" value={form.email} aria-invalid={fe("email") ? true : undefined} aria-describedby={describedBy("email")} onChange={(e) => set("email", e.target.value)} placeholder="nama@email.com" autoComplete="email" /><FieldError id="mrc-daftar-email-error" error={fe("email")} /></div>
        <div className="field"><label htmlFor="mrc-daftar-password">{tm("mrc.register.password")}</label><input id="mrc-daftar-password" type="password" value={form.password} aria-invalid={fe("password") ? true : undefined} aria-describedby={describedBy("password")} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" /><small style={{ color: "#5b6b8c" }}>{tm("mrc.register.passwordHint")}</small><FieldError id="mrc-daftar-password-error" error={fe("password")} /></div>
        <div className="field"><label htmlFor="mrc-daftar-passwordConfirm">{tm("mrc.register.passwordConfirm")}</label><input id="mrc-daftar-passwordConfirm" type="password" value={form.passwordConfirm} aria-invalid={fe("passwordConfirm") ? true : undefined} aria-describedby={describedBy("passwordConfirm")} onChange={(e) => set("passwordConfirm", e.target.value)} autoComplete="new-password" /><FieldError id="mrc-daftar-passwordConfirm-error" error={fe("passwordConfirm")} /></div>

        <h2 style={sectionTitle}>{tm("mrc.register.shopTitle")}</h2>
        <div className="field"><label htmlFor="mrc-daftar-nama">{tm("mrc.register.shopName")}</label><input id="mrc-daftar-nama" value={form.nama} aria-invalid={fe("nama") ? true : undefined} aria-describedby={describedBy("nama")} onChange={(e) => set("nama", e.target.value)} placeholder={tm("mrc.register.shopNamePh")} /><FieldError id="mrc-daftar-nama-error" error={fe("nama")} /></div>
        <div className="field"><label htmlFor="mrc-daftar-alamat">{tm("mrc.register.shopAddress")}</label><textarea id="mrc-daftar-alamat" value={form.alamat} aria-invalid={fe("alamat") ? true : undefined} aria-describedby={describedBy("alamat")} onChange={(e) => set("alamat", e.target.value)} placeholder={tm("mrc.register.shopAddressPh")} rows={3} /><FieldError id="mrc-daftar-alamat-error" error={fe("alamat")} /></div>
        <div className="field"><label htmlFor="mrc-daftar-telepon">{tm("mrc.register.shopPhone")}</label><input id="mrc-daftar-telepon" value={form.telepon} aria-invalid={fe("telepon") ? true : undefined} aria-describedby={describedBy("telepon")} onChange={(e) => set("telepon", e.target.value)} placeholder={tm("mrc.register.shopPhonePh")} inputMode="tel" /><FieldError id="mrc-daftar-telepon-error" error={fe("telepon")} /></div>
        <PhotoUploadField
          tm={tm} id="mrc-daftar-foto" label={tm("mrc.register.shopPhoto")}
          hint={tm("mrc.register.shopPhotoHint")} file={foto} onPick={setFoto}
        />

        <h2 style={sectionTitle}>{tm("mrc.register.locationTitle")}</h2>
        <p className="mrc-register-location-text">{tm("mrc.register.locationText")}</p>
        <p style={{ margin: "0 0 0.75rem" }}>
          <button type="button" className="btn btn-ghost" onClick={useMyLocation} disabled={locating}>
            {locating ? tm("mrc.register.locating") : tm("mrc.register.useMyLocation")}
          </button>
        </p>
        {locationMsg && <p className="mrc-register-location-msg" role="status">{locationMsg}</p>}
        <div className="mrc-register-coords">
          <div className="field"><label htmlFor="mrc-daftar-latitude">{tm("mrc.profile.latitude")}</label><input id="mrc-daftar-latitude" value={form.latitude} aria-invalid={fe("latitude") ? true : undefined} aria-describedby={describedBy("latitude")} onChange={(e) => set("latitude", e.target.value)} placeholder="-7.6298" inputMode="decimal" /><FieldError id="mrc-daftar-latitude-error" error={fe("latitude")} /></div>
          <div className="field"><label htmlFor="mrc-daftar-longitude">{tm("mrc.profile.longitude")}</label><input id="mrc-daftar-longitude" value={form.longitude} aria-invalid={fe("longitude") ? true : undefined} aria-describedby={describedBy("longitude")} onChange={(e) => set("longitude", e.target.value)} placeholder="111.5239" inputMode="decimal" /><FieldError id="mrc-daftar-longitude-error" error={fe("longitude")} /></div>
        </div>

        <h2 style={sectionTitle}>{tm("mrc.register.bankTitle")}</h2>
        <div className="mrc-warnbox"><b>{tm("mrc.register.accountHolder")}</b> — {tm("mrc.register.ktpWarn")}</div>
        <div className="field"><label htmlFor="mrc-daftar-bank_name">{tm("mrc.register.bankName")}</label><BankSelect tm={tm} id="mrc-daftar-bank_name" value={form.bank_name} error={fe("bank_name")} onChange={(v) => set("bank_name", v)} /></div>
        <div className="field"><label htmlFor="mrc-daftar-account_number">{tm("mrc.register.accountNumber")}</label><input id="mrc-daftar-account_number" value={form.account_number} aria-invalid={fe("account_number") ? true : undefined} aria-describedby={describedBy("account_number")} onChange={(e) => set("account_number", e.target.value.replace(/[^\d\s-]/g, ""))} placeholder={tm("mrc.register.accountNumberPh")} inputMode="numeric" autoComplete="off" /><FieldError id="mrc-daftar-account_number-error" error={fe("account_number")} /></div>
        <div className="field"><label htmlFor="mrc-daftar-account_holder">{tm("mrc.register.accountHolder")}</label><input id="mrc-daftar-account_holder" value={form.account_holder} aria-invalid={fe("account_holder") ? true : undefined} aria-describedby={describedBy("account_holder")} onChange={(e) => set("account_holder", e.target.value)} placeholder={tm("mrc.register.accountHolderPh")} /><small style={{ color: "#5b6b8c" }}>{tm("mrc.register.bankHint")}</small><FieldError id="mrc-daftar-account_holder-error" error={fe("account_holder")} /></div>

        <button className="btn" type="submit" disabled={sending} style={{ width: "100%" }}>{sending ? tm("mrc.register.sending") : tm("mrc.register.submit")}</button>
        {msg && <p>{msg}</p>}
        {error && <p role="alert">{error}</p>}
      </form>
      <p>{tm("mrc.register.alreadyRegistered")} <Link href="/merchant/masuk">{tm("mrc.register.loginHere")}</Link></p>
    </>
  );
}
