"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, setDriverSession } from "../../lib/tinulung-api";

// Masuk driver Tinulung — OTP nomor HP lewat WhatsApp (migrasi 002).
// Pendaftaran (POST /drivers) TIDAK membuat sesi; sesi driver dibuat di
// sini setelah kode OTP 6 digit terverifikasi server. Bila nomor terdaftar
// sebagai driver, sesi berperan DRIVER dan driver_id tersimpan di cache
// tampilan (untuk parameter URL /drivers/[id]/...) — bukti login tetap
// cookie httpOnly di server.
export default function DriverMasuk() {
  const router = useRouter();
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
    if (!phone.trim()) { setError("Isi nomor HP dulu (contoh: 0812xxxx)."); return; }
    setBusy(true);
    const r = await apiFetch("/auth/otp/request", { method: "POST", body: { phone: phone.trim() } });
    setBusy(false);
    if (!r.ok) { setError(r.error || "Kode OTP gagal dikirim. Coba lagi."); return; }
    setSent(true);
    setMsg("Kode OTP dikirim lewat WhatsApp — berlaku 5 menit.");
  }

  async function verify(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (code.replace(/\D/g, "").length !== 6) { setError("Kode OTP 6 digit."); return; }
    setBusy(true);
    const r = await apiFetch("/auth/otp/verify", {
      method: "POST",
      body: { phone: phone.trim(), code },
    });
    setBusy(false);
    if (!r.ok || !r.data?.user) { setError(r.error || "Kode salah. Periksa lagi."); return; }
    const u = r.data.user;
    if (u.role !== "DRIVER" || !u.driver_id) {
      setError("Nomor ini belum terdaftar sebagai driver. Daftar dulu di halaman pendaftaran driver.");
      return;
    }
    setDriverSession({ id: u.driver_id, name: u.name || "", phone: u.phone || phone.trim() });
    setMsg("Masuk berhasil. Membuka dashboard driver…");
    setTimeout(() => router.push("/driver/dashboard"), 600);
  }

  return (
    <>
      <h1>Masuk driver</h1>
      <p className="lead">Masuk dengan nomor HP yang terdaftar sebagai driver — kode OTP dikirim lewat WhatsApp.</p>
      {!sent ? (
        <form onSubmit={requestCode} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>Nomor HP / WhatsApp</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0812xxxx" inputMode="tel" /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? "Mengirim…" : "Kirim kode OTP"}</button>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      ) : (
        <form onSubmit={verify} className="card" style={{ maxWidth: 560 }}>
          <div className="field"><label>Kode OTP (6 digit, dikirim ke WhatsApp {phone})</label><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="••••••" inputMode="numeric" maxLength={6} /></div>
          <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? "Memeriksa…" : "Masuk"}</button>
          <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setSent(false); setCode(""); }}>Ganti nomor / minta kode baru</button></p>
          {error && <p>{error}</p>}
          {msg && <p>{msg}</p>}
        </form>
      )}
      <p>Belum terdaftar sebagai driver? <Link href="/driver/daftar">Daftar di sini</Link></p>
      <p><Link href="/driver">← Kembali ke info driver</Link></p>
    </>
  );
}
