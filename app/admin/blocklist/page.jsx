"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — daftar blokir anti fake-order (migrasi 044). Akun pelaku
// diblokir otomatis saat driver melaporkan; di sini admin bisa
// membuka blokir (wajib alasan) untuk koreksi laporan keliru.
export default function AdminBlocklist() {
  return (
    <AdminShell>
      {(pin) => <BlocklistBody pin={pin} />}
    </AdminShell>
  );
}

function BlocklistBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key, vars) => {
    let s = tAdmin(lang, key);
    if (vars) {
      for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    }
    return s;
  };
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [reasons, setReasons] = useState({});

  const load = useCallback(async () => {
    const r = await apiFetch("/admin/blocklist", { pin });
    if (r.ok) setRows(Array.isArray(r.data?.blocklist) ? r.data.blocklist : []);
    else {
      setRows(null);
      setMsg(String(r.error || tAdmin(lang, "adm.blk.loadFailed")));
    }
  }, [pin, lang]);

  useEffect(() => { load(); }, [load]);

  async function unblock(row) {
    const reason = String(reasons[row.id] || "").trim();
    if (reason.length < 3) {
      setMsg(t("adm.blk.reasonRequired"));
      return;
    }
    setBusyId(row.id);
    const r = await apiFetch(`/admin/blocklist/${row.id}/unblock`, {
      method: "POST",
      pin,
      body: { reason },
    });
    setBusyId(null);
    if (r.ok) {
      setMsg(t("adm.blk.unblocked"));
      load();
    } else {
      setMsg(String(r.error || t("adm.blk.unblockFailed")));
    }
  }

  const reasonLabel = (code) => {
    const label = t(`adm.blk.reason.${code}`);
    return label.startsWith("adm.blk.") ? code : label;
  };

  return (
    <div>
      <h1>{t("adm.blk.title")}</h1>
      <p>{t("adm.blk.lead")}</p>
      {msg && <p role="status">{msg}</p>}
      {rows === null ? (
        <p>{t("adm.blk.loading")}</p>
      ) : rows.length === 0 ? (
        <p>{t("adm.blk.empty")}</p>
      ) : (
        rows.map((row) => (
          <article key={row.id} style={{ border: "1px solid #d7e0f2", borderRadius: 16, padding: 14, margin: "10px 0" }}>
            <p><strong>{row.customer_name || t("adm.blk.customer")}</strong> · {row.active ? t("adm.blk.blocked") : t("adm.blk.unblockedStatus")}</p>
            <p>{row.customer_email || ""} {row.customer_phone || ""}</p>
            <p>
              {row.driver_name ? t("adm.blk.reportedByDriver", { name: row.driver_name }) : t("adm.blk.reportedBy")}
              {row.reported_at ? ` · ${formatDateTime(row.reported_at, lang)}` : ""}
              {row.reason ? ` · ${reasonLabel(row.reason)}` : ""}
            </p>
            {row.note && <p>{t("adm.blk.note")} {row.note}</p>}
            {row.order_id && <p>{t("adm.blk.order")} {row.order_id}</p>}
            <p style={{ wordBreak: "break-all", fontSize: 13 }}>
              {t("adm.blk.device")} {row.device_id || "—"} · {t("adm.blk.fingerprint")} {row.fingerprint || "—"} · {t("adm.blk.ip")} {row.ip_address || "—"}
            </p>
            {row.active ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  style={{ flex: 1, minWidth: 200, padding: 10, borderRadius: 12, border: "1.5px solid #d7e0f2", fontSize: 16 }}
                  placeholder={t("adm.blk.reasonPlaceholder")}
                  value={reasons[row.id] || ""}
                  onChange={(e) => setReasons((s) => ({ ...s, [row.id]: e.target.value }))}
                />
                <button
                  type="button"
                  disabled={busyId === row.id}
                  onClick={() => unblock(row)}
                  style={{ padding: "10px 18px", borderRadius: 999, border: "none", background: "linear-gradient(120deg,#274ba7,#1b9bff)", color: "#fff", fontWeight: 800 }}
                >
                  {t("adm.blk.unblockBtn")}
                </button>
              </div>
            ) : (
              <p>{t("adm.blk.unblockedAt")} {row.unblocked_at ? formatDateTime(row.unblocked_at, lang) : ""} — {row.unblock_reason || ""}</p>
            )}
          </article>
        ))
      )}
    </div>
  );
}
