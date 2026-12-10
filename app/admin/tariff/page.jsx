"use client";
import { useCallback, useEffect, useState } from "react";
import AdminPinGate from "../../components/AdminPinGate";
import { apiFetch } from "../../lib/tinulung-api";
import { rupiah, SERVICES } from "../../lib/fares";

// Admin — ubah tarif per layanan/varian: dasar (base_fare), per-km
// (per_km_rate), minimum (minimum_fare).
// GET + POST /api/tinulung/admin/tariff (POST per service_key — bukan PUT).
// Angka di sini HANYA untuk admin — halaman pelanggan tidak pernah
// menampilkan rincian per-km.
// PERINGATAN: surge selalu 1.00 (nonaktif) — server memaksa
// surge_multiplier 1.00 dan komisi platform 5% di endpoint ini.
export default function AdminTariff() {
  return (
    <AdminPinGate>
      {(pin) => <TariffBody pin={pin} />}
    </AdminPinGate>
  );
}

function TariffBody({ pin }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [saving, setSaving] = useState(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/admin/tariff", { pin });
    setLoading(false);
    if (r.ok) {
      setRows(Array.isArray(r.data) ? r.data : r.data?.tariffs || []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin]);

  useEffect(() => { load(); }, [load]);

  function rowFor(service) {
    const found = rows.find((x) => x.service_key === service.id);
    return found || { service_key: service.id, base_fare: service.base, per_km_rate: service.perKm, minimum_fare: service.base, surge_multiplier: 1 };
  }

  function setRow(serviceId, key, value) {
    setRows((rs) => {
      const i = rs.findIndex((x) => x.service_key === serviceId);
      const svc = SERVICES.find((s) => s.id === serviceId);
      const base = i >= 0 ? rs[i] : { service_key: serviceId, base_fare: svc?.base ?? 0, per_km_rate: svc?.perKm ?? 0, minimum_fare: svc?.base ?? 0, surge_multiplier: 1 };
      const next = { ...base, [key]: value === "" ? null : Number(value) };
      if (i >= 0) { const copy = [...rs]; copy[i] = next; return copy; }
      return [...rs, next];
    });
  }

  async function save(serviceId) {
    const row = rows.find((x) => x.service_key === serviceId);
    if (!row) return;
    setSaving(serviceId);
    setMsg("");
    const r = await apiFetch("/admin/tariff", {
      method: "POST", pin,
      body: {
        service_key: serviceId,
        base_fare: row.base_fare,
        per_km_rate: row.per_km_rate,
        minimum_fare: row.minimum_fare ?? row.base_fare,
      },
    });
    setSaving(null);
    if (r.ok) {
      setMsg(`Tarif ${serviceId} tersimpan. Berlaku untuk order baru.`);
      load();
    } else {
      setMsg(r.error === "unavailable" ? "Tarif belum bisa disimpan — layanan admin belum aktif." : `Gagal menyimpan: ${r.error}`);
    }
  }

  const editable = SERVICES.filter((s) => !s.comingSoon);

  return (
    <>
      <h1>Tarif layanan</h1>
      <p className="lead">Ubah tarif dasar, per-km, dan minimum per layanan. Berlaku untuk order baru — order yang sudah berjalan tidak berubah.</p>
      <div className="card" style={{ borderColor: "#f5c542", background: "#fffbe6" }}>
        <p style={{ margin: 0 }}><strong>⚠ Surge selalu 1.00 (nonaktif).</strong> Tinulung tidak memakai lonjakan tarif — server selalu memaksa surge_multiplier 1.00 dan komisi platform 5%, tidak bisa diubah di sini.</p>
      </div>
      {msg && <p>{msg}</p>}
      {loading && <p>Memuat tarif…</p>}
      {apiDown && <p className="sheet-hint">Tarif dari server belum bisa dimuat — layanan admin belum aktif. Nilai di bawah ini adalah tarif yang sedang berlaku di website (bukan dari server) dan belum bisa diubah sampai layanan aktif.</p>}
      {editable.map((s) => {
        const row = rowFor(s);
        const base = row.base_fare ?? 0;
        const perKm = row.per_km_rate ?? 0;
        const minimum = row.minimum_fare ?? base;
        return (
          <div className="card" key={s.id} style={{ marginBottom: "1rem" }}>
            <h3 style={{ marginTop: 0 }}>{s.name} · {s.variant}</h3>
            <p style={{ color: "#5b6b8c" }}>{s.desc}</p>
            <div className="grid grid-3">
              <div className="field">
                <label>Tarif dasar (Rp)</label>
                <input type="number" min={0} step={100} value={row.base_fare ?? ""} onChange={(e) => setRow(s.id, "base_fare", e.target.value)} />
              </div>
              <div className="field">
                <label>Per km (Rp)</label>
                <input type="number" min={0} step={10} value={row.per_km_rate ?? ""} onChange={(e) => setRow(s.id, "per_km_rate", e.target.value)} />
              </div>
              <div className="field">
                <label>Minimum (Rp)</label>
                <input type="number" min={0} step={100} value={row.minimum_fare ?? ""} onChange={(e) => setRow(s.id, "minimum_fare", e.target.value)} placeholder="Sama dengan tarif dasar" />
              </div>
            </div>
            <p>Surge: <strong>1.00 (nonaktif)</strong> · Komisi platform: <strong>5%</strong></p>
            <p style={{ fontSize: "0.9rem" }}>Contoh total 5 km dengan tarif ini: {rupiah(Math.max(base + perKm * 5, minimum))}</p>
            <button type="button" className="btn" disabled={saving === s.id || apiDown} onClick={() => save(s.id)}>
              {saving === s.id ? "Menyimpan…" : "Simpan tarif"}
            </button>
          </div>
        );
      })}
      <p style={{ fontSize: "0.9rem" }}>T-Food belum punya tarif (status Segera) — tarifnya menyusul bila layanan dibuka.</p>
    </>
  );
}
