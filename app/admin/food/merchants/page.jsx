// Admin — kelola merchant T-Food: tambah / ubah / nonaktifkan / hapus.
// GET + POST /api/tinulung/food/merchants, PATCH/DELETE
// /api/tinulung/food/merchants/[id] (sesi ADMIN, requireAdmin).
// Menghapus merchant ikut menghapus semua menunya (CASCADE).
// Kamus lokal id/en di file ini (bukan app/lib/i18n/admin.js).
// KOMISI MERCHANT = 10% (keputusan Andrea 11 Des 2026, Batch A).
// Batch B: admin menerima jam_operasional, tutup_sementara_sampai,
// dan status_efektif {buka, alasan} — ditampilkan apa adanya di
// kartu merchant; form lama (jam_buka/jam_tutup teks) tetap jalan.
"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AdminShell from "../../../components/AdminShell";
import { useLanguage } from "../../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../../lib/tinulung-api";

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
    statusNow: "Status sekarang",
    statusOpen: "Buka",
    statusClosed: "Tutup",
    hoursLabel: "Jam operasional",
    hoursUnset: "belum diatur",
    hoursEveryDay: "Setiap hari {range}",
    hoursClosedDay: "libur",
    hours24: "24 jam",
    tempClosedUntil: "Tutup sementara sampai {time}",
    reason: {
      di_luar_jam: "di luar jam operasional",
      luar_jam: "di luar jam operasional",
      tutup_sementara: "tutup sementara",
      nonaktif: "merchant nonaktif",
      merchant_nonaktif: "merchant nonaktif",
      tutup_manual: "ditutup manual oleh merchant",
      is_open_false: "ditutup manual oleh merchant",
      hari_libur: "libur hari ini",
      libur: "libur hari ini",
      belum_lengkap: "syarat aktivasi belum lengkap",
      aktivasi_belum_lengkap: "syarat aktivasi belum lengkap",
      belum_disetujui: "belum disetujui",
      status_belum_disetujui: "belum disetujui",
      saklar_tutup: "saklar buka dimatikan merchant",
      suspended: "merchant ditangguhkan",
      tidak_aktif: "merchant nonaktif",
    },
    days: { senin: "Sen", selasa: "Sel", rabu: "Rab", kamis: "Kam", jumat: "Jum", sabtu: "Sab", minggu: "Min", mon: "Sen", tue: "Sel", wed: "Rab", thu: "Kam", fri: "Jum", sat: "Sab", sun: "Min" },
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
    statusNow: "Current status",
    statusOpen: "Open",
    statusClosed: "Closed",
    hoursLabel: "Operating hours",
    hoursUnset: "not set yet",
    hoursEveryDay: "Every day {range}",
    hoursClosedDay: "closed",
    hours24: "24 hours",
    tempClosedUntil: "Temporarily closed until {time}",
    reason: {
      di_luar_jam: "outside operating hours",
      luar_jam: "outside operating hours",
      tutup_sementara: "temporarily closed",
      nonaktif: "merchant inactive",
      merchant_nonaktif: "merchant inactive",
      tutup_manual: "closed manually by the merchant",
      is_open_false: "closed manually by the merchant",
      hari_libur: "closed today",
      libur: "closed today",
      belum_lengkap: "activation requirements incomplete",
      aktivasi_belum_lengkap: "activation requirements incomplete",
      belum_disetujui: "not approved yet",
      status_belum_disetujui: "not approved yet",
      saklar_tutup: "open switch turned off by the merchant",
      suspended: "merchant suspended",
      tidak_aktif: "merchant inactive",
    },
    days: { senin: "Mon", selasa: "Tue", rabu: "Wed", kamis: "Thu", jumat: "Fri", sabtu: "Sat", minggu: "Sun", mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" },
  },
};

// Ringkasan jam_operasional (Batch B). Bentuk backend
// (app/lib/tinulung-merchant-hours.js): {"1".."7": {buka,tutup}|null},
// kunci hari ISO 1=Senin..7=Minggu, null = libur, buka==tutup =
// 24 jam. Formatter ini juga menerima bentuk wajar lain:
// string bebas; objek per hari {senin:{buka,tutup}, ...} /
// {senin:["08:00","21:00"]} / {senin:"08:00-21:00"} / hari libur
// sebagai null / {libur:true}; atau array [{hari,buka,tutup}].
// Bentuk tak dikenal ditampilkan apa adanya (JSON ringkas), tidak
// disembunyikan. Mengembalikan null bila kosong/belum diatur.
const DAY_ORDER = ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu", "minggu"];
const DAY_ALIASES = { mon: "senin", monday: "senin", tue: "selasa", tues: "selasa", tuesday: "selasa", wed: "rabu", wednesday: "rabu", thu: "kamis", thur: "kamis", thursday: "kamis", fri: "jumat", friday: "jumat", sat: "sabtu", saturday: "sabtu", sun: "minggu", sunday: "minggu", "0": "minggu", "1": "senin", "2": "selasa", "3": "rabu", "4": "kamis", "5": "jumat", "6": "sabtu", "7": "minggu" };

