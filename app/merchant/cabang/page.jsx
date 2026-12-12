"use client";
import { useState } from "react";
import Link from "next/link";
import {
  useTm, useMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker, Msg,
  accessRole, postMultipart,
} from "../merchant-shared";

// Cabang warung (Batch F Fase 1): pemilik menambah outlet cabang
// dari warung yang sudah APPROVED. Cabang berstatus PENDING sampai
// diverifikasi admin (antrean yang sama), lalu punya menu/jam/
// saldo/pencairan sendiri. Rekening + jam bisa disalin dari outlet
// induk. Khusus OWNER — MANAGER/STAFF melihat catatan peran (API
// juga menolak 403).
export default function MerchantCabang() {
  const { tm } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const owned = state.merchants.filter((x) => accessRole(x) === "OWNER");
  const approvedOwned = owned.filter(
    (x) => String(x.status || "").toUpperCase() === "APPROVED",
  );
  const isOwner = m ? accessRole(m) === "OWNER" : false;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    parent_merchant_id: "",
    nama: "",
    alamat: "",
    telepon: "",
    latitude: "",
    longitude: "",
    copy_bank: true,
    bank_name: "",
    account_number: "",
    account_holder: "",
    copy_hours: true,
  });
  const [foto, setFoto] = useState(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const parentId = form.parent_merchant_id || approvedOwned[0]?.id || "";

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!form.nama.trim() || !form.alamat.trim()) {
      setError(tm("mrc.branch.errRequired"));
      return;
    }
    if (foto && foto.size > 5 * 1024 * 1024) {
      setError(tm("mrc.register.errPhotoTooBig"));
      return;
    }
    setBusy(true); setMsg(""); setError("");
    const r = await postMultipart(
      "/merchants/me/branches",
      {
        parent_merchant_id: parentId,
        nama: form.nama.trim(),
        alamat: form.alamat.trim(),
        telepon: form.telepon.trim(),
        latitude: form.latitude.trim(),
        longitude: form.longitude.trim(),
        copy_bank: form.copy_bank ? "true" : "false",
        bank_name: form.copy_bank ? "" : form.bank_name.trim(),
        account_number: form.copy_bank ? "" : form.account_number.trim(),
        account_holder: form.copy_bank ? "" : form.account_holder.trim(),
        copy_hours: form.copy_hours ? "true" : "false",
      },
      foto ? { key: "foto", file: foto } : null,
    );
    setBusy(false);
    if (r.ok) {
      setMsg(r.data?.message || tm("mrc.branch.done"));
      setForm((f) => ({ ...f, nama: "", alamat: "", telepon: "", latitude: "", longitude: "" }));
      setFoto(null);
      await state.reload();
    } else {
      setError(tm("mrc.common.saveFailed", { error: r.error || `HTTP ${r.status}` }));
    }
  }

  const statusLabel = (x) => {
    const st = String(x.status || "").toUpperCase();
    return st === "PENDING" ? tm("mrc.dash.status.pending")
      : st === "APPROVED" ? tm("mrc.dash.status.approved")
      : st === "REJECTED" ? tm("mrc.dash.status.rejected")
      : st === "SUSPENDED" ? tm("mrc.dash.status.suspended")
      : st;
  };

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.branch.title")} />
      <p className="lead">{tm("mrc.branch.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="cabang" />
            <Msg msg={msg} error={error} />
            {!isOwner && <p className="mrc-msg mrc-msg-err">{tm("mrc.role.forbidden")}</p>}

            <div className="card" style={{ marginBottom: "1rem" }}>
              <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
                {tm("mrc.branch.yours")}
              </h2>
              {owned.map((x) => (
                <div key={x.id} className="mrc-staff-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ margin: 0, fontWeight: 700 }}>{x.nama}</p>
                    <p style={{ margin: "0.15rem 0 0", color: "#5b6b8c", fontSize: "0.88rem" }}>
                      {x.parent_merchant_id ? tm("mrc.branch.branchOf") : tm("mrc.branch.main")}
                      {" · "}{statusLabel(x)}
                    </p>
                  </div>
                  <Link href={`/merchant/dashboard?m=${encodeURIComponent(x.id)}`} style={{ fontWeight: 700 }}>
                    {tm("mrc.branch.open")} →
                  </Link>
                </div>
              ))}
            </div>

            {isOwner && approvedOwned.length === 0 && (
              <p className="mrc-msg mrc-msg-err">{tm("mrc.branch.notApproved")}</p>
            )}

            {isOwner && approvedOwned.length > 0 && (
              <form onSubmit={submit} className="card">
                <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.75rem" }}>
                  {tm("mrc.branch.addTitle")}
                </h2>
                <div className="field">
                  <label>{tm("mrc.branch.parent")}</label>
                  <select
                    value={parentId}
                    onChange={(e) => set("parent_merchant_id", e.target.value)}
                    style={{ width: "100%", padding: "0.55rem 0.7rem", border: "1.5px solid #c9d9f5", borderRadius: 12, background: "#fff", fontWeight: 700 }}
                  >
                    {approvedOwned.map((x) => (
                      <option key={x.id} value={x.id}>{x.nama}</option>
                    ))}
                  </select>
                </div>
                <div className="field"><label>{tm("mrc.register.shopName")}</label>
                  <input value={form.nama} onChange={(e) => set("nama", e.target.value)} placeholder={tm("mrc.register.shopNamePh")} /></div>
                <div className="field"><label>{tm("mrc.register.shopAddress")}</label>
                  <textarea value={form.alamat} rows={3} onChange={(e) => set("alamat", e.target.value)} placeholder={tm("mrc.register.shopAddressPh")} /></div>
                <div className="field"><label>{tm("mrc.register.shopPhone")}</label>
                  <input value={form.telepon} inputMode="tel" onChange={(e) => set("telepon", e.target.value)} placeholder={tm("mrc.register.shopPhonePh")} /></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div className="field"><label>{tm("mrc.profile.latitude")}</label>
                    <input value={form.latitude} inputMode="decimal" onChange={(e) => set("latitude", e.target.value)} placeholder="-7.6298" /></div>
                  <div className="field"><label>{tm("mrc.profile.longitude")}</label>
                    <input value={form.longitude} inputMode="decimal" onChange={(e) => set("longitude", e.target.value)} placeholder="111.5239" /></div>
                </div>
                <div className="field"><label>{tm("mrc.branch.photo")}</label>
                  <input type="file" accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const picked = e.target.files?.[0] || null;
                      e.target.value = "";
                      setFoto(picked);
                    }}
                    onCancel={(e) => { e.target.value = ""; setFoto(null); }} />
                  <small style={{ color: "#5b6b8c" }}>{tm("mrc.profile.photoHint")}</small></div>

                <label className="mrc-check-row">
                  <input type="checkbox" checked={form.copy_bank}
                    onChange={(e) => set("copy_bank", e.target.checked)} />
                  {tm("mrc.branch.copyBank")}
                </label>
                {!form.copy_bank && (
                  <>
                    <div className="field"><label>{tm("mrc.register.bankName")}</label>
                      <input value={form.bank_name} onChange={(e) => set("bank_name", e.target.value)} placeholder={tm("mrc.register.bankNamePh")} /></div>
                    <div className="field"><label>{tm("mrc.register.accountNumber")}</label>
                      <input value={form.account_number} inputMode="numeric" onChange={(e) => set("account_number", e.target.value)} autoComplete="off" /></div>
                    <div className="field"><label>{tm("mrc.register.accountHolder")}</label>
                      <input value={form.account_holder} onChange={(e) => set("account_holder", e.target.value)} placeholder={tm("mrc.register.accountHolderPh")} /></div>
                  </>
                )}
                <label className="mrc-check-row">
                  <input type="checkbox" checked={form.copy_hours}
                    onChange={(e) => set("copy_hours", e.target.checked)} />
                  {tm("mrc.branch.copyHours")}
                </label>

                <button type="submit" className="btn" disabled={busy} style={{ width: "100%", marginTop: "0.75rem" }}>
                  {busy ? tm("mrc.common.saving") : tm("mrc.branch.submit")}
                </button>
              </form>
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
