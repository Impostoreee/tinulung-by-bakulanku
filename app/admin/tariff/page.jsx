"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch } from "../../lib/tinulung-api";
import { rupiah, SERVICES_PUBLIC } from "../../lib/services-public";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — ubah tarif per layanan/varian: dasar (base_fare), per-km
// awal (per_km_rate), ambang tier (tier_threshold_km), per-km sesudah
// ambang (per_km_rate_after_tier), per-menit (per_minute_rate),
// minimum (minimum_fare), komisi, dan status aktif.
// GET + POST /api/tinulung/admin/tariff (POST per service_key — bukan PUT).
// SEMUA nilai tampil apa adanya dari server dan dikirim balik utuh
// saat simpan: tidak ada tier yang berubah tanpa diedit (temuan
// audit 7 — dulu form hanya mengirim dasar/per-km/minimum dan server
// mengisi per-km sesudah 10 km = per-km awal, 2.100 -> 2.250 diam-diam).
// Angka di sini HANYA untuk admin — halaman pelanggan tidak pernah
// menampilkan rincian per-km.
// PERINGATAN: surge selalu 1.00 (nonaktif) — server memaksa
// surge_multiplier 1.00 di endpoint ini.
export default function AdminTariff() {
  return (
    <AdminShell>
      {(pin) => <TariffBody pin={pin} />}
    </AdminShell>
  );
}

// Layanan bertarif sendiri (tier Hemat turunan server tidak punya
// baris tarif — mengikuti tarif Cepat).
const EDITABLE = SERVICES_PUBLIC.filter((s) => !s.tierOnly);

function TariffBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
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
    return rows.find((x) => x.service_key === service.id) || null;
  }

  function setRow(serviceId, key, value) {
    setRows((rs) => rs.map((x) => (
      x.service_key === serviceId
        ? { ...x, [key]: value === "" ? null : Number(value) }
        : x
    )));
  }

  async function save(serviceId) {
    const row = rows.find((x) => x.service_key === serviceId);
    if (!row) return;
    setSaving(serviceId);
    setMsg("");
    // Kirim SEMUA field apa adanya seperti tampil di form — server
    // juga mempertahankan field yang tidak dikirim, jadi simpan
    // tanpa mengubah tidak mengubah nilai DB sama sekali.
    const r = await apiFetch("/admin/tariff", {
      method: "POST", pin,
      body: {
        service_key: serviceId,
        base_fare: row.base_fare,
        per_km_rate: row.per_km_rate,
        tier_threshold_km: row.tier_threshold_km,
        per_km_rate_after_tier: row.per_km_rate_after_tier,
        per_minute_rate: row.per_minute_rate ?? 0,
        minimum_fare: row.minimum_fare ?? row.base_fare,
        platform_commission_percent: row.platform_commission_percent,
        is_active: row.is_active !== false,
      },
    });
    setSaving(null);
    if (r.ok) {
      setMsg(t("adm.tar.saved").replace("{id}", serviceId));
      load();
    } else {
      setMsg(r.error === "unavailable" ? t("adm.tar.saveUnavailable") : `${t("adm.tar.saveFailed")} ${r.error}`);
    }
  }

  // Tampilan angka tarif dengan pemisah ribuan (titik untuk id, koma
  // untuk en); saat mengetik, non-digit dibuang dan setRow tetap
  // menerima digit polos — payload simpan tidak berubah dan nilai
  // ganjil tersimpan (mis. 2.363) tampil apa adanya.
  const fmtNum = (v) =>
    v == null || v === "" ? "" : Number(v).toLocaleString(lang === "en" ? "en-US" : "id-ID");
  const parseNum = (s) => s.replace(/[^\d]/g, "");
  // Ambang tier boleh desimal (km): tampil apa adanya, terima koma/titik.
  const fmtKm = (v) => (v == null || v === "" ? "" : String(v).replace(".", lang === "en" ? "." : ","));
  const parseKm = (s) => s.replace(/[^\d.,]/g, "").replace(",", ".");

  // Contoh total bertingkat dari nilai form saat ini (admin saja):
  // dasar + per-km awal sampai ambang + per-km sesudah ambang,
  // minimal minimum — rumus yang sama dengan server.
  const exampleTotal = (row, km) => {
    const base = Number(row.base_fare) || 0;
    const perKm = Number(row.per_km_rate) || 0;
    const threshold = Number(row.tier_threshold_km ?? 10);
    const perKmAfter = Number(row.per_km_rate_after_tier ?? perKm);
    const minimum = Number(row.minimum_fare ?? base);
    const total = base
      + Math.round(Math.min(km, threshold) * perKm)
      + Math.round(Math.max(0, km - threshold) * perKmAfter);
    return Math.max(total, minimum);
  };

  return (
    <>
      <h1>{t("adm.tar.title")}</h1>
      <p className="lead">{t("adm.tar.lead")}</p>
      <div className="card" style={{ borderColor: "#f5c542", background: "#fffbe6" }}>
        <p style={{ margin: 0 }}><strong>⚠ {t("adm.tar.surgeTitle")}</strong> {t("adm.tar.surgeBody")}</p>
      </div>
      {msg && <p>{msg}</p>}
      {loading && <p>{t("adm.tar.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.tar.apiDown")}</p>}
      {EDITABLE.map((s) => {
        const row = rowFor(s);
        const disabled = !row || apiDown;
        return (
          <div className="card" key={s.id} style={{ marginBottom: "1rem" }}>
            <h3 style={{ marginTop: 0 }}>{s.name} · {s.variant}</h3>
            <p style={{ color: "#5b6b8c" }}>{lang === "en" ? (s.desc_en ?? s.desc) : s.desc}</p>
            <div className="grid grid-3">
              <div className="field">
                <label>{t("adm.tar.baseLabel")}</label>
                <input type="text" inputMode="numeric" disabled={disabled} value={fmtNum(row?.base_fare)} onChange={(e) => setRow(s.id, "base_fare", parseNum(e.target.value))} />
              </div>
              <div className="field">
                <label>{t("adm.tar.perKmLabel")}</label>
                <input type="text" inputMode="numeric" disabled={disabled} value={fmtNum(row?.per_km_rate)} onChange={(e) => setRow(s.id, "per_km_rate", parseNum(e.target.value))} />
              </div>
              <div className="field">
                <label>{t("adm.tar.tierLabel")}</label>
                <input type="text" inputMode="decimal" disabled={disabled} value={fmtKm(row?.tier_threshold_km)} onChange={(e) => setRow(s.id, "tier_threshold_km", parseKm(e.target.value))} />
              </div>
              <div className="field">
                <label>{t("adm.tar.perKmAfterLabel")}</label>
                <input type="text" inputMode="numeric" disabled={disabled} value={fmtNum(row?.per_km_rate_after_tier)} onChange={(e) => setRow(s.id, "per_km_rate_after_tier", parseNum(e.target.value))} />
              </div>
              <div className="field">
                <label>{t("adm.tar.perMinuteLabel")}</label>
                <input type="text" inputMode="numeric" disabled={disabled} value={fmtNum(row?.per_minute_rate ?? 0)} onChange={(e) => setRow(s.id, "per_minute_rate", parseNum(e.target.value))} />
              </div>
              <div className="field">
                <label>{t("adm.tar.minLabel")}</label>
                <input type="text" inputMode="numeric" disabled={disabled} value={fmtNum(row?.minimum_fare)} onChange={(e) => setRow(s.id, "minimum_fare", parseNum(e.target.value))} placeholder={t("adm.tar.minPlaceholder")} />
              </div>
            </div>
            <div className="field">
              <label>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={row ? row.is_active !== false : false}
                  onChange={(e) => setRows((rs) => rs.map((x) => (x.service_key === s.id ? { ...x, is_active: e.target.checked } : x)))}
                />{" "}
                {t("adm.tar.activeLabel")}
              </label>
            </div>
            <p>{t("adm.tar.surge")} <strong>{t("adm.tar.surgeValue")}</strong> · {t("adm.tar.commission")} <strong>{row?.platform_commission_percent ?? 5}%</strong></p>
            <p style={{ fontSize: "0.9rem", color: "#5b6b8c" }}>{t("adm.tar.commissionNote")}</p>
            {row && (
              <p style={{ fontSize: "0.9rem" }}>
                {t("adm.tar.example")} {rupiah(exampleTotal(row, 5))} · {t("adm.tar.example15")} {rupiah(exampleTotal(row, 15))}
              </p>
            )}
            <button type="button" className="btn" disabled={saving === s.id || disabled} onClick={() => save(s.id)}>
              {saving === s.id ? t("adm.common.saving") : t("adm.tar.saveBtn")}
            </button>
          </div>
        );
      })}
    </>
  );
}
