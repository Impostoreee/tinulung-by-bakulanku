"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";
import { tomtomMapsPointUrl } from "../../lib/tomtom";

// Admin — daftar SOS + resolve + riwayat (filter Terbuka/Selesai/
// Semua). GET /api/tinulung/admin/sos?status=OPEN|RESOLVED|ALL,
// POST /api/tinulung/admin/sos/[id]/resolve { note? }.
// Nomor HP tampil termasker; tautan peta TomTom dibuka dari koordinat.
export default function AdminSos() {
  return (
    <AdminShell>
      {(pin) => <SosBody pin={pin} />}
    </AdminShell>
  );
}

function SosBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [statusFilter, setStatusFilter] = useState("OPEN");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch(`/admin/sos?status=${encodeURIComponent(statusFilter)}`, { pin });
    setLoading(false);
    if (r.ok) {
      setItems(Array.isArray(r.data) ? r.data : r.data?.sos_alerts || []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin, statusFilter]);

  useEffect(() => { load(); }, [load]);

  async function resolve(id) {
    setBusy(id);
    const r = await apiFetch(`/admin/sos/${id}/resolve`, { method: "POST", pin, body: {} });
    setBusy(null);
    if (r.ok) { setMsg(`SOS ${id} ${t("adm.sos.resolved")}`); load(); }
    else setMsg(`${t("adm.common.failed")}: ${r.error === "unavailable" ? t("adm.common.unavailable") : r.error}`);
  }

  return (
    <>
      <h1>{t("adm.sos.title")}</h1>
      <p className="lead">{t("adm.sos.lead")}</p>
      <div className="field" style={{ maxWidth: 320 }}>
        <label>{t("adm.sos.filterLabel")}</label>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="OPEN">{t("adm.sos.filter.open")}</option>
          <option value="RESOLVED">{t("adm.sos.filter.resolved")}</option>
          <option value="ALL">{t("adm.sos.filter.all")}</option>
        </select>
      </div>
      {msg && <p>{msg}</p>}
      {loading && <p>{t("adm.sos.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.sos.apiDown")}</p>}
      {!loading && !apiDown && items.length === 0 && <p>{statusFilter === "RESOLVED" ? t("adm.sos.emptyResolved") : t("adm.sos.empty")}</p>}
      {items.map((s) => {
        const open = (s.status || "OPEN").toUpperCase() === "OPEN";
        const lat = s.lat ?? s.latitude;
        const lon = s.lng ?? s.lon ?? s.longitude;
        return (
          <div className="card" key={s.id} style={{ marginBottom: "1rem", borderColor: open ? "#e11d48" : undefined }}>
            <p><strong>SOS {s.id}</strong> — {open ? t("adm.sos.open") : t("adm.sos.resolvedStatus")}</p>
            <p>{t("adm.sos.order")}: {s.order_id || "—"} · {formatDateTime(s.created_at, lang)}</p>
            <p>{t("adm.sos.reporter")}: {s.user_role === "DRIVER" ? t("adm.sos.driver") : t("adm.sos.passenger")} · {s.user_id || "—"}</p>
            <p>{t("adm.sos.location")}: {lat != null && lon != null ? (
              <a href={tomtomMapsPointUrl(lat, lon)} target="_blank" rel="noreferrer">
                {Number(lat).toFixed(5)}, {Number(lon).toFixed(5)} ({t("adm.sos.openMap")})
              </a>
            ) : t("adm.sos.noCoords")}</p>
            {s.note ? <p>{t("adm.sos.note")} {s.note}</p> : null}
            {open && (
              <button type="button" className="btn" disabled={busy === s.id} onClick={() => resolve(s.id)}>
                {busy === s.id ? t("adm.common.saving") : t("adm.sos.resolveBtn")}
              </button>
            )}
            {!open && s.resolved_at ? <p style={{ fontSize: "0.9rem" }}>{t("adm.sos.resolvedAt")} {formatDateTime(s.resolved_at, lang)}</p> : null}
          </div>
        );
      })}
    </>
  );
}
