"use client";
import { useEffect, useState } from "react";
import TomTomMap from "../../components/TomTomMap";
import {
  useTm, useMerchant, patchMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker, Msg,
  isSuspended, uploadPhoto, roleAtLeast, accessRole, useSyncGuard, PhotoUploadField,
} from "../merchant-shared";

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
  const [foto, setFoto] = useState(null);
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
      setFotoPreview(m.foto_url || "");
      setMsg(""); setError("");
      setFormForId(m.id);
    }
  }, [m, formForId]);
  const formReady = !!m && !!form && String(formForId) === String(m.id);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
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
    if (!m || !form || busy || !formReady) return;
    if (!form.nama.trim() || !form.alamat.trim()) {
      setError(tm("mrc.profile.errRequired"));
      return;
    }
    const latEmpty = String(form.latitude).trim() === "";
    const lonEmpty = String(form.longitude).trim() === "";
    if (latEmpty !== lonEmpty || (!latEmpty && (!hasCoords || lat < -90 || lat > 90 || lon < -180 || lon > 180))) {
      setError(tm("mrc.profile.errCoords"));
      return;
    }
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
    if (isOwner && form.account_number.trim()) fields.account_number = form.account_number.trim();
    if (!guard.tryLock()) return;
    setBusy("save"); setMsg(""); setError("");
    try {
      const r = await patchMerchant(m.id, fields);
      if (r.ok) {
        setMsg(tm("mrc.common.saved"));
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
            {suspended && <p className="mrc-msg mrc-msg-err">{tm("mrc.common.suspendedNote")}</p>}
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
                tm={tm} id="mrc-profil-foto" file={foto} disabled={suspended || !canManage}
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
              <button type="button" className="btn" disabled={suspended || !canManage || !foto || busy === "foto"} onClick={uploadFoto}>
                {busy === "foto" ? tm("mrc.common.saving") : tm("mrc.profile.photoUpload")}
              </button>
            </div>

            <form onSubmit={submit} className="card">
              <h2 style={{ ...sectionTitle, marginTop: 0 }}>{tm("mrc.register.shopTitle")}</h2>
              <div className="field"><label>{tm("mrc.register.shopName")}</label>
                <input value={form.nama} disabled={suspended} onChange={(e) => set("nama", e.target.value)} placeholder={tm("mrc.register.shopNamePh")} /></div>
              <div className="field"><label>{tm("mrc.register.shopAddress")}</label>
                <textarea value={form.alamat} disabled={suspended} rows={3} onChange={(e) => set("alamat", e.target.value)} placeholder={tm("mrc.register.shopAddressPh")} /></div>
              <div className="field"><label>{tm("mrc.register.shopPhone")}</label>
                <input value={form.telepon} disabled={suspended} inputMode="tel" onChange={(e) => set("telepon", e.target.value)} placeholder={tm("mrc.register.shopPhonePh")} /></div>

              <h2 style={sectionTitle}>{tm("mrc.profile.locationTitle")}</h2>
              <p style={{ margin: "0 0 0.75rem", color: "#5b6b8c" }}>{tm("mrc.profile.locationText")}</p>
              <TomTomMap
                pickup={hasCoords ? { lat, lon, label: form.nama || tm("mrc.profile.locationTitle") } : null}
                dest={null}
                route={null}
                height={260}
                pickMode={suspended ? null : "pickup"}
                onMapClick={({ lat: la, lng }) =>
                  setForm((f) => ({ ...f, latitude: la.toFixed(6), longitude: lng.toFixed(6) }))}
              />
              <p style={{ margin: "0.75rem 0" }}>
                <button type="button" className="btn btn-ghost" disabled={suspended || busy === "geo"} onClick={useDeviceLocation}>
                  {busy === "geo" ? tm("mrc.profile.locating") : tm("mrc.profile.useDevice")}
                </button>
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div className="field"><label>{tm("mrc.profile.latitude")}</label>
                  <input value={form.latitude} disabled={suspended} inputMode="decimal"
                    onChange={(e) => set("latitude", e.target.value)} placeholder="-7.6298" /></div>
                <div className="field"><label>{tm("mrc.profile.longitude")}</label>
                  <input value={form.longitude} disabled={suspended} inputMode="decimal"
                    onChange={(e) => set("longitude", e.target.value)} placeholder="111.5239" /></div>
              </div>
              <small style={{ color: "#5b6b8c" }}>{tm("mrc.profile.coordsHint")}</small>

              {isOwner && (<>
              <h2 style={sectionTitle}>{tm("mrc.profile.bankTitle")}</h2>
              <div className="field"><label>{tm("mrc.register.bankName")}</label>
                <input value={form.bank_name} disabled={suspended} onChange={(e) => set("bank_name", e.target.value)} placeholder={tm("mrc.register.bankNamePh")} /></div>
              <div className="field"><label>{tm("mrc.profile.accountNumberNew")}</label>
                <input value={form.account_number} disabled={suspended} inputMode="numeric"
                  onChange={(e) => set("account_number", e.target.value)} placeholder={masked} autoComplete="off" />
                <small style={{ color: "#5b6b8c" }}>{tm("mrc.profile.accountNumberHint", { masked })}</small></div>
              <div className="field"><label>{tm("mrc.register.accountHolder")}</label>
                <input value={form.account_holder} disabled={suspended} onChange={(e) => set("account_holder", e.target.value)} placeholder={tm("mrc.register.accountHolderPh")} />
                <small style={{ color: "#5b6b8c" }}>{tm("mrc.register.bankHint")}</small></div>
              </>)}

              <button type="submit" className="btn" disabled={suspended || !canManage || busy === "save"} style={{ width: "100%" }}>
                {busy === "save" ? tm("mrc.common.saving") : tm("mrc.common.save")}
              </button>
            </form>
          </div>
        )}
      </MerchantGate>
    </>
  );
}