function dayRange(value, dict) {
  if (value == null || value === false) return dict.hoursClosedDay;
  if (typeof value === "string") return value.trim() ? value.trim().replace(/\s*-\s*/, "–") : dict.hoursClosedDay;
  if (Array.isArray(value)) {
    const [open, close] = value;
    return open && close ? `${open}–${close}` : dict.hoursClosedDay;
  }
  if (typeof value === "object") {
    if (value.libur === true || value.tutup_hari === true || value.closed === true || value.buka_hari === false) return dict.hoursClosedDay;
    const open = value.buka ?? value.open ?? value.jam_buka;
    const close = value.tutup ?? value.close ?? value.jam_tutup;
    if (open && close) return open === close ? dict.hours24 : `${open}–${close}`;
    if (open) return String(open);
    return dict.hoursClosedDay;
  }
  return String(value);
}

function formatJamOperasional(value, dict) {
  if (value == null || value === "") return null;
  if (typeof value === "string") return value.trim() || null;
  const entries = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!item || typeof item !== "object") continue;
      const rawDay = String(item.hari ?? item.day ?? "").toLowerCase().trim();
      const day = DAY_ORDER.includes(rawDay) ? rawDay : DAY_ALIASES[rawDay];
      if (day) entries.push({ day, range: dayRange(item, dict) });
    }
  } else if (typeof value === "object") {
    for (const [rawKey, v] of Object.entries(value)) {
      const rawDay = rawKey.toLowerCase().trim();
      const day = DAY_ORDER.includes(rawDay) ? rawDay : DAY_ALIASES[rawDay];
      if (day) entries.push({ day, range: dayRange(v, dict) });
    }
  }
  if (entries.length === 0) {
    const raw = JSON.stringify(value);
    return raw && raw !== "{}" && raw !== "[]" ? raw.slice(0, 160) : null;
  }
  entries.sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day));
  const ranges = new Set(entries.map((e) => e.range));
  if (entries.length === 7 && ranges.size === 1 && entries[0].range !== dict.hoursClosedDay) {
    return dict.hoursEveryDay.replace("{range}", entries[0].range);
  }
  return entries.map((e) => `${dict.days[e.day] || e.day} ${e.range}`).join(" · ");
}

// Alasan status_efektif: kode dikenal diterjemahkan, teks/kode lain
// ditampilkan apa adanya (garis bawah jadi spasi).
function alasanLabel(alasan, dict) {
  if (!alasan || typeof alasan !== "string") return "";
  const key = alasan.toLowerCase().trim().replace(/[\s-]+/g, "_");
  return dict.reason[key] || alasan.replace(/_/g, " ");
}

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
  const dict = DICT[lang] || DICT.id;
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
          {(row.foto_url || row.status_efektif || "jam_operasional" in row || row.tutup_sementara_sampai) && (
            <div style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem", marginTop: "0.25rem" }}>
              {row.foto_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={row.foto_url} alt={row.nama} loading="lazy" style={{ width: "3.5rem", height: "3.5rem", borderRadius: "0.75rem", objectFit: "cover", flexShrink: 0 }} />
              )}
              <div style={{ minWidth: 0 }}>
                {row.status_efektif && (
                  <p style={{ margin: "0 0 0.25rem" }}>
                    {t("statusNow")}:{" "}
                    <strong style={{ color: row.status_efektif.buka ? "#15803d" : "#b91c1c" }}>
                      {row.status_efektif.buka ? t("statusOpen") : t("statusClosed")}
                    </strong>
                    {!row.status_efektif.buka && alasanLabel(row.status_efektif.alasan, dict)
                      ? ` — ${alasanLabel(row.status_efektif.alasan, dict)}`
                      : ""}
                  </p>
                )}
                {"jam_operasional" in row && (
                  <p style={{ margin: "0 0 0.25rem", color: "#5b6b8c" }}>
                    {t("hoursLabel")}: {formatJamOperasional(row.jam_operasional, dict) || t("hoursUnset")}
                  </p>
                )}
                {row.tutup_sementara_sampai && (
                  <p style={{ margin: 0, color: "#b45309" }}>
                    {t("tempClosedUntil").replace("{time}", formatDateTime(row.tutup_sementara_sampai, lang))}
                  </p>
                )}
              </div>
            </div>
          )}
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
