"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, setDriverSession } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import { DRIVER_REGISTRATION_VEHICLE_TYPES } from "../../lib/tinulung-driver-registration";
import DriverPromoBanner from "../DriverPromoBanner";

// Hint kategori kendaraan: blok penuh yang membungkus rapi di layar
// sempit (1 Jan 2027: keterangan Comfort terlihat terpotong).
const VEHICLE_HINT_STYLE = {
  display: "block",
  color: "#5b6b8c",
  lineHeight: 1.5,
  marginTop: "0.35rem",
  overflowWrap: "break-word",
  whiteSpace: "normal",
};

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
  // menolak tanpa token bukti sekali pakai dari verifikasi ini
  // (audit 2) — bukti nomor saja tidak lagi cukup.
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  // Token bukti pendaftaran sekali pakai (audit 2): diterbitkan server
  // saat OTP terverifikasi, terikat nomor ini, wajib dikirim bersama
  // formulir daftar dan dikonsumsi atomik saat driver dibuat. Hanya
  // di memori halaman — tidak disimpan ke localStorage.
  const [registrationToken, setRegistrationToken] = useState("");
  // Bukti verifikasi server hanya berlaku 10 menit
  // (OTP_VERIFIED_WINDOW_MINUTES): tampilkan hitung mundurnya dan
  // kedaluwarsakan tampilan sendiri — sebelumnya driver mengisi
  // form lama lalu submit ditolak tanpa jalan keluar yang jelas
  // (audit 12 Des 2026).
  const [otpVerifiedUntil, setOtpVerifiedUntil] = useState(0);
  const [otpMsg, setOtpMsg] = useState("");
  // Busy dipisah per tombol (inspeksi 12 Des 2026): tombol kirim dan
  // tombol verifikasi tidak lagi sama-sama berlabel "Mengirim…".
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const otpBusy = otpSending || otpVerifying;
  // Konfirmasi tujuan + hitung mundur (inspeksi 12 Des 2026). Respons
  // sukses POST /auth/otp/registration/request berisi phone tersamar
  // server (maskPhone) + expires_in (300 dtk); cooldown kirim ulang
  // TIDAK ada di respons sukses — aturannya di server
  // OTP_RESEND_COOLDOWN_SECONDS = 60 (app/lib/tinulung-otp.js), jadi
  // hitung mundur klien mulai dari 60. Bila server menolak cooldown
  // (429), sisa tunggu dibaca dari pesan server ("Tunggu X detik…").
  const [otpSentTo, setOtpSentTo] = useState("");
  const [otpCooldownUntil, setOtpCooldownUntil] = useState(0);
  const [otpExpiresAt, setOtpExpiresAt] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Transisi sesudah pendaftaran sukses: keadaan "memindahkan" yang
  // terlihat + tombol lanjut manual, bukan jeda diam (inspeksi
  // 12 Des 2026).
  const [redirectingTo, setRedirectingTo] = useState("");

  const cooldownLeft = Math.max(0, Math.ceil((otpCooldownUntil - nowMs) / 1000));
  const expiryLeft = Math.max(0, Math.ceil((otpExpiresAt - nowMs) / 1000));
  const otpExpired = otpSent && !otpVerified && otpExpiresAt > 0 && expiryLeft <= 0;

  const verifiedLeft = Math.max(0, Math.ceil((otpVerifiedUntil - nowMs) / 1000));
  // Detak 500 ms hanya selama ada hitung mundur yang berjalan.
  useEffect(() => {
    if (otpCooldownUntil <= Date.now() && otpExpiresAt <= Date.now() && otpVerifiedUntil <= Date.now()) return;
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(t);
  }, [otpCooldownUntil, otpExpiresAt, otpVerifiedUntil]);
  // Verifikasi lewat 10 menit: batalkan keadaan terverifikasi dengan
  // pesan jujur; nomor tetap terisi, tinggal minta kode baru.
  useEffect(() => {
    if (otpVerified && otpVerifiedUntil > 0 && verifiedLeft <= 0) {
      setOtpVerified(false);
      setRegistrationToken("");
      setOtpVerifiedUntil(0);
      setOtpSent(false);
      setOtpCode("");
      setOtpMsg(td("drv.register.verifiedExpired"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otpVerified, otpVerifiedUntil, verifiedLeft]);

  function maskPhoneLocal(p) {
    // Format sama dengan maskPhone server: +62xxx****1234.
    const digits = normalizePhoneInput(p).replace(/\D/g, "");
    if (digits.length < 8) return "****";
    return `+${digits.slice(0, 5)}****${digits.slice(-4)}`;
  }

  function formatCountdown(totalSeconds) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  // Batalkan seluruh keadaan OTP (ganti nomor sesudah terverifikasi
  // maupun mengubah nomor sesudah kode terkirim): verifikasi lama
  // tidak berlaku untuk nomor baru, wajib OTP ulang.
  function resetOtp() {
    setOtpVerified(false);
    setRegistrationToken("");
    setOtpVerifiedUntil(0);
    setOtpSent(false);
    setOtpCode("");
    setOtpMsg("");
    setOtpSentTo("");
    setOtpCooldownUntil(0);
    setOtpExpiresAt(0);
  }

  function normalizePhoneInput(p) {
    const digits = String(p || "").replace(/[^0-9]/g, "");
    if (digits.startsWith("62")) return `+${digits}`;
    if (digits.startsWith("08")) return `+62${digits.slice(1)}`;
    return `+${digits}`;
  }

  async function requestRegOtp() {
    if (otpBusy || cooldownLeft > 0) return;
    if (!validPhone(form.phone)) {
      setOtpMsg(td("drv.register.errPhone"));
      return;
    }
    setOtpSending(true);
    setOtpMsg("");
    const r = await apiFetch("/auth/otp/registration/request", {
      method: "POST",
      body: { phone: normalizePhoneInput(form.phone) },
    });
    setOtpSending(false);
    if (r.ok) {
      const now = Date.now();
      setNowMs(now);
      setOtpSent(true);
      setOtpCode("");
      // Nomor tujuan tersamar dari server; cadangan masker lokal
      // dengan format yang sama bila field tidak ada.
      setOtpSentTo(r.data?.phone || maskPhoneLocal(form.phone));
      // Masa berlaku dari expires_in server (300 dtk); cooldown 60
      // dtk sesuai OTP_RESEND_COOLDOWN_SECONDS di server.
      const expiresIn = Number(r.data?.expires_in) > 0 ? Number(r.data.expires_in) : 300;
      setOtpExpiresAt(now + expiresIn * 1000);
      setOtpCooldownUntil(now + 60 * 1000);
      setOtpMsg("");
    } else {
      // Cooldown server (429): kunci tombol selama sisa tunggu yang
      // disebut pesan server, supaya hitung mundur klien jujur.
      if (r.status === 429) {
        const m = /(\d+)\s*(detik|second)/i.exec(String(r.error || ""));
        const wait = m ? Math.min(60, Math.max(1, Number(m[1]))) : 60;
        const now = Date.now();
        setNowMs(now);
        setOtpCooldownUntil(now + wait * 1000);
      }
      setOtpMsg(r.error === "unavailable" ? td("drv.register.errUnavailable") : td("drv.register.errFailed", { error: r.error }));
    }
  }

  async function verifyRegOtp() {
    if (otpBusy || otpExpired) return;
    if (otpCode.replace(/\D/g, "").length !== 6) {
      setOtpMsg(td("drv.register.errOtpCode"));
      return;
    }
    setOtpVerifying(true);
    setOtpMsg("");
    const r = await apiFetch("/auth/otp/registration/verify", {
      method: "POST",
      body: { phone: normalizePhoneInput(form.phone), code: otpCode.replace(/\D/g, "") },
    });
    setOtpVerifying(false);
    if (r.ok && r.data?.registration_token) {
      setOtpVerified(true);
      setRegistrationToken(String(r.data.registration_token));
      setNowMs(Date.now());
      const expiresIn = Number(r.data?.expires_in) > 0 ? Number(r.data.expires_in) : 600;
      setOtpVerifiedUntil(Date.now() + expiresIn * 1000);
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
    if (sending || redirectingTo) return;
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
    if (!otpVerified || !registrationToken) {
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
        // Kategori per jenis: MOTOR → standard/comfort,
        // MOBIL → standard (Biasa)/xl (XL).
        vehicle_category: form.vehicle_category,
        vehicle_brand: form.vehicle_brand.trim(),
        vehicle_plate: form.plate.trim().toUpperCase(),
        password: form.password,
        password_confirm: form.passwordConfirm,
        registration_token: registrationToken,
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
      }
      // Transisi jelas (inspeksi 12 Des 2026): pesan sukses +
      // keadaan "memindahkan" langsung terlihat, tombol kirim
      // terkunci, dan ada tombol Lanjut sekarang. Tanpa
      // password_note langsung pindah; dengan note beri 3 detik
      // supaya note terbaca — tetap dengan indikator + tombol
      // lanjut manual, bukan jeda diam.
      setMsg(td(d.id ? "drv.register.okWithId" : "drv.register.okNoId") + (note ? ` ${note}` : ""));
      setRedirectingTo(next);
      if (note) {
        setTimeout(() => window.location.replace(next), 3000);
      } else {
        window.location.replace(next);
      }
    } else if (r.data?.code === "PHONE_NOT_VERIFIED" || /PHONE_NOT_VERIFIED/.test(String(r.error || ""))) {
      // Bukti verifikasi kedaluwarsa di server: buka lagi kotak OTP
      // supaya driver bisa minta kode baru tanpa mengulang form.
      setOtpVerified(false);
      setRegistrationToken("");
      setOtpVerifiedUntil(0);
      setOtpSent(false);
      setOtpCode("");
      setOtpMsg(td("drv.register.verifiedExpired"));
      setError(td("drv.register.verifiedExpired"));
    } else if (r.error === "unavailable" || r.error === "timeout") {
      setError(td("drv.register.errUnavailable"));
    } else {
      setError(td("drv.register.errFailed", { error: r.error }));
    }
  }

  return (
    <div className="drv2-page drv2-auth">
      <div className="drv2-auth-hero">
        <Link href="/masuk" className="drv2-auth-back" aria-label={td("drv.register.backToLogin")}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m11 6-6 6 6 6" /></svg>
        </Link>
        <h1>{td("drv.register.title")}</h1>
        <p>{td("drv.register.lead")}</p>
      </div>
      <div className="drv2-auth-body">
      <DriverPromoBanner style={{ maxWidth: 560, margin: "0 0 1rem" }} />
      <form onSubmit={submit} className="card" style={{ maxWidth: 560 }}>
        <div className="field"><label>{td("drv.register.name")}</label><input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder={td("drv.register.namePh")} /></div>
        {/* Nomor terkunci sesudah terverifikasi (inspeksi 12 Des
            2026): satu-satunya jalan mengubahnya tombol Ganti nomor
            di kotak verifikasi, yang membatalkan verifikasi secara
            jelas. Mengubah nomor sesudah kode terkirim (belum
            terverifikasi) juga membatalkan kode itu. */}
        <div className="field"><label>{td("drv.register.phone")}</label><input value={form.phone} disabled={otpVerified || sending || Boolean(redirectingTo)} onChange={(e) => { set("phone", e.target.value); if (otpSent || otpVerified) resetOtp(); }} placeholder="+62…" inputMode="tel" /><small style={{ color: "#5b6b8c" }}>{otpVerified ? td("drv.register.phoneLockedHint") : td("drv.register.phoneHint")}</small></div>
        <div className="field" style={{ background: "#f2f6fd", border: "1px solid #dbe6f7", borderRadius: 12, padding: "0.75rem" }}>
          <label>{td("drv.register.phoneVerify")}</label>
          {otpVerified ? (
            <>
              <p style={{ margin: "0.25rem 0 0" }}>✓ {td("drv.register.phoneVerified")}</p>
              {verifiedLeft > 0 && (
                <p style={{ margin: "0.25rem 0 0" }} role="status">
                  {td("drv.register.verifiedExpiresIn", { time: formatCountdown(verifiedLeft) })}
                </p>
              )}
              <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", margin: "0.5rem 0 0" }}>
                <button type="button" className="btn btn-ghost" onClick={resetOtp} disabled={sending || Boolean(redirectingTo)}>{td("drv.register.changeNumber")}</button>
              </p>
            </>
          ) : (
            <>
              {otpSent && otpSentTo && (
                <p style={{ margin: "0.25rem 0 0" }} role="status">
                  {td("drv.register.otpSentTo", { phone: otpSentTo })}{" "}
                  {otpExpired ? td("drv.register.otpExpired") : td("drv.register.otpExpiresIn", { time: formatCountdown(expiryLeft) })}
                </p>
              )}
              <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", margin: "0.5rem 0 0" }}>
                <button type="button" className="btn btn-ghost" onClick={requestRegOtp} disabled={otpBusy || cooldownLeft > 0}>
                  {otpSending
                    ? td("drv.register.sending")
                    : cooldownLeft > 0
                      ? td("drv.register.resendIn", { seconds: cooldownLeft })
                      : otpSent
                        ? td("drv.register.resendOtp")
                        : td("drv.register.sendOtp")}
                </button>
              </p>
              {otpSent && (
                <div style={{ marginTop: "0.5rem" }}>
                  <input value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" disabled={otpVerifying || otpExpired} />
                  <p style={{ display: "flex", gap: "0.5rem", margin: "0.5rem 0 0" }}>
                    <button type="button" className="btn" onClick={verifyRegOtp} disabled={otpBusy || otpExpired}>{otpVerifying ? td("drv.register.verifying") : td("drv.register.verifyOtp")}</button>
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
        {/* Jenis kendaraan — dropdown (11 Des 2026, Andrea: "biar rapi").
            Sejak 1 Jan 2027 hanya Motor/Mobil: pendaftaran kendaraan
            besar T-Delivere belum dibuka (fokus T-Bike/T-Car), server
            juga menolak jenis besar. Daftarnya dari konstanta bersama
            tinulung-driver-registration.js supaya UI dan server sama. */}
        <div className="field">
          <label>{td("drv.register.vehicleType")}</label>
          <select value={form.vehicle_type} onChange={(e) => setVehicleType(e.target.value)}>
            {DRIVER_REGISTRATION_VEHICLE_TYPES.map((t) => (
              <option key={t} value={t}>
                {td(`drv.register.${{ MOTOR: "motor", MOBIL: "car" }[t]}`)}
              </option>
            ))}
          </select>
          <small style={{ color: "#5b6b8c" }}>{td("drv.register.largeVehicleClosed")}</small>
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
            <small style={VEHICLE_HINT_STYLE}>{td("drv.register.carClassHint")}</small>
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
            <small style={VEHICLE_HINT_STYLE}>{td("drv.register.comfortHint")}</small>
          </div>
        )}
        <div className="field"><label>{td("drv.register.brand")}</label><input value={form.vehicle_brand} onChange={(e) => set("vehicle_brand", e.target.value)} placeholder={td("drv.register.brandPh")} /></div>
        <div className="field"><label>{td("drv.register.plate")}</label><input value={form.plate} onChange={(e) => set("plate", e.target.value.toUpperCase())} placeholder={td("drv.register.platePh")} /></div>
        <button className="btn" type="submit" disabled={sending || Boolean(redirectingTo)} style={{ width: "100%" }}>
          {redirectingTo
            ? td(redirectingTo === "/dokumen" ? "drv.register.redirectingDocs" : "drv.register.redirectingLogin")
            : sending
              ? td("drv.register.sending")
              : td("drv.register.submit")}
        </button>
        {msg && <p role="status">{msg}</p>}
        {redirectingTo && (
          <p style={{ display: "flex", gap: "0.5rem", margin: "0.5rem 0 0" }}>
            <button type="button" className="btn btn-ghost" onClick={() => window.location.replace(redirectingTo)}>{td("drv.register.continueNow")}</button>
          </p>
        )}
        {error && <p>{error}</p>}
      </form>
      <p className="drv2-auth-alt"><Link href="/">{td("drv.register.back")}</Link></p>
      </div>
    </div>
  );
}
