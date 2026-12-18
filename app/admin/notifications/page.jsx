"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";

// Admin — Notifikasi customer (Andrea 18 Des 2026 18:51 WIB).
// Di sini Andrea membuat pengumuman yang tampil di panel lonceng
// customer: kategori Promo (diskon per layanan) dan Info (perubahan
// biaya layanan, maintenance sistem, pemberitahuan update).
// Kategori Transaksi customer terisi otomatis dari riwayat order +
// saldo, tidak dibuat di sini.
const SERVICES = ["", "T-Bike", "T-Car", "T-Delivere", "T-Food", "T-Mart", "T-Shop"];

export default function AdminNotifications() {
  return (
    <AdminShell>
      {(pin) => <NotificationsBody pin={pin} />}
    </AdminShell>
  );
}

function NotificationsBody({ pin }) {
  const { lang } = useLanguage();
  const en = lang === "en";
  const L = (id, enText) => (en ? enText : id);
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    category: "PROMO",
    title: "",
    body: "",
    service_label: "",
    starts_at: "",
    ends_at: "",
  });

  const load = useCallback(async () => {
    const r = await apiFetch("/admin/announcements", { pin });
    if (r.ok) setRows(Array.isArray(r.data?.announcements) ? r.data.announcements : []);
    else {
      setRows(null);
      setMsg(String(r.error || L("Gagal memuat pengumuman.", "Failed to load announcements.")));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin, en]);

  useEffect(() => { load(); }, [load]);

  async function create() {
    if (busy) return;
    setBusy(true);
    setMsg("");
    const r = await apiFetch("/admin/announcements", {
      method: "POST",
      pin,
      body: {
        category: form.category,
        title: form.title.trim(),
        body: form.body.trim(),
        service_label: form.service_label || null,
        starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null,
        ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
      },
    });
    setBusy(false);
    if (r.ok) {
      setMsg(L("Pengumuman terbit dan langsung tampil di notifikasi customer.", "Announcement published and now visible in customer notifications."));
      setForm({ category: form.category, title: "", body: "", service_label: "", starts_at: "", ends_at: "" });
      load();
    } else {
      setMsg(String(r.error || L("Gagal menerbitkan pengumuman.", "Failed to publish announcement.")));
    }
  }

  async function toggleActive(row) {
    if (busy) return;
    setBusy(true);
    const r = await apiFetch(`/admin/announcements/${row.id}`, {
      method: "PATCH",
      pin,
      body: { is_active: !row.is_active },
    });
    setBusy(false);
    if (r.ok) {
      setMsg(row.is_active
        ? L("Pengumuman dinonaktifkan, tidak tampil lagi ke customer.", "Announcement deactivated; customers no longer see it.")
        : L("Pengumuman diaktifkan lagi.", "Announcement reactivated."));
      load();
    } else {
      setMsg(String(r.error || L("Gagal mengubah pengumuman.", "Failed to update announcement.")));
    }
  }

  const windowLabel = (row) => {
    const parts = [];
    if (row.starts_at) parts.push(`${L("mulai", "from")} ${formatDateTime(row.starts_at, lang)}`);
    if (row.ends_at) parts.push(`${L("sampai", "until")} ${formatDateTime(row.ends_at, lang)}`);
    return parts.join(" · ");
  };

  return (
    <div>
      <h1>{L("Notifikasi Customer", "Customer Notifications")}</h1>
      <p className="lead">
        {L(
          "Buat pengumuman Promo (diskon per layanan) dan Info (perubahan biaya layanan, maintenance sistem, update) untuk panel lonceng customer. Kategori Transaksi terisi otomatis dari riwayat order dan saldo pelanggan.",
          "Create Promo announcements (per-service discounts) and Info announcements (service-fee changes, system maintenance, updates) for the customer bell panel. The Transactions category fills automatically from each customer's order and balance history.",
        )}
      </p>
      {msg && <p role="status">{msg}</p>}

      <div className="card" style={{ marginBottom: "1rem" }}>
        <h3 style={{ marginTop: 0 }}>{L("Buat pengumuman", "New announcement")}</h3>
        <div className="grid grid-3">
          <div className="field">
            <label>{L("Kategori", "Category")}</label>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              <option value="PROMO">Promo</option>
              <option value="INFO">Info</option>
            </select>
          </div>
          <div className="field">
            <label>{L("Layanan terkait (opsional)", "Related service (optional)")}</label>
            <select value={form.service_label} onChange={(e) => setForm({ ...form, service_label: e.target.value })}>
              {SERVICES.map((s) => (
                <option key={s || "all"} value={s}>{s || L("Semua layanan", "All services")}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>{L("Judul", "Title")}</label>
            <input
              type="text"
              maxLength={120}
              value={form.title}
              placeholder={form.category === "PROMO"
                ? L("Mis. Diskon 20% T-Bike akhir pekan", "E.g. 20% off T-Bike this weekend")
                : L("Mis. Maintenance sistem Minggu 01.00 WIB", "E.g. System maintenance Sunday 01:00")}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>
        </div>
        <div className="field">
          <label>{L("Isi pengumuman", "Announcement body")}</label>
          <textarea
            rows={3}
            maxLength={1000}
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
          />
        </div>
        <div className="grid grid-3">
          <div className="field">
            <label>{L("Mulai tampil (opsional)", "Show from (optional)")}</label>
            <input type="datetime-local" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </div>
          <div className="field">
            <label>{L("Berhenti tampil (opsional)", "Show until (optional)")}</label>
            <input type="datetime-local" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
          </div>
        </div>
        <button type="button" className="btn" disabled={busy || form.title.trim().length < 3 || form.body.trim().length < 3} onClick={create}>
          {busy ? L("Menerbitkan…", "Publishing…") : L("Terbitkan pengumuman", "Publish announcement")}
        </button>
      </div>

      <h3>{L("Pengumuman yang sudah dibuat", "Published announcements")}</h3>
      {rows === null ? (
        <p>{L("Memuat…", "Loading…")}</p>
      ) : rows.length === 0 ? (
        <p>{L("Belum ada pengumuman. Customer melihat Promo dan Info kosong sampai kamu membuat yang pertama.", "No announcements yet. Customers see empty Promo and Info until you create the first one.")}</p>
      ) : (
        rows.map((row) => (
          <div className="card" key={row.id} style={{ marginBottom: "0.75rem", opacity: row.is_active ? 1 : 0.6 }}>
            <p style={{ margin: "0 0 4px" }}>
              <strong>{row.title}</strong>{" "}
              <span style={{ color: "#5b6b8c" }}>
                · {row.category === "PROMO" ? "Promo" : "Info"}
                {row.service_label ? ` · ${row.service_label}` : ""}
                {" · "}{row.is_active ? L("Aktif", "Active") : L("Nonaktif", "Inactive")}
              </span>
            </p>
            <p style={{ margin: "0 0 4px" }}>{row.body}</p>
            <p style={{ margin: "0 0 8px", fontSize: "0.9rem", color: "#5b6b8c" }}>
              {L("Dibuat", "Created")} {formatDateTime(row.created_at, lang)}
              {windowLabel(row) ? ` · ${windowLabel(row)}` : ""}
            </p>
            <button type="button" className="btn" disabled={busy} onClick={() => toggleActive(row)}>
              {row.is_active ? L("Nonaktifkan", "Deactivate") : L("Aktifkan lagi", "Reactivate")}
            </button>
          </div>
        ))
      )}
    </div>
  );
}
