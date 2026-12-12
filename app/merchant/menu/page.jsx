"use client";
import { useMemo, useState } from "react";
import { apiFetch } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, MerchantNav, MerchantGate, OutletPicker, Switch, Msg,
  formatRupiah, isSuspended, uploadPhoto, roleAtLeast, FieldError,
} from "../merchant-shared";
import { validateMenuClient } from "../../lib/tinulung-merchant-ui-logic";

// Menu warung (Batch B T Merchant, 11 Des 2026): daftar menu dari
// GET /merchants/me (merchants[].menus) dikelompokkan kategori,
// saklar Tersedia/Habis cepat (PATCH menus/[id] {tersedia}),
// tambah/ubah (POST/PATCH menus), hapus dengan konfirmasi inline
// (DELETE), foto menu maks 5 MB diunggah setelah simpan ke
// PUT /food/menus/[id]/photo (FormData field "foto", pola unggah
// foto outlet daftar Batch A). SUSPENDED hanya lihat. Batch F:
// STAFF hanya saklar tersedia/habis; tambah/ubah/hapus MANAGER+.
const EMPTY_FORM = { nama: "", harga: "", kategori: "", deskripsi: "", tersedia: true, aktif: true, urutan: "0" };

export default function MerchantMenu() {
  const { tm } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const suspended = isSuspended(m);
  const canManage = m ? roleAtLeast(m, "MANAGER") : false;
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null | "new" | menu
  const [form, setForm] = useState(EMPTY_FORM);
  const [foto, setFoto] = useState(null);
  const [fotoPreview, setFotoPreview] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  const menus = useMemo(() => (Array.isArray(m?.menus) ? m.menus : []), [m]);
  const groups = useMemo(() => {
    const byCat = new Map();
    for (const item of menus) {
      const cat = (item.kategori || "").trim() || tm("mrc.menu.noCategory");
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(item);
    }
    for (const items of byCat.values())
      items.sort((a, b) => (Number(a.urutan) || 0) - (Number(b.urutan) || 0) || String(a.nama).localeCompare(String(b.nama)));
    return [...byCat.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [menus, tm]);
  const categories = useMemo(
    () => [...new Set(menus.map((i) => (i.kategori || "").trim()).filter(Boolean))],
    [menus]
  );

  function openForm(item) {
    setMsg(""); setError(""); setFoto(null); setFotoPreview(""); setFieldErrors({});
    if (item) {
      setEditing(item);
      setForm({
        nama: item.nama || "", harga: String(item.harga ?? ""),
        kategori: item.kategori || "", deskripsi: item.deskripsi || "",
        tersedia: item.tersedia !== false, aktif: item.aktif !== false,
        urutan: String(item.urutan ?? 0),
      });
      setFotoPreview(item.foto_url || "");
    } else {
      setEditing("new");
      setForm(EMPTY_FORM);
    }
  }

  function pickFoto(file) {
    setFoto(file || null);
    setFotoPreview((prev) => {
      if (prev.startsWith("blob:")) URL.revokeObjectURL(prev);
      // Batal/tidak memilih: pratinjau file lama tidak boleh
      // tertinggal — kembali ke foto menu tersimpan (bila ada).
      if (!file) return editing && editing !== "new" ? editing.foto_url || "" : "";
      return URL.createObjectURL(file);
    });
  }

  async function toggleTersedia(item, v) {
    if (busy) return;
    setBusy(`avail-${item.id}`); setMsg(""); setError("");
    const r = await apiFetch(`/merchants/me/menus/${item.id}`, { method: "PATCH", body: { tersedia: v } });
    setBusy("");
    if (r.ok) await state.reload();
    else setError(tm("mrc.menu.availabilityFailed", { error: r.error || `HTTP ${r.status}` }));
  }

  async function submit(e) {
    e.preventDefault();
    if (busy || !m) return;
    // Batas server validateMenuInput (bug sisa C): nama maks 120,
    // harga bulat Rp0–Rp100 jt, kategori maks 60, deskripsi maks
    // 1000, urutan bulat 0–9999 — error menandai fieldnya.
    const codes = validateMenuClient(form);
    if (Object.keys(codes).length > 0) {
      const errs = {};
      if (codes.nama === "required") errs.nama = tm("mrc.bugC.required");
      else if (codes.nama) errs.nama = tm("mrc.bugC.tooLong", { max: 120 });
      if (codes.harga === "required") errs.harga = tm("mrc.bugC.required");
      else if (codes.harga) errs.harga = tm("mrc.bugC.menuPriceInvalid");
      if (codes.kategori) errs.kategori = tm("mrc.bugC.tooLong", { max: 60 });
      if (codes.deskripsi) errs.deskripsi = tm("mrc.bugC.tooLong", { max: 1000 });
      if (codes.urutan) errs.urutan = tm("mrc.bugC.menuOrderInvalid");
      setFieldErrors(errs);
      setError(Object.values(errs)[0]);
      const el = document.getElementById(`mrc-menu-${Object.keys(errs)[0]}`);
      if (el) { el.focus(); el.scrollIntoView({ block: "center", behavior: "smooth" }); }
      return;
    }
    setFieldErrors({});
    const harga = Number(form.harga);
    if (foto && foto.size > 5 * 1024 * 1024) {
      setError(tm("mrc.menu.errPhotoTooBig"));
      return;
    }
    setBusy("save"); setMsg(""); setError("");
    const body = {
      merchant_id: m.id,
      nama: form.nama.trim(),
      harga,
      kategori: form.kategori.trim() || null,
      deskripsi: form.deskripsi.trim() || null,
      tersedia: !!form.tersedia,
      urutan: Number(form.urutan) || 0,
    };
    let menuId = editing !== "new" ? editing.id : null;
    let r;
    if (editing === "new") {
      r = await apiFetch("/merchants/me/menus", { method: "POST", body });
      menuId = r.data?.menu?.id ?? r.data?.id ?? null;
    } else {
      r = await apiFetch(`/merchants/me/menus/${editing.id}`, {
        method: "PATCH", body: { ...body, aktif: !!form.aktif },
      });
    }
    if (!r.ok) {
      setBusy("");
      setError(tm("mrc.common.saveFailed", { error: r.error || `HTTP ${r.status}` }));
      return;
    }
    if (foto && menuId) {
      const up = await uploadPhoto(`/food/menus/${menuId}/photo`, foto, "PUT");
      setBusy("");
      if (!up.ok) {
        setError(tm("mrc.menu.photoFailed", { error: up.error }));
        setEditing(null);
        await state.reload();
        return;
      }
    } else {
      setBusy("");
    }
    setMsg(tm("mrc.menu.saved"));
    setEditing(null);
    await state.reload();
  }

  async function remove(item) {
    if (busy) return;
    setBusy(`del-${item.id}`); setMsg(""); setError("");
    const r = await apiFetch(`/merchants/me/menus/${item.id}`, { method: "DELETE" });
    setBusy("");
    setConfirmDelete(null);
    if (r.ok) {
      setMsg(tm("mrc.menu.deleted"));
      await state.reload();
    } else {
      setError(tm("mrc.common.saveFailed", { error: r.error || `HTTP ${r.status}` }));
    }
  }

  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setFieldErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  };

  return (
    <>
      <h1>{tm("mrc.menu.title")}</h1>
      <p className="lead">{tm("mrc.menu.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="menu" />
            {suspended && <p className="mrc-msg mrc-msg-err">{tm("mrc.common.suspendedNote")}</p>}
            <Msg msg={msg} error={error} />

            {!editing && canManage && (
              <p>
                <button type="button" className="btn" disabled={suspended} onClick={() => openForm(null)}>
                  {tm("mrc.menu.add")}
                </button>
              </p>
            )}

            {editing && canManage && (
              <form onSubmit={submit} className="card" style={{ marginBottom: "1rem" }} noValidate>
                <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.75rem" }}>
                  {editing === "new" ? tm("mrc.menu.formAdd") : tm("mrc.menu.formEdit")}
                </h2>
                <div className="field"><label htmlFor="mrc-menu-nama">{tm("mrc.menu.name")}</label>
                  <input id="mrc-menu-nama" value={form.nama} disabled={suspended} aria-invalid={fieldErrors.nama ? true : undefined} aria-describedby={fieldErrors.nama ? "mrc-menu-nama-error" : undefined} onChange={(e) => set("nama", e.target.value)} placeholder={tm("mrc.menu.namePh")} /><FieldError id="mrc-menu-nama-error" error={fieldErrors.nama} /></div>
                <div className="field"><label htmlFor="mrc-menu-harga">{tm("mrc.menu.price")}</label>
                  <input id="mrc-menu-harga" value={form.harga} disabled={suspended} aria-invalid={fieldErrors.harga ? true : undefined} aria-describedby={fieldErrors.harga ? "mrc-menu-harga-error" : undefined} inputMode="numeric"
                    onChange={(e) => set("harga", e.target.value.replace(/[^0-9]/g, ""))} placeholder={tm("mrc.menu.pricePh")} />
                  {form.harga !== "" && Number(form.harga) >= 0 && <small style={{ color: "#5b6b8c" }}>{formatRupiah(form.harga)}</small>}<FieldError id="mrc-menu-harga-error" error={fieldErrors.harga} /></div>
                <div className="field"><label htmlFor="mrc-menu-kategori">{tm("mrc.menu.category")}</label>
                  <input id="mrc-menu-kategori" value={form.kategori} disabled={suspended} aria-invalid={fieldErrors.kategori ? true : undefined} aria-describedby={fieldErrors.kategori ? "mrc-menu-kategori-error" : undefined} list="mrc-categories"
                    onChange={(e) => set("kategori", e.target.value)} placeholder={tm("mrc.menu.categoryPh")} />
                  <datalist id="mrc-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist><FieldError id="mrc-menu-kategori-error" error={fieldErrors.kategori} /></div>
                <div className="field"><label htmlFor="mrc-menu-deskripsi">{tm("mrc.menu.description")}</label>
                  <textarea id="mrc-menu-deskripsi" value={form.deskripsi} disabled={suspended} aria-invalid={fieldErrors.deskripsi ? true : undefined} aria-describedby={fieldErrors.deskripsi ? "mrc-menu-deskripsi-error" : undefined} rows={3}
                    onChange={(e) => set("deskripsi", e.target.value)} placeholder={tm("mrc.menu.descriptionPh")} /><FieldError id="mrc-menu-deskripsi-error" error={fieldErrors.deskripsi} /></div>
                <div className="field"><label htmlFor="mrc-menu-foto">{tm("mrc.menu.photo")}</label>
                  {fotoPreview && (
                    <img src={fotoPreview} alt={form.nama || tm("mrc.menu.photo")}
                      style={{ display: "block", width: "100%", maxHeight: 220, objectFit: "cover", borderRadius: 16, marginBottom: "0.5rem" }} />
                  )}
                  <input id="mrc-menu-foto" type="file" accept="image/jpeg,image/png,image/webp" disabled={suspended}
                    onChange={(e) => {
                      const picked = e.target.files?.[0] || null;
                      e.target.value = "";
                      pickFoto(picked);
                    }}
                    onCancel={(e) => { e.target.value = ""; pickFoto(null); }} />
                  <small style={{ color: "#5b6b8c" }}>{tm("mrc.menu.photoHint")}</small>
                  {foto && <small>{tm("mrc.menu.photoChosen", { name: foto.name, kb: Math.max(1, Math.round(foto.size / 1024)) })}</small>}</div>
                <div className="field"><label htmlFor="mrc-menu-urutan">{tm("mrc.menu.order")}</label>
                  <input id="mrc-menu-urutan" value={form.urutan} disabled={suspended} aria-invalid={fieldErrors.urutan ? true : undefined} aria-describedby={fieldErrors.urutan ? "mrc-menu-urutan-error" : undefined} inputMode="numeric"
                    onChange={(e) => set("urutan", e.target.value.replace(/[^0-9]/g, ""))} />
                  <small style={{ color: "#5b6b8c" }}>{tm("mrc.menu.orderHint")}</small><FieldError id="mrc-menu-urutan-error" error={fieldErrors.urutan} /></div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.45rem 0" }}>
                  <span style={{ fontWeight: 600 }}>{form.tersedia ? tm("mrc.menu.available") : tm("mrc.menu.soldOut")}</span>
                  <Switch checked={form.tersedia} disabled={suspended} label={tm("mrc.menu.available")}
                    onChange={(v) => set("tersedia", v)} />
                </div>
                {editing !== "new" && (
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.45rem 0" }}>
                    <span style={{ fontWeight: 600 }}>{tm("mrc.menu.active")}</span>
                    <Switch checked={form.aktif} disabled={suspended} label={tm("mrc.menu.active")}
                      onChange={(v) => set("aktif", v)} />
                  </div>
                )}
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem" }}>
                  <button type="submit" className="btn" disabled={suspended || busy === "save"} style={{ flex: 1 }}>
                    {busy === "save" ? tm("mrc.common.saving") : tm("mrc.common.save")}
                  </button>
                  <button type="button" className="btn btn-ghost" disabled={busy === "save"} onClick={() => setEditing(null)}>
                    {tm("mrc.common.cancel")}
                  </button>
                </div>
              </form>
            )}

            {menus.length === 0 && !editing && (
              <div className="card"><p style={{ margin: 0 }}>{tm("mrc.menu.empty")}</p></div>
            )}

            {groups.map(([cat, items]) => (
              <div key={cat} className="card" style={{ marginBottom: "1rem" }}>
                <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.25rem" }}>{cat}</h2>
                {items.map((item) => (
                  <div key={item.id} className="mrc-menu-row">
                    {item.foto_url ? (
                      <img src={item.foto_url} alt={item.nama} className="mrc-menu-thumb" />
                    ) : (
                      <div className="mrc-menu-thumb" aria-hidden="true">{String(item.nama || "?").slice(0, 1).toUpperCase()}</div>
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ margin: 0, fontWeight: 700 }}>
                        {item.nama}
                        {item.aktif === false && (
                          <span style={{ marginLeft: "0.5rem", color: "#9b1c1c", fontSize: "0.82rem", fontWeight: 700 }}>
                            {tm("mrc.menu.inactive")}
                          </span>
                        )}
                      </p>
                      {item.deskripsi && <p style={{ margin: "0.2rem 0 0", color: "#5b6b8c", fontSize: "0.9rem" }}>{item.deskripsi}</p>}
                      <p style={{ margin: "0.2rem 0 0", fontWeight: 800, color: "#274BA7" }}>{formatRupiah(item.harga)}</p>
                      {canManage && (
                      <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem", flexWrap: "wrap" }}>
                        <button type="button" className="btn btn-ghost" disabled={suspended || !!busy}
                          style={{ padding: "0.4rem 0.9rem" }} onClick={() => openForm(item)}>
                          {tm("mrc.menu.edit")}
                        </button>
                        <button type="button" className="btn btn-ghost" disabled={suspended || !!busy}
                          style={{ padding: "0.4rem 0.9rem" }} onClick={() => setConfirmDelete(item)}>
                          {tm("mrc.menu.delete")}
                        </button>
                      </div>
                      )}
                      {confirmDelete?.id === item.id && (
                        <div style={{ marginTop: "0.6rem", background: "#fdeeee", borderRadius: 12, padding: "0.65rem 0.85rem" }}>
                          <p style={{ margin: "0 0 0.5rem" }}>{tm("mrc.menu.deleteConfirm", { name: item.nama })}</p>
                          <div style={{ display: "flex", gap: "0.5rem" }}>
                            <button type="button" className="btn" disabled={!!busy} style={{ padding: "0.45rem 1rem" }}
                              onClick={() => remove(item)}>
                              {busy === `del-${item.id}` ? tm("mrc.common.saving") : tm("mrc.menu.deleteYes")}
                            </button>
                            <button type="button" className="btn btn-ghost" disabled={!!busy} style={{ padding: "0.45rem 1rem" }}
                              onClick={() => setConfirmDelete(null)}>
                              {tm("mrc.common.cancel")}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.3rem" }}>
                      <Switch checked={item.tersedia !== false} disabled={suspended || !!busy}
                        label={`${item.nama}: ${tm("mrc.menu.available")}`}
                        onChange={(v) => toggleTersedia(item, v)} />
                      <span style={{ fontSize: "0.8rem", fontWeight: 700, color: item.tersedia !== false ? "#146c2e" : "#9b1c1c" }}>
                        {item.tersedia !== false ? tm("mrc.menu.available") : tm("mrc.menu.soldOut")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
