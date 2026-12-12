"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker, Msg,
  Switch, formatRupiah, roleAtLeast, isSuspended, MerchantLoadError, useLoadSeq,
} from "../merchant-shared";

// Promo mandiri warung (Batch F Fase 2): MANAGER+ outlet terpilih
// membuat/mengubah/mengaktifkan/menonaktifkan/menghapus promo
// diskon persen. Promo terbaik yang memenuhi minimal belanja
// dipakai otomatis untuk pelanggan; diskon ditanggung warung dan
// komisi dihitung dari total setelah diskon. Promo yang sudah
// pernah dipakai hanya dinonaktifkan server (riwayat order utuh).
// STAFF melihat catatan peran (API juga menolak 403).

const EMPTY_FORM = {
  nama: "",
  persen_diskon: "",
  min_belanja: "0",
  maks_diskon: "",
  mulai_at: "",
  selesai_at: "",
  kuota: "",
  aktif: true,
};

// ISO server -> nilai input datetime-local (jam perangkat).
function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatDateTime(iso, lang) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(lang === "en" ? "en-GB" : "id-ID", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export default function MerchantPromo() {
  const { tm, lang } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const canManage = m ? roleAtLeast(m, "MANAGER") : false;
  const suspended = isSuspended(m);
  const merchantId = m?.id || null;
  const [promos, setPromos] = useState(null);
  const [promosTruncated, setPromosTruncated] = useState(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  // Gagal muat dipisah dari error mutasi (bug sisa C): daftar kosong
  // "Belum ada promo" tidak boleh tampil bersamaan error muat.
  const [loadError, setLoadError] = useState("");
  const seq = useLoadSeq();
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const load = useCallback(async () => {
    if (!merchantId || !canManage) {
      setPromos([]);
      setLoadError("");
      return;
    }
    const token = seq.next();
    const r = await apiFetch(
      `/merchants/me/promos?merchant_id=${encodeURIComponent(merchantId)}`,
    );
    if (!seq.isCurrent(token)) return;
    if (r.ok) {
      setPromos(Array.isArray(r.data?.promos) ? r.data.promos : []);
      setPromosTruncated(
        r.data?.truncated ? Number(r.data?.limit) || 100 : null,
      );
      setLoadError("");
    } else {
      setPromos(null);
      setPromosTruncated(null);
      setLoadError(tm("mrc.bugC.promoLoadFailed", { error: r.error || `HTTP ${r.status}` }));
    }
  }, [merchantId, canManage, tm, seq]);
  useEffect(() => { load(); }, [load]);
  // Ganti outlet: form + konfirmasi lama tidak ikut terbawa.
  useEffect(() => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setConfirmDelete(null);
    setPromos(null);
    setLoadError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merchantId]);

  function startEdit(promo) {
    setEditingId(promo.id);
    setForm({
      nama: promo.nama || "",
      persen_diskon: String(promo.persen_diskon ?? ""),
      min_belanja: String(promo.min_belanja ?? 0),
      maks_diskon: promo.maks_diskon == null ? "" : String(promo.maks_diskon),
      mulai_at: toLocalInput(promo.mulai_at),
      selesai_at: toLocalInput(promo.selesai_at),
      kuota: promo.kuota == null ? "" : String(promo.kuota),
      aktif: promo.aktif === true,
    });
    setMsg(""); setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function cancelEdit() {
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  async function submit(e) {
    e.preventDefault();
    if (busy || !merchantId || suspended) return;
    if (!form.nama.trim() || form.persen_diskon === "" || !form.mulai_at || !form.selesai_at) {
      setError(tm("mrc.promo.errRequired"));
      return;
    }
    const body = {
      nama: form.nama.trim(),
      persen_diskon: Number(form.persen_diskon),
      min_belanja: form.min_belanja === "" ? 0 : Number(form.min_belanja),
      maks_diskon: form.maks_diskon === "" ? null : Number(form.maks_diskon),
      mulai_at: new Date(form.mulai_at).toISOString(),
      selesai_at: new Date(form.selesai_at).toISOString(),
      kuota: form.kuota === "" ? null : Number(form.kuota),
      aktif: form.aktif,
    };
    setBusy("save"); setMsg(""); setError("");
    const r = editingId
      ? await apiFetch(`/merchants/me/promos/${editingId}`, { method: "PATCH", body })
      : await apiFetch("/merchants/me/promos", {
          method: "POST",
          body: { merchant_id: merchantId, ...body },
        });
    setBusy("");
    if (r.ok) {
      setMsg(tm(editingId ? "mrc.promo.saved" : "mrc.promo.created"));
      cancelEdit();
      await load();
    } else {
      setError(r.error || `HTTP ${r.status}`);
    }
  }

  async function toggleActive(promo, aktif) {
    if (busy || suspended) return;
    setBusy(`toggle-${promo.id}`); setMsg(""); setError("");
    const r = await apiFetch(`/merchants/me/promos/${promo.id}`, {
      method: "PATCH",
      body: { aktif },
    });
    setBusy("");
    if (r.ok) {
      setMsg(tm("mrc.promo.saved"));
      await load();
    } else {
      setError(r.error || `HTTP ${r.status}`);
      await load();
    }
  }

  async function remove(promo) {
    if (busy || suspended) return;
    setBusy(`delete-${promo.id}`); setMsg(""); setError("");
    const r = await apiFetch(`/merchants/me/promos/${promo.id}`, { method: "DELETE" });
    setBusy("");
    setConfirmDelete(null);
    if (r.ok) {
      setMsg(tm(r.data?.deactivated ? "mrc.promo.deactivated" : "mrc.promo.deleted"));
      if (editingId === promo.id) cancelEdit();
      await load();
    } else {
      setError(r.error || `HTTP ${r.status}`);
    }
  }

  const inputStyle = {
    width: "100%", padding: "0.55rem 0.7rem",
    border: "1.5px solid #c9d9f5", borderRadius: 12,
    background: "#fff", fontWeight: 700,
  };

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.promo.title")} />
      <p className="lead">{tm("mrc.promo.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="promo" />
            <Msg msg={msg} error={error} />
            {suspended && <p className="mrc-msg mrc-msg-err">{tm("mrc.common.suspendedNote")}</p>}
            {!canManage && <p className="mrc-msg mrc-msg-err">{tm("mrc.role.forbidden")}</p>}

            {canManage && (
              <>
                <form onSubmit={submit} className="card" style={{ marginBottom: "1rem" }}>
                  <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.75rem" }}>
                    {tm(editingId ? "mrc.promo.editTitle" : "mrc.promo.createTitle")}
                    {m.nama ? ` · ${m.nama}` : ""}
                  </h2>
                  <div className="field"><label htmlFor="mrc-promo-nama">{tm("mrc.promo.name")}</label>
                    <input id="mrc-promo-nama" disabled={suspended} value={form.nama} maxLength={120}
                      onChange={(e) => set("nama", e.target.value)}
                      placeholder={tm("mrc.promo.namePh")} /></div>
                  <div className="field"><label htmlFor="mrc-promo-persen_diskon">{tm("mrc.promo.percent")}</label>
                    <input id="mrc-promo-persen_diskon" disabled={suspended} value={form.persen_diskon} type="number" min="1" max="90" step="1"
                      inputMode="numeric"
                      onChange={(e) => set("persen_diskon", e.target.value)} />
                    <small style={{ color: "#5b6b8c" }}>{tm("mrc.promo.percentHint")}</small></div>
                  <div className="field"><label htmlFor="mrc-promo-min_belanja">{tm("mrc.promo.minSpend")}</label>
                    <input id="mrc-promo-min_belanja" disabled={suspended} value={form.min_belanja} type="number" min="0" step="1"
                      inputMode="numeric"
                      onChange={(e) => set("min_belanja", e.target.value)} />
                    <small style={{ color: "#5b6b8c" }}>{tm("mrc.promo.minSpendHint")}</small></div>
                  <div className="field"><label htmlFor="mrc-promo-maks_diskon">{tm("mrc.promo.maxDiscount")}</label>
                    <input id="mrc-promo-maks_diskon" disabled={suspended} value={form.maks_diskon} type="number" min="1" step="1"
                      inputMode="numeric"
                      onChange={(e) => set("maks_diskon", e.target.value)} />
                    <small style={{ color: "#5b6b8c" }}>{tm("mrc.promo.maxDiscountHint")}</small></div>
                  <div className="field"><label htmlFor="mrc-promo-mulai_at">{tm("mrc.promo.startsAt")}</label>
                    <input id="mrc-promo-mulai_at" disabled={suspended} value={form.mulai_at} type="datetime-local" style={inputStyle}
                      onChange={(e) => set("mulai_at", e.target.value)} /></div>
                  <div className="field"><label htmlFor="mrc-promo-selesai_at">{tm("mrc.promo.endsAt")}</label>
                    <input id="mrc-promo-selesai_at" disabled={suspended} value={form.selesai_at} type="datetime-local" style={inputStyle}
                      onChange={(e) => set("selesai_at", e.target.value)} />
                    <small style={{ color: "#5b6b8c" }}>{tm("mrc.promo.periodHint")}</small></div>
                  <div className="field"><label htmlFor="mrc-promo-kuota">{tm("mrc.promo.quota")}</label>
                    <input id="mrc-promo-kuota" disabled={suspended} value={form.kuota} type="number" min="1" step="1"
                      inputMode="numeric"
                      onChange={(e) => set("kuota", e.target.value)} />
                    <small style={{ color: "#5b6b8c" }}>{tm("mrc.promo.quotaHint")}</small></div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "0.5rem 0 0.9rem" }}>
                    <span style={{ fontWeight: 700 }}>{tm("mrc.promo.active")}</span>
                    <Switch checked={form.aktif} disabled={suspended} label={tm("mrc.promo.active")}
                      onChange={(v) => set("aktif", v)} />
                  </div>
                  <button type="submit" className="btn" disabled={suspended || busy === "save"} style={{ width: "100%" }}>
                    {busy === "save"
                      ? tm("mrc.common.saving")
                      : tm(editingId ? "mrc.promo.save" : "mrc.promo.create")}
                  </button>
                  {editingId && (
                    <button type="button" className="btn btn-ghost" disabled={!!busy}
                      style={{ width: "100%", marginTop: "0.5rem" }} onClick={cancelEdit}>
                      {tm("mrc.common.cancel")}
                    </button>
                  )}
                </form>

                <div className="card">
                  <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
                    {tm("mrc.promo.listTitle")}
                  </h2>
                  {loadError ? (
                    <MerchantLoadError tm={tm} text={loadError} onRetry={load} />
                  ) : promos === null ? (
                    <p style={{ margin: 0 }}>{tm("mrc.common.loading")}</p>
                  ) : null}
                  {!loadError && promos !== null && promos.length === 0 && (
                    <p style={{ margin: 0, color: "#5b6b8c" }}>{tm("mrc.promo.empty")}</p>
                  )}
                  {promosTruncated != null && (
                    <p className="mrc-load-more-note">
                      {tm("mrc.bugA.promoTruncated", { limit: promosTruncated })}
                    </p>
                  )}
                  {(promos || []).map((promo) => (
                    <div key={promo.id} className="mrc-promo-row">
                      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
                        <p style={{ margin: 0, fontWeight: 800, flex: 1, minWidth: 0 }}>{promo.nama}</p>
                        <span className={`mrc-promo-status${promo.status_promo === "BERJALAN" ? "" : " mrc-promo-status-off"}`}>
                          {tm(`mrc.promo.status.${promo.status_promo}`)}
                        </span>
                        <Switch
                          checked={promo.aktif === true}
                          disabled={suspended || !!busy}
                          label={`${tm("mrc.promo.active")} ${promo.nama}`}
                          onChange={(v) => toggleActive(promo, v)}
                        />
                      </div>
                      <p style={{ margin: "0.3rem 0 0", color: "#41619e", fontWeight: 700 }}>
                        {tm("mrc.promo.terms", {
                          percent: promo.persen_diskon,
                          min: formatRupiah(promo.min_belanja),
                          max: promo.maks_diskon == null
                            ? tm("mrc.promo.noMax")
                            : formatRupiah(promo.maks_diskon),
                        })}
                      </p>
                      <p style={{ margin: "0.2rem 0 0", color: "#5b6b8c", fontSize: "0.88rem" }}>
                        {tm("mrc.promo.period", {
                          start: formatDateTime(promo.mulai_at, lang),
                          end: formatDateTime(promo.selesai_at, lang),
                        })}
                        {" · "}
                        {promo.kuota == null
                          ? tm("mrc.promo.quotaUnlimited", { used: promo.kuota_terpakai })
                          : tm("mrc.promo.quotaUsed", {
                              used: promo.kuota_terpakai,
                              quota: promo.kuota,
                            })}
                      </p>
                      <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.55rem" }}>
                        <button type="button" className="btn btn-ghost" disabled={suspended || !!busy}
                          style={{ padding: "0.4rem 0.9rem" }} onClick={() => startEdit(promo)}>
                          {tm("mrc.promo.edit")}
                        </button>
                        <button type="button" className="btn btn-ghost" disabled={suspended || !!busy}
                          style={{ padding: "0.4rem 0.9rem" }} onClick={() => setConfirmDelete(promo)}>
                          {tm("mrc.promo.delete")}
                        </button>
                      </div>
                      {confirmDelete?.id === promo.id && (
                        <div style={{ marginTop: "0.6rem", background: "#fdeeee", borderRadius: 12, padding: "0.65rem 0.85rem" }}>
                          <p style={{ margin: "0 0 0.5rem" }}>
                            {tm("mrc.promo.deleteConfirm", { name: promo.nama })}
                          </p>
                          <div style={{ display: "flex", gap: "0.5rem" }}>
                            <button type="button" className="btn" disabled={suspended || !!busy}
                              style={{ padding: "0.45rem 1rem" }} onClick={() => remove(promo)}>
                              {busy === `delete-${promo.id}` ? tm("mrc.common.saving") : tm("mrc.promo.deleteYes")}
                            </button>
                            <button type="button" className="btn btn-ghost" disabled={!!busy}
                              style={{ padding: "0.45rem 1rem" }} onClick={() => setConfirmDelete(null)}>
                              {tm("mrc.common.cancel")}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
