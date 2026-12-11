// Admin — kelola menu T-Food per merchant: tambah / ubah / nonaktifkan / hapus.
// Daftar merchant + menu dari GET /api/tinulung/food/merchants (admin
// melihat semua); tambah via POST /api/tinulung/food/menus; ubah/hapus
// via PATCH/DELETE /api/tinulung/food/menus/[id] (sesi ADMIN).
// Kamus lokal id/en di file ini (bukan app/lib/i18n/admin.js).
// Harga = harga jual penuh ke pelanggan; KOMISI MERCHANT = 0 — BELUM
// DIPUTUSKAN Andrea.
"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AdminShell from "../../../components/AdminShell";
import { useLanguage } from "../../../components/LanguageProvider";
import { apiFetch } from "../../../lib/tinulung-api";
import { rupiah } from "../../../lib/fares";

const DICT = {
  id: {
    title: "Menu T-Food",
    lead: "Menu per merchant beserta harganya. Harga yang diisi adalah harga jual ke pelanggan (penuh ke merchant — komisi 0, belum diputuskan).",
    back: "← Kembali ke T-Food",
    merchantLabel: "Merchant",
    noMerchants: "Belum ada merchant — tambah dulu di halaman Merchant.",
    addTitle: "Tambah menu",
    nameLabel: "Nama menu",
    namePh: "cth. Nasi Pecel",
    priceLabel: "Harga (Rp)",
    catLabel: "Kategori",
    catPh: "cth. Makanan berat",
    addBtn: "Tambah menu",
    adding: "Menambah…",
    loading: "Memuat menu…",
    apiDown: "API tidak dapat dihubungi — coba lagi nanti.",
    empty: "Merchant ini belum punya menu.",
    active: "Aktif",
    inactive: "Nonaktif",
    save: "Simpan",
    saving: "Menyimpan…",
    delete: "Hapus",
    deleting: "Menghapus…",
    confirmDelete: "Hapus menu {name}?",
    saved: "Menu tersimpan.",
    saveFailed: "Gagal menyimpan: ",
    deleted: "Menu dihapus.",
    deleteFailed: "Gagal menghapus: ",
    added: "Menu ditambahkan.",
    addFailed: "Gagal menambah: ",
    unavailable: "Layanan tidak tersedia.",
  },
  en: {
    title: "T-Food menus",
    lead: "Menus per merchant with prices. The price entered is the selling price to the customer (full amount to the merchant — commission 0, not yet decided).",
    back: "← Back to T-Food",
    merchantLabel: "Merchant",
    noMerchants: "No merchants yet — add one on the Merchants page first.",
    addTitle: "Add menu",
    nameLabel: "Menu name",
    namePh: "e.g. Nasi Pecel",
    priceLabel: "Price (Rp)",
    catLabel: "Category",
    catPh: "e.g. Main course",
    addBtn: "Add menu",
    adding: "Adding…",
    loading: "Loading menus…",
    apiDown: "API is unreachable — please try again later.",
    empty: "This merchant has no menus yet.",
    active: "Active",
    inactive: "Inactive",
    save: "Save",
    saving: "Saving…",
    delete: "Delete",
    deleting: "Deleting…",
    confirmDelete: "Delete menu {name}?",
    saved: "Menu saved.",
    saveFailed: "Failed to save: ",
    deleted: "Menu deleted.",
    deleteFailed: "Failed to delete: ",
    added: "Menu added.",
    addFailed: "Failed to add: ",
    unavailable: "Service unavailable.",
    manageMerchants: "Manage merchants →",
  },
};

export default function AdminFoodMenus() {
  return (
    <AdminShell>
      {(pin) => <MenusBody pin={pin} />}
    </AdminShell>
  );
}

function MenusBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => (DICT[lang] && DICT[lang][key]) || DICT.id[key] || key;
  const [merchants, setMerchants] = useState([]);
  const [merchantId, setMerchantId] = useState("");
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [form, setForm] = useState({ nama: "", harga: "", kategori: "" });

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/food/merchants", { pin });
    setLoading(false);
    if (r.ok) {
      const list = Array.isArray(r.data?.merchants) ? r.data.merchants : [];
      setMerchants(list);
      setApiDown(false);
      if (!merchantId && list.length > 0) setMerchantId(list[0].id);
    } else setApiDown(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  useEffect(() => { load(); }, [load]);

  const merchant = useMemo(
    () => merchants.find((m) => m.id === merchantId) || null,
    [merchants, merchantId],
  );
  const menus = merchant?.menus || [];

  function setMenu(id, key, value) {
    setMerchants((ms) => ms.map((m) => (m.id === merchantId
      ? { ...m, menus: (m.menus || []).map((x) => (x.id === id ? { ...x, [key]: value } : x)) }
      : m)));
  }

  async function add() {
    if (!merchantId) return;
    if (!form.nama.trim()) { setMsg(t("addFailed") + t("nameLabel")); return; }
    const harga = Number(form.harga);
    if (!Number.isFinite(harga) || harga < 0) { setMsg(t("addFailed") + t("priceLabel")); return; }
    setSaving("new");
    setMsg("");
    const r = await apiFetch("/food/menus", {
      method: "POST", pin,
      body: { merchant_id: merchantId, nama: form.nama.trim(), harga: Math.round(harga), kategori: form.kategori.trim() },
    });
    setSaving(null);
    if (r.ok) {
      setMsg(t("added"));
      setForm({ nama: "", harga: "", kategori: "" });
      load();
    } else {
      setMsg(t("addFailed") + (r.error === "unavailable" ? t("unavailable") : (r.error || "")));
    }
  }

  async function save(menu) {
    setSaving(menu.id);
    setMsg("");
    const r = await apiFetch(`/food/menus/${menu.id}`, {
      method: "PATCH", pin,
      body: { nama: menu.nama, harga: Math.round(Number(menu.harga) || 0), kategori: menu.kategori, aktif: menu.aktif },
    });
    setSaving(null);
    if (r.ok) { setMsg(t("saved")); load(); }
    else setMsg(t("saveFailed") + (r.error === "unavailable" ? t("unavailable") : (r.error || "")));
  }

  async function remove(menu) {
    if (!window.confirm(t("confirmDelete").replace("{name}", menu.nama))) return;
    setDeleting(menu.id);
    setMsg("");
    const r = await apiFetch(`/food/menus/${menu.id}`, { method: "DELETE", pin });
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
      {loading && <p>{t("loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("apiDown")}</p>}
      {!loading && !apiDown && merchants.length === 0 && <p>{t("noMerchants")}</p>}
      {merchants.length > 0 && (
        <>
          <div className="field" style={{ maxWidth: "24rem" }}>
            <label htmlFor="food-merchant">{t("merchantLabel")}</label>
            <select id="food-merchant" value={merchantId} onChange={(e) => setMerchantId(e.target.value)}>
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>{m.nama}{m.aktif ? "" : ` (${t("inactive")})`}</option>
              ))}
            </select>
          </div>
          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3 style={{ marginTop: 0 }}>{t("addTitle")}</h3>
            <div className="grid grid-3">
              <div className="field">
                <label>{t("nameLabel")}</label>
                <input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} placeholder={t("namePh")} />
              </div>
              <div className="field">
                <label>{t("priceLabel")}</label>
                <input type="number" min="0" value={form.harga} onChange={(e) => setForm({ ...form, harga: e.target.value })} inputMode="numeric" />
              </div>
              <div className="field">
                <label>{t("catLabel")}</label>
                <input value={form.kategori} onChange={(e) => setForm({ ...form, kategori: e.target.value })} placeholder={t("catPh")} />
              </div>
            </div>
            <button type="button" className="btn" onClick={add} disabled={saving === "new"}>
              {saving === "new" ? t("adding") : t("addBtn")}
            </button>
          </div>
          {menus.length === 0 && <p>{t("empty")}</p>}
          {menus.map((menu) => (
            <div className="card" key={menu.id} style={{ marginBottom: "1rem" }}>
              <div className="grid grid-3">
                <div className="field">
                  <label>{t("nameLabel")}</label>
                  <input value={menu.nama} onChange={(e) => setMenu(menu.id, "nama", e.target.value)} />
                </div>
                <div className="field">
                  <label>{t("priceLabel")}</label>
                  <input type="number" min="0" value={menu.harga} onChange={(e) => setMenu(menu.id, "harga", e.target.value)} inputMode="numeric" />
                  <small style={{ color: "#5b6b8c" }}>{rupiah(Number(menu.harga) || 0)}</small>
                </div>
                <div className="field">
                  <label>{t("catLabel")}</label>
                  <input value={menu.kategori || ""} onChange={(e) => setMenu(menu.id, "kategori", e.target.value)} />
                </div>
              </div>
              <p>
                <label style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
                  <input type="checkbox" checked={menu.aktif} onChange={(e) => setMenu(menu.id, "aktif", e.target.checked)} />
                  {menu.aktif ? t("active") : t("inactive")}
                </label>
              </p>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <button type="button" className="btn" onClick={() => save(menu)} disabled={saving === menu.id}>
                  {saving === menu.id ? t("saving") : t("save")}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => remove(menu)} disabled={deleting === menu.id}>
                  {deleting === menu.id ? t("deleting") : t("delete")}
                </button>
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
