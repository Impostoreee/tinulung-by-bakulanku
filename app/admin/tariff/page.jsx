"use client";
import { useCallback, useEffect, useState } from "react";
import AdminPinGate from "../../components/AdminPinGate";
import LanguageSheet from "../../components/LanguageSheet";
import ServiceIcon from "../../components/ServiceIcon";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch } from "../../lib/tinulung-api";
import { rupiah, SERVICES } from "../../lib/fares";
import { tAdmin } from "../../lib/i18n/admin";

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
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [showLang, setShowLang] = useState(false);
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
      setMsg(t("adm.tar.saved").replace("{id}", serviceId));
      load();
    } else {
      setMsg(r.error === "unavailable" ? t("adm.tar.saveUnavailable") : `${t("adm.tar.saveFailed")} ${r.error}`);
    }
  }

  const editable = SERVICES.filter((s) => !s.comingSoon);

  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="ao-lang" onClick={() => setShowLang(true)} aria-label={t("adm.lang.choose")}>
          <ServiceIcon name="languages" size={18} /> {lang === "en" ? t("adm.lang.en") : t("adm.lang.id")}
        </button>
      </div>
      <LanguageSheet open={showLang} onClose={() => setShowLang(false)} />
      <h1>{t("adm.tar.title")}</h1>
      <p className="lead">{t("adm.tar.lead")}</p>
      <div className="card" style={{ borderColor: "#f5c542", background: "#fffbe6" }}>
        <p style={{ margin: 0 }}><strong>⚠ {t("adm.tar.surgeTitle")}</strong> {t("adm.tar.surgeBody")}</p>
      </div>
      {msg && <p>{msg}</p>}
      {loading && <p>{t("adm.tar.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.tar.apiDown")}</p>}
      {editable.map((s) => {
        const row = rowFor(s);
        const base = row.base_fare ?? 0;
        const perKm = row.per_km_rate ?? 0;
        const minimum = row.minimum_fare ?? base;
        return (
          <div className="card" key={s.id} style={{ marginBottom: "1rem" }}>
            <h3 style={{ marginTop: 0 }}>{s.name} · {s.variant}</h3>
            <p style={{ color: "#5b6b8c" }}>{lang === "en" ? (s.desc_en ?? s.desc) : s.desc}</p>
            <div className="grid grid-3">
              <div className="field">
                <label>{t("adm.tar.baseLabel")}</label>
                <input type="number" min={0} step={100} value={row.base_fare ?? ""} onChange={(e) => setRow(s.id, "base_fare", e.target.value)} />
              </div>
              <div className="field">
                <label>{t("adm.tar.perKmLabel")}</label>
                <input type="number" min={0} step={10} value={row.per_km_rate ?? ""} onChange={(e) => setRow(s.id, "per_km_rate", e.target.value)} />
              </div>
              <div className="field">
                <label>{t("adm.tar.minLabel")}</label>
                <input type="number" min={0} step={100} value={row.minimum_fare ?? ""} onChange={(e) => setRow(s.id, "minimum_fare", e.target.value)} placeholder={t("adm.tar.minPlaceholder")} />
              </div>
            </div>
            <p>{t("adm.tar.surge")} <strong>{t("adm.tar.surgeValue")}</strong> · {t("adm.tar.commission")} <strong>5%</strong></p>
            <p style={{ fontSize: "0.9rem" }}>{t("adm.tar.example")} {rupiah(Math.max(base + perKm * 5, minimum))}</p>
            <button type="button" className="btn" disabled={saving === s.id || apiDown} onClick={() => save(s.id)}>
              {saving === s.id ? t("adm.common.saving") : t("adm.tar.saveBtn")}
            </button>
          </div>
        );
      })}
      <p style={{ fontSize: "0.9rem" }}>{t("adm.tar.tfoodNote")}</p>
    </>
  );
}
