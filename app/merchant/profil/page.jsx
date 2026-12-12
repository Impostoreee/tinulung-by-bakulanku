"use client";
import { useEffect, useState } from "react";
import TomTomMap from "../../components/TomTomMap";
import {
  useTm, useMerchant, patchMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker, Msg,
  isSuspended, uploadPhoto, roleAtLeast, accessRole, useSyncGuard, PhotoUploadField,
  BankSelect, FieldError,
} from "../merchant-shared";
import {
  isValidShopPhone, isValidAccountNumber, isValidBankName,
  accountHolderMatchesKtp, accountDigits,
} from "../../lib/tinulung-merchant-ui-logic";

// Profil warung (Batch B T Merchant, 11 Des 2026): nama/alamat/
// telepon, foto outlet (pratinjau + unggah), titik lokasi lewat
// pemilih peta TomTom yang sudah ada (TomTomMap pickMode, pola
// app/dashboard/alamat) + lokasi perangkat + koordinat manual, dan
// rekening pencairan (nomor tersamar dari server — field nomor
// dikosongkan, hanya dikirim bila diisi untuk mengganti).
// Simpan: PATCH /merchants/me. Foto outlet: PUT FormData
// (merchant_id + foto) ke /merchants/me/photo (Batch B).
// SUSPENDED hanya lihat. Batch F: profil MANAGER+; bagian rekening
// hanya OWNER (MANAGER tidak mengirim field rekening sama sekali,
// API menolaknya 403); STAFF melihat catatan peran.
export default function MerchantProfil() {
  const { tm } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const suspended = isSuspended(m);
  const isOwner = m ? accessRole(m) === "OWNER" : false;
  const canManage = m ? roleAtLeast(m, "MANAGER") : false;
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  // Outlet pemilik isi form saat ini (bug A1 audit 12 Des 2026):
  // ganti outlet WAJIB mengisi ulang form dari outlet baru — data
  // (termasuk rekening) outlet lama tidak boleh tersimpan ke outlet
  // baru. Reload outlet yang sama tidak menimpa ketikan.
  const [formForId, setFormForId] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [foto, setFoto] = useState(null);
  // Step-up ganti rekening (bug 7): kata sandi pemilik saat ini,
  // hanya dikirim bila rekening benar-benar berubah.
  const [bankPassword, setBankPassword] = useState("");
  const [fotoPreview, setFotoPreview] = useState("");
  const guard = useSyncGuard();

  useEffect(() => {
    if (m && String(formForId) !== String(m.id)) {
      setForm({
        nama: m.nama || "", alamat: m.alamat || "", telepon: m.telepon || "",
        latitude: m.latitude ?? "", longitude: m.longitude ?? "",
        bank_name: m.bank_name || "", account_holder: m.account_holder || "",
        account_number: "",
      });
      setFoto(null);
      setBankPassword("");
      setFotoPreview(m.foto_url || "");
      setMsg(""); setError("");
      setFormForId(m.id);
    }
  }, [m, formForId]);
  const formReady = !!m && !!form && String(formForId) === String(m.id);
  // Bug sisa C: STAFF (!canManage) hanya lihat — semua input
  // disabled, sama seperti outlet SUSPENDED (sebelumnya STAFF bisa
  // mengetik di form yang tombol simpannya mati).
  const readOnly = suspended || !canManage;

  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setFieldErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  };
  const lat = form ? Number(form.latitude) : NaN;
  const lon = form ? Number(form.longitude) : NaN;
  const hasCoords = form && form.latitude !== "" && form.longitude !== "" &&
    Number.isFinite(lat) && Number.isFinite(lon);

  function useDeviceLocation() {
    if (!navigator.geolocation) {
      setError(tm("mrc.profile.locationFailed"));
      return;
    }
    setBusy("geo"); setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy("");
        setForm((f) => ({
          ...f,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
      },
      () => { setBusy(""); setError(tm("mrc.profile.locationFailed")); },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  async function uploadFoto() {
    if (!foto || !m || busy || !formReady || !guard.tryLock()) return;
    if (foto.size > 5 * 1024 * 1024) {
      setError(tm("mrc.register.errPhotoTooBig"));
      return;
    }
    setBusy("foto"); setMsg(""); setError("");
    try {
      const r = await uploadPhoto(`/merchants/me/photo`, foto, "PUT", { merchant_id: m.id });
      if (r.ok) {
        setMsg(tm("mrc.profile.photoDone"));
        setFoto(null);
        await state.reload();
      } else {
        setError(tm("mrc.profile.photoFailed", { error: r.error }));
      }
    } finally {
      setBusy("");
      guard.unlock();
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (!m || !form || busy || !formReady || readOnly) return;
    // Validasi klien selaras server (bug sisa C), error per field.
    const errs = {};
    if (!form.nama.trim()) errs.nama = tm("mrc.bugC.required");
    else if (form.nama.trim().length > 120) errs.nama = tm("mrc.bugC.tooLong", { max: 120 });
    if (!form.alamat.trim()) errs.alamat = tm("mrc.bugC.required");
    else if (form.alamat.trim().length > 500) errs.alamat = tm("mrc.bugC.tooLong", { max: 500 });
    if (form.telepon.trim() && !isValidShopPhone(form.telepon)) {
      errs.telepon = tm("mrc.bugC.shopPhoneInvalid");
    }
    const latEmpty = String(form.latitude).trim() === "";
    const lonEmpty = String(form.longitude).trim() === "";
    if (latEmpty !== lonEmpty || (!latEmpty && (!hasCoords || lat < -90 || lat > 90 || lon < -180 || lon > 180))) {
      errs.latitude = tm("mrc.profile.errCoords");
      errs.longitude = tm("mrc.profile.errCoords");
    }
    if (isOwner) {
      if (!form.bank_name.trim() || !isValidBankName(form.bank_name)) {
        errs.bank_name = tm("mrc.bugC.bankInvalid");
      }
      if (!form.account_holder.trim()) errs.account_holder = tm("mrc.bugC.required");
      else if (form.account_holder.trim().length > 100) {
        errs.account_holder = tm("mrc.bugC.tooLong", { max: 100 });
      } else if (m.owner_name && !accountHolderMatchesKtp(m.owner_name, form.account_holder)) {
        errs.account_holder = tm("mrc.bugC.ktpMismatch");
      }
      if (form.account_number.trim() && !isValidAccountNumber(form.account_number)) {
        errs.account_number = tm("mrc.bugC.accountInvalid");
      }
      const bankChanged =
        form.bank_name.trim() !== (m.bank_name || "") ||
        form.account_holder.trim() !== (m.account_holder || "") ||
        form.account_number.trim() !== "";
      if (bankChanged && !bankPassword) {
        errs.bank_password = tm("mrc.profile.bankPasswordRequired");
      }
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setError(Object.values(errs)[0]);
      const first = Object.keys(errs)[0];
      const el = document.getElementById(`mrc-profil-${first}`) ||
        document.getElementById(`mrc-profil-${first}-other`);
      if (el) { el.focus(); el.scrollIntoView({ block: "center", behavior: "smooth" }); }
      return;
    }
    setFieldErrors({});
    const fields = {
      nama: form.nama.trim(),
      alamat: form.alamat.trim(),
      telepon: form.telepon.trim() || null,
    };
    // Rekening hanya dikirim OWNER (MANAGER ditolak API bila ikut).
    if (isOwner) {
      fields.bank_name = form.bank_name.trim() || null;
      fields.account_holder = form.account_holder.trim() || null;
    }
    if (!latEmpty) {
      fields.latitude = lat;
      fields.longitude = lon;
    }
    // Nomor rekening hanya dikirim bila diisi (mengganti); kosong =
    // tetap nomor lama yang tersamar di server.
    if (isOwner && form.account_number.trim()) {
      fields.account_number = accountDigits(form.account_number) || form.account_number.trim();
    }
    if (
      isOwner &&
      (fields.bank_name !== (m.bank_name || null) ||
        fields.account_holder !== (m.account_holder || null) ||
        fields.account_number)
    ) {
      fields.current_password = bankPassword;
    }
    if (!guard.tryLock()) return;
    setBusy("save"); setMsg(""); setError("");
    try {
      const r = await patchMerchant(m.id, fields);
      if (r.ok) {
        // Payout antre tetap ke rekening lama (snapshot) — tampilkan
        // pemberitahuan server bila rekening berubah.
        setMsg(r.data?.bank_change_notice?.message || tm("mrc.common.saved"));
        setBankPassword("");
        setForm((f) => ({ ...f, account_number: "" }));
        await state.reload();
      } else {
        setError(tm("mrc.common.saveFailed", { error: r.error || `HTTP ${r.status}` }));
      }
    } finally {
      // busy dibersihkan SETELAH muat ulang selesai (bug A7).
      setBusy("");
      guard.unlock();
    }
  }

  const masked = m?.account_number_masked || m?.account_number || "—";
  const sectionTitle = { fontSize: "1.05rem", fontWeight: 800, margin: "1.25rem 0 0.75rem" };

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.profile.title")} />
      <p className="lead">{tm("mrc.profile.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && formReady && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="profil" />
            {suspended && <p className="mrc-msg mrc-msg-err">{tm("mrc.common.lockedNote")}</p>}
            {!canManage && <p className="mrc-msg mrc-msg-err">{tm("mrc.role.forbidden")}</p>}
            <Msg msg={msg} error={error} />

            <div className="card" style={{ marginBottom: "1rem" }}>
              <h2 style={{ ...sectionTitle, marginTop: 0 }}>{tm("mrc.profile.photoTitle")}</h2>
              {fotoPreview && !foto ? (
                <img src={fotoPreview} alt={m.nama || tm("mrc.profile.photoTitle")}
                  style={{ display: "block", width: "100%", maxHeight: 240, objectFit: "cover", borderRadius: 16, marginBottom: "0.75rem" }} />
              ) : (
                <p style={{ margin: "0 0 0.75rem", color: "#5b6b8c" }}>{tm("mrc.profile.noPhoto")}</p>
              )}
              <PhotoUploadField
                tm={tm} id="mrc-profil-foto" file={foto} disabled={readOnly}
                hint={tm("mrc.profile.photoHint")}
                onPick={(f) => {
                  setFoto(f);
                  setFotoPreview((prev) => {
                    if (prev.startsWith("blob:")) URL.revokeObjectURL(prev);
                    // Batal memilih: kembali ke foto tersimpan server.
                    return f ? URL.createObjectURL(f) : m.foto_url || "";
                  });
                }}
              />
              <button type="button" className="btn" disabled={readOnly || !foto || busy === "foto"} onClick={uploadFoto}>
                {busy === "foto" ? tm("mrc.common.saving") : tm("mrc.profile.photoUpload")}
              </button>
            </div>

            <form onSubmit={submit} className="card" noValidate>
              <h2 style={{ ...sectionTitle, marginTop: 0 }}>{tm("mrc.register.shopTitle")}</h2>
              <div className="field"><label htmlFor="mrc-profil-nama">{tm("mrc.register.shopName")}</label>
                <input id="mrc-profil-nama" value={form.nama} disabled={readOnly} aria-invalid={fieldErrors.nama ? true : undefined} aria-describedby={fieldErrors.nama ? "mrc-profil-nama-error" : undefined} onChange={(e) => set("nama", e.target.value)} placeholder={tm("mrc.register.shopNamePh")} /><FieldError id="mrc-profil-nama-error" error={fieldErrors.nama} /></div>
              <div className="field"><label htmlFor="mrc-profil-alamat">{tm("mrc.register.shopAddress")}</label>
                <textarea id="mrc-profil-alamat" value={form.alamat} disabled={readOnly} aria-invalid={fieldErrors.alamat ? true : undefined} aria-describedby={fieldErrors.alamat ? "mrc-profil-alamat-error" : undefined} rows={3} onChange={(e) => set("alamat", e.target.value)} placeholder={tm("mrc.register.shopAddressPh")} /><FieldError id="mrc-profil-alamat-error" error={fieldErrors.alamat} /></div>
              <div className="field"><label htmlFor="mrc-profil-telepon">{tm("mrc.register.shopPhone")}</label>
                <input id="mrc-profil-telepon" value={form.telepon} disabled={readOnly} aria-invalid={fieldErrors.telepon ? true : undefined} aria-describedby={fieldErrors.telepon ? "mrc-profil-telepon-error" : undefined} inputMode="tel" onChange={(e) => set("telepon", e.target.value)} placeholder={tm("mrc.register.shopPhonePh")} /><FieldError id="mrc-profil-telepon-error" error={fieldErrors.telepon} /></div>

              <h2 style={sectionTitle}>{tm("mrc.profile.locationTitle")}</h2>
              <p style={{ margin: "0 0 0.75rem", color: "#5b6b8c" }}>{tm("mrc.profile.locationText")}</p>
              <TomTomMap
                pickup={hasCoords ? { lat, lon, label: form.nama || tm("mrc.profile.locationTitle") } : null}
                dest={null}
                route={null}
                height={260}
                pickMode={readOnly ? null : "pickup"}
                onMapClick={({ lat: la, lng }) =>
                  setForm((f) => ({ ...f, latitude: la.toFixed(6), longitude: lng.toFixed(6) }))}
              />
              <p style={{ margin: "0.75rem 0" }}>
                <button type="button" className="btn btn-ghost" disabled={readOnly || busy === "geo"} onClick={useDeviceLocation}>
                  {busy === "geo" ? tm("mrc.profile.locating") : tm("mrc.profile.useDevice")}
                </button>
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div className="field"><label htmlFor="mrc-profil-latitude">{tm("mrc.profile.latitude")}</label>
                  <input id="mrc-profil-latitude" value={form.latitude} disabled={readOnly} aria-invalid={fieldErrors.latitude ? true : undefined} aria-describedby={fieldErrors.latitude ? "mrc-profil-latitude-error" : undefined} inputMode="decimal"
                    onChange={(e) => set("latitude", e.target.value)} placeholder="-7.6298" /><FieldError id="mrc-profil-latitude-error" error={fieldErrors.latitude} /></div>
                <div className="field"><label htmlFor="mrc-profil-longitude">{tm("mrc.profile.longitude")}</label>
                  <input id="mrc-profil-longitude" value={form.longitude} disabled={readOnly} aria-invalid={fieldErrors.longitude ? true : undefined} aria-describedby={fieldErrors.longitude ? "mrc-profil-longitude-error" : undefined} inputMode="decimal"
                    onChange={(e) => set("longitude", e.target.value)} placeholder="111.5239" /><FieldError id="mrc-profil-longitude-error" error={fieldErrors.longitude} /></div>
              </div>
              <small style={{ color: "#5b6b8c" }}>{tm("mrc.profile.coordsHint")}</small>

              {isOwner && (<>
              <h2 style={sectionTitle}>{tm("mrc.profile.bankTitle")}</h2>
              <div className="field"><label htmlFor="mrc-profil-bank_name">{tm("mrc.register.bankName")}</label>
                <BankSelect tm={tm} id="mrc-profil-bank_name" value={form.bank_name} disabled={readOnly} error={fieldErrors.bank_name} onChange={(v) => set("bank_name", v)} /></div>
              <div className="field"><label htmlFor="mrc-profil-account_number">{tm("mrc.profile.accountNumberNew")}</label>
                <input id="mrc-profil-account_number" value={form.account_number} disabled={readOnly} aria-invalid={fieldErrors.account_number ? true : undefined} aria-describedby={fieldErrors.account_number ? "mrc-profil-account_number-error" : undefined} inputMode="numeric"
                  onChange={(e) => set("account_number", e.target.value.replace(/[^\d\s-]/g, ""))} placeholder={masked} autoComplete="off" />
                <small style={{ color: "#5b6b8c" }}>{tm("mrc.profile.accountNumberHint", { masked })}</small><FieldError id="mrc-profil-account_number-error" error={fieldErrors.account_number} /></div>
              <div className="field"><label htmlFor="mrc-profil-account_holder">{tm("mrc.register.accountHolder")}</label>
                <input id="mrc-profil-account_holder" value={form.account_holder} disabled={readOnly} aria-invalid={fieldErrors.account_holder ? true : undefined} aria-describedby={fieldErrors.account_holder ? "mrc-profil-account_holder-error" : undefined} onChange={(e) => set("account_holder", e.target.value)} placeholder={tm("mrc.register.accountHolderPh")} />
                <small style={{ color: "#5b6b8c" }}>{tm("mrc.register.bankHint")}</small><FieldError id="mrc-profil-account_holder-error" error={fieldErrors.account_holder} /></div>
              <div className="field"><label htmlFor="mrc-profil-bank_password">{tm("mrc.profile.bankPassword")}</label>
                <input id="mrc-profil-bank_password" type="password" value={bankPassword} disabled={readOnly} aria-invalid={fieldErrors.bank_password ? true : undefined} aria-describedby={fieldErrors.bank_password ? "mrc-profil-bank_password-error" : undefined} onChange={(e) => { setBankPassword(e.target.value); setFieldErrors((errs) => (errs.bank_password ? { ...errs, bank_password: undefined } : errs)); }} autoComplete="current-password" />
                <small style={{ color: "#5b6b8c" }}>{tm("mrc.profile.bankPasswordHint")}</small><FieldError id="mrc-profil-bank_password-error" error={fieldErrors.bank_password} /></div>
              </>)}

              <button type="submit" className="btn" disabled={readOnly || busy === "save"} style={{ width: "100%" }}>
                {busy === "save" ? tm("mrc.common.saving") : tm("mrc.common.save")}
              </button>
            </form>
          </div>
        )}
      </MerchantGate>
    </>
  );
}
