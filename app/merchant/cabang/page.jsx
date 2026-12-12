"use client";
import { useState } from "react";
import Link from "next/link";
import {
  useTm, useMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker, Msg,
  accessRole, postMultipart, BankSelect, FieldError,
} from "../merchant-shared";
import {
  isValidShopPhone, isValidAccountNumber, isValidBankName,
  accountHolderMatchesKtp, accountDigits,
} from "../../lib/tinulung-merchant-ui-logic";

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
  const [fieldErrors, setFieldErrors] = useState({});
  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setFieldErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  };
  const parentId = form.parent_merchant_id || approvedOwned[0]?.id || "";

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    // Validasi klien selaras validateBranchInput server (bug sisa
    // C), error per field; rekening manual juga dicek nama vs KTP
    // pemilik seperti pendaftaran.
    const errs = {};
    if (!form.nama.trim()) errs.nama = tm("mrc.bugC.required");
    else if (form.nama.trim().length > 120) errs.nama = tm("mrc.bugC.tooLong", { max: 120 });
    if (!form.alamat.trim()) errs.alamat = tm("mrc.bugC.required");
    else if (form.alamat.trim().length > 500) errs.alamat = tm("mrc.bugC.tooLong", { max: 500 });
    if (form.telepon.trim() && !isValidShopPhone(form.telepon)) {
      errs.telepon = tm("mrc.bugC.shopPhoneInvalid");
    }
    const latEmpty = !form.latitude.trim();
    const lonEmpty = !form.longitude.trim();
    const lat = Number(form.latitude);
    const lon = Number(form.longitude);
    if (latEmpty !== lonEmpty ||
        (!latEmpty && (!Number.isFinite(lat) || !Number.isFinite(lon) ||
          lat < -90 || lat > 90 || lon < -180 || lon > 180))) {
      errs.latitude = tm("mrc.profile.errCoords");
      errs.longitude = tm("mrc.profile.errCoords");
    }
    if (!form.copy_bank) {
      if (!form.bank_name.trim() || !isValidBankName(form.bank_name)) {
        errs.bank_name = tm("mrc.bugC.bankInvalid");
      }
      if (!form.account_number.trim()) errs.account_number = tm("mrc.bugC.required");
      else if (!isValidAccountNumber(form.account_number)) {
        errs.account_number = tm("mrc.bugC.accountInvalid");
      }
      if (!form.account_holder.trim()) errs.account_holder = tm("mrc.bugC.required");
      else if (form.account_holder.trim().length > 100) {
        errs.account_holder = tm("mrc.bugC.tooLong", { max: 100 });
      } else if (m?.owner_name && !accountHolderMatchesKtp(m.owner_name, form.account_holder)) {
        errs.account_holder = tm("mrc.bugC.ktpMismatch");
      }
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setError(Object.values(errs)[0]);
      const first = Object.keys(errs)[0];
      const el = document.getElementById(`mrc-cabang-${first}`) ||
        document.getElementById(`mrc-cabang-${first}-other`);
      if (el) { el.focus(); el.scrollIntoView({ block: "center", behavior: "smooth" }); }
      return;
    }
    setFieldErrors({});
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
        account_number: form.copy_bank ? "" : (accountDigits(form.account_number) || form.account_number.trim()),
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
              <form onSubmit={submit} className="card" noValidate>
                <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.75rem" }}>
                  {tm("mrc.branch.addTitle")}
                </h2>
                <div className="field">
                  <label htmlFor="mrc-cabang-parent">{tm("mrc.branch.parent")}</label>
                  <select
                    id="mrc-cabang-parent"
                    value={parentId}
                    onChange={(e) => set("parent_merchant_id", e.target.value)}
                    style={{ width: "100%", padding: "0.55rem 0.7rem", border: "1.5px solid #c9d9f5", borderRadius: 12, background: "#fff", fontWeight: 700 }}
                  >
                    {approvedOwned.map((x) => (
                      <option key={x.id} value={x.id}>{x.nama}</option>
                    ))}
                  </select>
                </div>
                <div className="field"><label htmlFor="mrc-cabang-nama">{tm("mrc.register.shopName")}</label>
                  <input id="mrc-cabang-nama" value={form.nama} aria-invalid={fieldErrors.nama ? true : undefined} aria-describedby={fieldErrors.nama ? "mrc-cabang-nama-error" : undefined} onChange={(e) => set("nama", e.target.value)} placeholder={tm("mrc.register.shopNamePh")} /><FieldError id="mrc-cabang-nama-error" error={fieldErrors.nama} /></div>
                <div className="field"><label htmlFor="mrc-cabang-alamat">{tm("mrc.register.shopAddress")}</label>
                  <textarea id="mrc-cabang-alamat" value={form.alamat} aria-invalid={fieldErrors.alamat ? true : undefined} aria-describedby={fieldErrors.alamat ? "mrc-cabang-alamat-error" : undefined} rows={3} onChange={(e) => set("alamat", e.target.value)} placeholder={tm("mrc.register.shopAddressPh")} /><FieldError id="mrc-cabang-alamat-error" error={fieldErrors.alamat} /></div>
                <div className="field"><label htmlFor="mrc-cabang-telepon">{tm("mrc.register.shopPhone")}</label>
                  <input id="mrc-cabang-telepon" value={form.telepon} aria-invalid={fieldErrors.telepon ? true : undefined} aria-describedby={fieldErrors.telepon ? "mrc-cabang-telepon-error" : undefined} inputMode="tel" onChange={(e) => set("telepon", e.target.value)} placeholder={tm("mrc.register.shopPhonePh")} /><FieldError id="mrc-cabang-telepon-error" error={fieldErrors.telepon} /></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div className="field"><label htmlFor="mrc-cabang-latitude">{tm("mrc.profile.latitude")}</label>
                    <input id="mrc-cabang-latitude" value={form.latitude} aria-invalid={fieldErrors.latitude ? true : undefined} aria-describedby={fieldErrors.latitude ? "mrc-cabang-latitude-error" : undefined} inputMode="decimal" onChange={(e) => set("latitude", e.target.value)} placeholder="-7.6298" /><FieldError id="mrc-cabang-latitude-error" error={fieldErrors.latitude} /></div>
                  <div className="field"><label htmlFor="mrc-cabang-longitude">{tm("mrc.profile.longitude")}</label>
                    <input id="mrc-cabang-longitude" value={form.longitude} aria-invalid={fieldErrors.longitude ? true : undefined} aria-describedby={fieldErrors.longitude ? "mrc-cabang-longitude-error" : undefined} inputMode="decimal" onChange={(e) => set("longitude", e.target.value)} placeholder="111.5239" /><FieldError id="mrc-cabang-longitude-error" error={fieldErrors.longitude} /></div>
                </div>
                <div className="field"><label htmlFor="mrc-cabang-foto">{tm("mrc.branch.photo")}</label>
                  <input id="mrc-cabang-foto" type="file" accept="image/jpeg,image/png,image/webp"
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
                    <div className="field"><label htmlFor="mrc-cabang-bank_name">{tm("mrc.register.bankName")}</label>
                      <BankSelect tm={tm} id="mrc-cabang-bank_name" value={form.bank_name} error={fieldErrors.bank_name} onChange={(v) => set("bank_name", v)} /></div>
                    <div className="field"><label htmlFor="mrc-cabang-account_number">{tm("mrc.register.accountNumber")}</label>
                      <input id="mrc-cabang-account_number" value={form.account_number} aria-invalid={fieldErrors.account_number ? true : undefined} aria-describedby={fieldErrors.account_number ? "mrc-cabang-account_number-error" : undefined} inputMode="numeric" onChange={(e) => set("account_number", e.target.value.replace(/[^\d\s-]/g, ""))} autoComplete="off" /><FieldError id="mrc-cabang-account_number-error" error={fieldErrors.account_number} /></div>
                    <div className="field"><label htmlFor="mrc-cabang-account_holder">{tm("mrc.register.accountHolder")}</label>
                      <input id="mrc-cabang-account_holder" value={form.account_holder} aria-invalid={fieldErrors.account_holder ? true : undefined} aria-describedby={fieldErrors.account_holder ? "mrc-cabang-account_holder-error" : undefined} onChange={(e) => set("account_holder", e.target.value)} placeholder={tm("mrc.register.accountHolderPh")} /><FieldError id="mrc-cabang-account_holder-error" error={fieldErrors.account_holder} /></div>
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
