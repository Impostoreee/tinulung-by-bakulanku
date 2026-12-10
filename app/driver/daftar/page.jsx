"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, setDriverSession } from "../../lib/tinulung-api";

// Formulir pendaftaran driver. POST /api/tinulung/drivers.
// Sukses → simpan sesi driver (id) di localStorage, lanjut ke /driver/dokumen.
export default function DriverDaftar() {
  const router = useRouter();
  const [form, setForm] = useState({
    name: "", phone: "", email: "",
    vehicle_type: "MOTOR", vehicle_category: "standard",
    vehicle_brand: "", plate: "",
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
      setError("Lengkapi nama, nomor HP, merk kendaraan, dan plat nomor.");
      return;
    }
    if (!validPhone(form.phone)) {
      setError("Nomor HP tidak valid — pakai format +62… atau 08…");
      return;
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setError("Alamat email tidak valid.");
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
      },
    });
    setSending(false);
    if (r.ok) {
      const d = r.data?.driver || r.data || {};
      if (d.id) {
        setDriverSession({ id: d.id, name: form.name.trim(), phone });
        setMsg("Pendaftaran terkirim! Lanjut unggah dokumen.");
        setTimeout(() => router.push("/driver/dokumen"), 800);
      } else {
        setMsg("Pendaftaran terkirim. Simpan ID pendaftaranmu, lalu lanjut unggah dokumen.");
        setTimeout(() => router.push("/driver/dokumen"), 800);
      }
    } else if (r.error === "unavailable") {
      setError("Pendaftaran belum bisa dikirim — layanan pendaftaran driver belum aktif. Coba lagi nanti.");
    } else {
      setError(`Pendaftaran gagal: ${r.error}`);
    }
  }

  return (
    <>
      <h1>Daftar jadi driver</h1>
      <p className="lead">Isi data dirimu dan kendaraanmu. Setelah ini kamu akan diminta mengunggah dokumen (KTP, SIM, STNK, foto kendaraan).</p>
      <form onSubmit={submit} className="card" style={{ maxWidth: 560 }}>
        <div className="field"><label>Nama lengkap</label><input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="cth. Budi Santoso" /></div>
        <div className="field"><label>Nomor HP</label><input value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+62…" inputMode="tel" /><small style={{ color: "#5b6b8c" }}>Format +62… atau 08…</small></div>
        <div className="field"><label>Email (opsional)</label><input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="nama@email.com" /></div>
        <div className="field">
          <label>Jenis kendaraan</label>
          <div className="chips">
            {["MOTOR", "MOBIL"].map((t) => (
              <button key={t} type="button" className={"chip" + (form.vehicle_type === t ? " active" : "")} onClick={() => set("vehicle_type", t)}>
                {t === "MOTOR" ? "Motor" : "Mobil"}
              </button>
            ))}
          </div>
        </div>
        {/* Kategori motor besar (Comfort): hanya untuk MOTOR. Driver
            Comfort bisa mengambil order T-Bike Comfort (tarif 1,05x). */}
        {form.vehicle_type === "MOTOR" && (
          <div className="field">
            <label>Kategori motor</label>
            <div className="chips">
              <button type="button" className={"chip" + (form.vehicle_category === "standard" ? " active" : "")} onClick={() => set("vehicle_category", "standard")}>
                Motor standar
              </button>
              <button type="button" className={"chip" + (form.vehicle_category === "comfort" ? " active" : "")} onClick={() => set("vehicle_category", "comfort")}>
                Motor besar (Comfort)
              </button>
            </div>
            <small style={{ color: "#5b6b8c" }}>Motor besar: NMAX, PCX, Aerox, ADV, Vario 160, dan sekelasnya. Driver Comfort bisa mengambil order T-Bike Comfort.</small>
          </div>
        )}
        <div className="field"><label>Merk &amp; tipe kendaraan</label><input value={form.vehicle_brand} onChange={(e) => set("vehicle_brand", e.target.value)} placeholder="cth. Honda Vario 160" /></div>
        <div className="field"><label>Plat nomor</label><input value={form.plate} onChange={(e) => set("plate", e.target.value.toUpperCase())} placeholder="cth. AE 1234 XY" /></div>
        <button className="btn" type="submit" disabled={sending} style={{ width: "100%" }}>{sending ? "Mengirim…" : "Kirim pendaftaran"}</button>
        {msg && <p>{msg}</p>}
        {error && <p>{error}</p>}
      </form>
      <p><Link href="/driver">← Kembali ke info driver</Link></p>
    </>
  );
}
