// Admin — kelola merchant T-Food: tambah / ubah / nonaktifkan / hapus.
// GET + POST /api/tinulung/food/merchants, PATCH/DELETE
// /api/tinulung/food/merchants/[id] (sesi ADMIN, requireAdmin).
// Menghapus merchant ikut menghapus semua menunya (CASCADE).
// Kamus lokal id/en di file ini (bukan app/lib/i18n/admin.js).
// KOMISI MERCHANT = 0 — BELUM DIPUTUSKAN Andrea (tidak ada kolom komisi).
"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AdminShell from "../../../components/AdminShell";
import { useLanguage } from "../../../components/LanguageProvider";
import { apiFetch } from "../../../lib/tinulung-api";

const DICT = {
  id: {
    title: "Merchant T-Food",
    lead: "Warung, resto, dan kafe yang makanannya bisa dipesan pelanggan.",
    back: "← Kembali ke T-Food",
    addTitle: "Tambah merchant",
    nameLabel: "Nama merchant",
    namePh: "cth. Warung Bu Tini",
    addrLabel: "Alamat",
    addrPh: "cth. Jl. Pahlawan No. 12, Madiun",
    openLabel: "Jam buka",
    closeLabel: "Jam tutup",
    hoursPh: "cth. 08:00",
    addBtn: "Tambah merchant",
    adding: "Menambah…",
    loading: "Memuat merchant…",
    apiDown: "API tidak dapat dihubungi — coba lagi nanti.",
    empty: "Belum ada merchant. Tambah merchant pertama di atas.",
    menusCount: "{n} menu",
    active: "Aktif",
    inactive: "Nonaktif",
    save: "Simpan",
    saving: "Menyimpan…",
    delete: "Hapus",
    deleting: "Menghapus…",
    confirmDelete: "Hapus merchant {name}? Semua menunya ikut terhapus.",
    saved: "Merchant tersimpan.",
    saveFailed: "Gagal menyimpan: ",
    deleted: "Merchant dihapus.",
    deleteFailed: "Gagal menghapus: ",
    added: "Merchant ditambahkan.",
    addFailed: "Gagal menambah: ",
    unavailable: "Layanan tidak tersedia.",
    manageMenus: "Kelola menu →",
  },
  en: {
    title: "T-Food merchants",
    lead: "Stalls, restaurants, and cafés whose food customers can order.",
    back: "← Back to T-Food",
    addTitle: "Add merchant",
    nameLabel: "Merchant name",
    namePh: "e.g. Warung Bu Tini",
    addrLabel: "Address",
    addrPh: "e.g. Jl. Pahlawan No. 12, Madiun",
    openLabel: "Opens",
    closeLabel: "Closes",
    hoursPh: "e.g. 08:00",
    addBtn: "Add merchant",
    adding: "Adding…",
    loading: "Loading merchants…",
    apiDown: "API is unreachable — please try again later.",
    empty: "No merchants yet. Add the first one above.",
    menusCount: "{n} menu items",
    active: "Active",
    inactive: "Inactive",
    save: "Save",
    saving: "Saving…",
    delete: "Delete",
    deleting: "Deleting…",
    confirmDelete: "Delete merchant {name}? All its menus will be deleted too.",
    saved: "Merchant saved.",
    saveFailed: "Failed to save: ",
    deleted: "Merchant deleted.",
    deleteFailed: "Failed to delete: ",
    added: "Merchant added.",
    addFailed: "Failed to add: ",
    unavailable: "Service unavailable.",
    manageMenus: "Manage menus →",
  },
};

export default function AdminFoodMerchants() {
  return (
    <AdminShell>
      {(pin) => <MerchantsBody pin={pin} />}
    </AdminShell>
  );
}

function MerchantsBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => (DICT[lang] && DICT[lang][key]) || DICT.id[key] || key;
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [form, setForm] = useState({ nama: "", alamat: "", jam_buka: "", jam_tutup: "" });

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/food/merchants", { pin });
    setLoading(false);
    if (r.ok) {
      setRows(Array.isArray(r.data?.merchants) ? r.data.merchants : []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin]);

  useEffect(() => { load(); }, [load]);

  function setRow(id, key, value) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
  }

  async function add() {
    if (!form.nama.trim()) { setMsg(t("addFailed") + t("nameLabel")); return; }
    setSaving("new");
    setMsg("");
    const r = await apiFetch("/food/merchants", { method: "POST", pin, body: form });
    setSaving(null);
    if (r.ok) {
      setMsg(t("added"));
      setForm({ nama: "", alamat: "", jam_buka: "", jam_tutup: "" });
      load();
    } else {
      setMsg(t("addFailed") + (r.error === "unavailable" ? t("unavailable") : (r.error || "")));
    }
  }

  async function save(row) {
    setSaving(row.id);
    setMsg("");
    const r = await apiFetch(`/food/merchants/${row.id}`, {
      method: "PATCH", pin,
      body: { nama: row.nama, alamat: row.alamat, jam_buka: row.jam_buka, jam_tutup: row.jam_tutup, aktif: row.aktif },
    });
    setSaving(null);
    if (r.ok) { setMsg(t("saved")); load(); }
    else setMsg(t("saveFailed") + (r.error === "unavailable" ? t("unavailable") : (r.error || "")));
  }

  async function remove(row) {
    if (!window.confirm(t("confirmDelete").replace("{name}", row.nama))) return;
    setDeleting(row.id);
    setMsg("");
    const r = await apiFetch(`/food/merchants/${row.id}`, { method: "DELETE", pin });
    setDeleting(null);
    if (r.ok) { setMsg(t("deleted")); load(); }
    else setMsg(t("deleteFailed") + (r.error === "unavailable" ? t("unavailable") : (r.error || "")));
  }

  return (
    <>
      <h1>{t("title")}</h1>
      <p className="lead">{t("lead")}</p>
      <p><Link href="/admin/food">{t("back")}</Link></p>
      {msg && <p>{msg}</p>}
      <div className="card" style={{ marginBottom: "1rem" }}>
        <h3 style={{ marginTop: 0 }}>{t("addTitle")}</h3>
        <div className="grid grid-3">
          <div className="field">
            <label>{t("nameLabel")}</label>
            <input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} placeholder={t("namePh")} />
          </div>
          <div className="field">
            <label>{t("addrLabel")}</label>
            <input value={form.alamat} onChange={(e) => setForm({ ...form, alamat: e.target.value })} placeholder={t("addrPh")} />
          </div>
          <div className="field">
            <label>{t("openLabel")} / {t("closeLabel")}</label>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <input value={form.jam_buka} onChange={(e) => setForm({ ...form, jam_buka: e.target.value })} placeholder={t("hoursPh")} style={{ width: "50%" }} />
              <input value={form.jam_tutup} onChange={(e) => setForm({ ...form, jam_tutup: e.target.value })} placeholder={t("hoursPh")} style={{ width: "50%" }} />
            </div>
          </div>
        </div>
        <button type="button" className="btn" onClick={add} disabled={saving === "new"}>
          {saving === "new" ? t("adding") : t("addBtn")}
        </button>
      </div>
      {loading && <p>{t("loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("apiDown")}</p>}
      {!loading && !apiDown && rows.length === 0 && <p>{t("empty")}</p>}
      {rows.map((row) => (
        <div className="card" key={row.id} style={{ marginBottom: "1rem" }}>
          <div className="grid grid-3">
            <div className="field">
              <label>{t("nameLabel")}</label>
              <input value={row.nama} onChange={(e) => setRow(row.id, "nama", e.target.value)} />
            </div>
            <div className="field">
              <label>{t("addrLabel")}</label>
              <input value={row.alamat || ""} onChange={(e) => setRow(row.id, "alamat", e.target.value)} />
            </div>
            <div className="field">
              <label>{t("openLabel")} / {t("closeLabel")}</label>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <input value={row.jam_buka || ""} onChange={(e) => setRow(row.id, "jam_buka", e.target.value)} style={{ width: "50%" }} />
                <input value={row.jam_tutup || ""} onChange={(e) => setRow(row.id, "jam_tutup", e.target.value)} style={{ width: "50%" }} />
              </div>
            </div>
          </div>
          <p>
            {t("menusCount").replace("{n}", String((row.menus || []).length))}
            {" · "}
            <label style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
              <input type="checkbox" checked={row.aktif} onChange={(e) => setRow(row.id, "aktif", e.target.checked)} />
              {row.aktif ? t("active") : t("inactive")}
            </label>
            {" · "}
            <Link href="/admin/food/menus">{t("manageMenus")}</Link>
          </p>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="button" className="btn" onClick={() => save(row)} disabled={saving === row.id}>
              {saving === row.id ? t("saving") : t("save")}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => remove(row)} disabled={deleting === row.id}>
              {deleting === row.id ? t("deleting") : t("delete")}
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
