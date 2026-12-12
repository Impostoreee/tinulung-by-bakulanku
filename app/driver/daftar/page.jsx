"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, setDriverSession } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import DriverPromoBanner from "../DriverPromoBanner";

// Formulir pendaftaran driver. POST /api/tinulung/drivers.
// Sukses → server langsung membuat sesi DRIVER (cookie httpOnly,
// OTP pendaftaran sudah membuktikan nomor) + cache id di
// localStorage, lanjut ke /dokumen tanpa masuk ulang. Bila server
// gagal membuat sesi (session_created false), arahkan ke /masuk
// untuk masuk dengan OTP — jangan ke /dokumen yang terkunci.
// Dua bahasa (10 Des 2026, i18n batch kedua): kamus drv.* di
// app/lib/i18n/driver.js, dipakai lewat helper td() di bawah.
export default function DriverDaftar() {
  const router = useRouter();
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [form, setForm] = useState({
    name: "", phone: "", email: "",
    vehicle_type: "MOTOR", vehicle_category: "standard",
    vehicle_brand: "", plate: "",
    password: "", passwordConfirm: "",
  });
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  // Verifikasi OTP pendaftaran (11 Des 2026, Andrea): nomor HP HARUS
  // terbukti milik pendaftar sebelum akun + kata sandi dibuat — tutup
  // celah daftar pakai nomor HP orang lain. Server (POST /drivers)
  // menolak bila tidak ada kode REGISTRATION terverifikasi.
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpMsg, setOtpMsg] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);

  function normalizePhoneInput(p) {
    const digits = String(p || "").replace(/[^0-9]/g, "");
    if (digits.startsWith("62")) return `+${digits}`;
    if (digits.startsWith("08")) return `+62${digits.slice(1)}`;
    return `+${digits}`;
  }

  async function requestRegOtp() {
    if (otpBusy) return;
    if (!validPhone(form.phone)) {
      setOtpMsg(td("drv.register.errPhone"));
      return;
    }
    setOtpBusy(true);
    setOtpMsg("");
    const r = await apiFetch("/auth/otp/registration/request", {
      method: "POST",
      body: { phone: normalizePhoneInput(form.phone) },
    });
    setOtpBusy(false);
    if (r.ok) {
      setOtpSent(true);
      setOtpMsg(td("drv.register.otpSent"));
    } else {
      setOtpMsg(r.error === "unavailable" ? td("drv.register.errUnavailable") : td("drv.register.errFailed", { error: r.error }));
    }
  }

  async function verifyRegOtp() {
    if (otpBusy) return;
    if (otpCode.replace(/\D/g, "").length !== 6) {
      setOtpMsg(td("drv.register.errOtpCode"));
      return;
    }
    setOtpBusy(true);
    setOtpMsg("");
    const r = await apiFetch("/auth/otp/registration/verify", {
      method: "POST",
      body: { phone: normalizePhoneInput(form.phone), code: otpCode.replace(/\D/g, "") },
    });
    setOtpBusy(false);
    if (r.ok) {
      setOtpVerified(true);
      setOtpMsg(td("drv.register.phoneVerified"));
    } else {
      setOtpMsg(r.error === "unavailable" ? td("drv.register.errUnavailable") : td("drv.register.errFailed", { error: r.error }));
    }
  }

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  // Ganti jenis kendaraan: reset kategori ke 'standard' supaya nilai
  // lama (mis. 'comfort' dari MOTOR) tidak terbawa ke MOBIL, atau
  // sebaliknya — server menolak kategori yang tidak cocok (400).
  function setVehicleType(t) {
    setForm((f) => ({ ...f, vehicle_type: t, vehicle_category: "standard" }));
  }

  function validPhone(p) {
    // +62 / 62 / 08… → normalisasi ke +62…
    const d = p.replace(/[^0-9]/g, "");
    return d.startsWith("62") || d.startsWith("08");
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (!form.name.trim() || !form.phone.trim() || !form.vehicle_brand.trim() || !form.plate.trim()) {
      setError(td("drv.register.errRequired"));
      return;
    }
    if (!validPhone(form.phone)) {
      setError(td("drv.register.errPhone"));
      return;
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setError(td("drv.register.errEmail"));
      return;
    }
    if (form.password.length < 8 || form.password !== form.passwordConfirm) {
      setError(td("drv.register.errPassword"));
      return;
    }
    if (!otpVerified) {
      setError(td("drv.register.errPhoneNotVerified"));
      return;
    }
    setSending(true);
    const digits = form.phone.replace(/[^0-9]/g, "");
    const phone = digits.startsWith("62") ? `+${digits}` : digits.startsWith("08") ? `+62${digits.slice(1)}` : `+${digits}`;
    const r = await apiFetch("/drivers", {
      method: "POST",
      body: {
        name: form.name.trim(),
        phone,
        email: form.email.trim() || null,
        vehicle_type: form.vehicle_type,
        // Kategori dipakai ulang per jenis: MOTOR → standard/comfort,
        // MOBIL → standard (Biasa)/xl (XL); lainnya selalu standard.
        vehicle_category: form.vehicle_type === "MOTOR" || form.vehicle_type === "MOBIL" ? form.vehicle_category : "standard",
        vehicle_brand: form.vehicle_brand.trim(),
        vehicle_plate: form.plate.trim().toUpperCase(),
        password: form.password,
        password_confirm: form.passwordConfirm,
      },
    });
    setSending(false);
    if (r.ok) {
      const d = r.data?.driver || r.data || {};
      const note = r.data?.password_note;
      // Sesi cookie dibuat server saat daftar; hanya lanjut ke
      // /dokumen bila sesi benar-benar ada, selain itu ke /masuk.
      const next = r.data?.session_created === false ? "/masuk" : "/dokumen";
      if (d.id) {
        setDriverSession({ id: d.id, name: d.name || form.name.trim(), phone: d.phone || phone });
        setMsg(td("drv.register.okWithId") + (note ? ` ${note}` : ""));
        setTimeout(() => router.push(next), note ? 3000 : 800);
      } else {
        setMsg(td("drv.register.okNoId") + (note ? ` ${note}` : ""));
        setTimeout(() => router.push(next), note ? 3000 : 800);
      }
    } else if (r.error === "unavailable") {
      setError(td("drv.register.errUnavailable"));
    } else {
      setError(td("drv.register.errFailed", { error: r.error }));
    }
  }

  return (
    <div className="drv2-page">
      <h1>{td("drv.register.title")}</h1>
      <p className="lead">{td("drv.register.lead")}</p>
      <DriverPromoBanner style={{ maxWidth: 560, margin: "0 0 1rem" }} />
      <form onSubmit={submit} className="card" style={{ maxWidth: 560 }}>
        <div className="field"><label>{td("drv.register.name")}</label><input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder={td("drv.register.namePh")} /></div>
        <div className="field"><label>{td("drv.register.phone")}</label><input value={form.phone} onChange={(e) => { set("phone", e.target.value); if (otpVerified) { setOtpVerified(false); setOtpSent(false); setOtpCode(""); setOtpMsg(""); } }} placeholder="+62…" inputMode="tel" /><small style={{ color: "#5b6b8c" }}>{td("drv.register.phoneHint")}</small></div>
        <div className="field" style={{ background: "#f2f6fd", border: "1px solid #dbe6f7", borderRadius: 12, padding: "0.75rem" }}>
          <label>{td("drv.register.phoneVerify")}</label>
          {otpVerified ? (
            <p style={{ margin: "0.25rem 0 0" }}>✓ {td("drv.register.phoneVerified")}</p>
          ) : (
            <>
              <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", margin: "0.25rem 0 0" }}>
                <button type="button" className="btn btn-ghost" onClick={requestRegOtp} disabled={otpBusy}>{otpBusy ? td("drv.register.sending") : td("drv.register.sendOtp")}</button>
              </p>
              {otpSent && (
                <div style={{ marginTop: "0.5rem" }}>
                  <input value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" />
                  <p style={{ display: "flex", gap: "0.5rem", margin: "0.5rem 0 0" }}>
                    <button type="button" className="btn" onClick={verifyRegOtp} disabled={otpBusy}>{otpBusy ? td("drv.register.sending") : td("drv.register.verifyOtp")}</button>
                  </p>
                </div>
              )}
              {otpMsg && <p style={{ margin: "0.5rem 0 0" }}>{otpMsg}</p>}
            </>
          )}
        </div>
        <div className="field"><label>{td("drv.register.email")}</label><input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="nama@email.com" /></div>
        <div className="field"><label>{td("drv.register.password")}</label><input type="password" value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" /><small style={{ color: "#5b6b8c" }}>{td("drv.register.passwordHint")}</small></div>
        <div className="field"><label>{td("drv.register.passwordConfirm")}</label><input type="password" value={form.passwordConfirm} onChange={(e) => set("passwordConfirm", e.target.value)} autoComplete="new-password" /></div>
        {/* Jenis kendaraan — dropdown (11 Des 2026, Andrea: "biar rapi"),
            menggantikan chip-chip Motor/Mobil/Pickup/Van/Box/Engkel/CDD/Fuso. */}
        <div className="field">
          <label>{td("drv.register.vehicleType")}</label>
          <select value={form.vehicle_type} onChange={(e) => setVehicleType(e.target.value)}>
            {["MOTOR", "MOBIL", "PICKUP", "VAN", "BOX", "ENGKEL", "CDD", "FUSO"].map((t) => (
              <option key={t} value={t}>
                {td(`drv.register.${{ MOTOR: "motor", MOBIL: "car", PICKUP: "pickup", VAN: "van", BOX: "box", ENGKEL: "engkel", CDD: "cdd", FUSO: "fuso" }[t]}`)}
              </option>
            ))}
          </select>
        </div>
        {/* Kelas mobil Biasa/XL — hanya bila kendaraan Mobil (11 Des 2026,
            Andrea). Mobil XL (maks. 6 penumpang) bisa mengambil order
            Mobil Hemat DAN Mobil XL; Mobil Biasa hanya Mobil Hemat.
            Dispatch menyaring otomatis (tinulung-dispatch.js). */}
        {form.vehicle_type === "MOBIL" && (
          <div className="field">
            <label>{td("drv.register.carClass")}</label>
            <select value={form.vehicle_category} onChange={(e) => set("vehicle_category", e.target.value)}>
              <option value="standard">{td("drv.register.carStandard")}</option>
              <option value="xl">{td("drv.register.carXl")}</option>
            </select>
            <small style={{ color: "#5b6b8c" }}>{td("drv.register.carClassHint")}</small>
          </div>
        )}
        {/* Kategori motor — dropdown (11 Des 2026, Andrea: "buat kategori
            motor juga jadi dropdown"), menggantikan chip Motor standar /
            Motor besar (Comfort). Hanya untuk MOTOR. Driver Comfort bisa
            mengambil order T-Bike Comfort (tarif 1,05x). */}
        {form.vehicle_type === "MOTOR" && (
          <div className="field">
            <label>{td("drv.register.motorCategory")}</label>
            <select value={form.vehicle_category} onChange={(e) => set("vehicle_category", e.target.value)}>
              <option value="standard">{td("drv.register.standard")}</option>
              <option value="comfort">{td("drv.register.comfort")}</option>
            </select>
            <small style={{ color: "#5b6b8c" }}>{td("drv.register.comfortHint")}</small>
          </div>
        )}
        <div className="field"><label>{td("drv.register.brand")}</label><input value={form.vehicle_brand} onChange={(e) => set("vehicle_brand", e.target.value)} placeholder={td("drv.register.brandPh")} /></div>
        <div className="field"><label>{td("drv.register.plate")}</label><input value={form.plate} onChange={(e) => set("plate", e.target.value.toUpperCase())} placeholder={td("drv.register.platePh")} /></div>
        <button className="btn" type="submit" disabled={sending} style={{ width: "100%" }}>{sending ? td("drv.register.sending") : td("drv.register.submit")}</button>
        {msg && <p>{msg}</p>}
        {error && <p>{error}</p>}
      </form>
      <p><Link href="/">{td("drv.register.back")}</Link></p>
    </div>
  );
}
