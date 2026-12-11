"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, setDriverSession } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";

// Formulir pendaftaran driver. POST /api/tinulung/drivers.
// Sukses → simpan sesi driver (id) di localStorage, lanjut ke /dokumen.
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

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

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
        vehicle_category: form.vehicle_type === "MOTOR" ? form.vehicle_category : "standard",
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
      if (d.id) {
        setDriverSession({ id: d.id, name: form.name.trim(), phone });
        setMsg(td("drv.register.okWithId") + (note ? ` ${note}` : ""));
        setTimeout(() => router.push("/dokumen"), note ? 3000 : 800);
      } else {
        setMsg(td("drv.register.okNoId") + (note ? ` ${note}` : ""));
        setTimeout(() => router.push("/dokumen"), note ? 3000 : 800);
      }
    } else if (r.error === "unavailable") {
      setError(td("drv.register.errUnavailable"));
    } else {
      setError(td("drv.register.errFailed", { error: r.error }));
    }
  }

  return (
    <>
      <h1>{td("drv.register.title")}</h1>
      <p className="lead">{td("drv.register.lead")}</p>
      <form onSubmit={submit} className="card" style={{ maxWidth: 560 }}>
        <div className="field"><label>{td("drv.register.name")}</label><input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder={td("drv.register.namePh")} /></div>
        <div className="field"><label>{td("drv.register.phone")}</label><input value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+62…" inputMode="tel" /><small style={{ color: "#5b6b8c" }}>{td("drv.register.phoneHint")}</small></div>
        <div className="field"><label>{td("drv.register.email")}</label><input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="nama@email.com" /></div>
        <div className="field"><label>{td("drv.register.password")}</label><input type="password" value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" /><small style={{ color: "#5b6b8c" }}>{td("drv.register.passwordHint")}</small></div>
        <div className="field"><label>{td("drv.register.passwordConfirm")}</label><input type="password" value={form.passwordConfirm} onChange={(e) => set("passwordConfirm", e.target.value)} autoComplete="new-password" /></div>
        <div className="field">
          <label>{td("drv.register.vehicleType")}</label>
          <div className="chips">
            {["MOTOR", "MOBIL", "PICKUP", "VAN", "BOX", "ENGKEL", "CDD", "FUSO"].map((t) => (
              <button key={t} type="button" className={"chip" + (form.vehicle_type === t ? " active" : "")} onClick={() => set("vehicle_type", t)}>
                {td(`drv.register.${{ MOTOR: "motor", MOBIL: "car", PICKUP: "pickup", VAN: "van", BOX: "box", ENGKEL: "engkel", CDD: "cdd", FUSO: "fuso" }[t]}`)}
              </button>
            ))}
          </div>
        </div>
        {/* Kategori motor besar (Comfort): hanya untuk MOTOR. Driver
            Comfort bisa mengambil order T-Bike Comfort (tarif 1,05x). */}
        {form.vehicle_type === "MOTOR" && (
          <div className="field">
            <label>{td("drv.register.motorCategory")}</label>
            <div className="chips">
              <button type="button" className={"chip" + (form.vehicle_category === "standard" ? " active" : "")} onClick={() => set("vehicle_category", "standard")}>
                {td("drv.register.standard")}
              </button>
              <button type="button" className={"chip" + (form.vehicle_category === "comfort" ? " active" : "")} onClick={() => set("vehicle_category", "comfort")}>
                {td("drv.register.comfort")}
              </button>
            </div>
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
    </>
  );
}
