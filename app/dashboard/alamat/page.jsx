"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession } from "../../lib/dashboard";
import { apiFetch } from "../../lib/tinulung-api";
import { reverseGeocode } from "../../lib/tomtom";
import ServiceIcon from "../../components/ServiceIcon";
import AddressInput from "../../components/AddressInput";
import TomTomMap from "../../components/TomTomMap";
import { PLACE_CATEGORIES, fetchSavedPlaces } from "../../components/savedPlaces";
import { useLanguage } from "../../components/LanguageProvider";

// Halaman Alamat tersimpan pelanggan — meniru POLA tata letak & alur
// halaman "Alamat favorit" Gojek (tab Personal/Bisnis, kartu alamat
// dengan bookmark + bagikan + menu titik tiga, tambah/ubah lewat
// form), identitas biru Tinulung, tanpa merek/warna/teks/logo/aset
// Gojek. Judul "Alamat tersimpan" mengikuti label baris Profil.
//
// Data ASLI dari GET /api/tinulung/places (milik pengguna yang masuk
// saja). Daftar mulai KOSONG untuk semua pengguna — alamat contoh di
// screenshot Gojek adalah data Gojek pengguna, TIDAK diimpor/di-seed. Bila API menjawab 503 (tabel belum
// ada, migrasi 014 belum jalan), tampilkan "Alamat tersimpan belum
// tersedia." dan tombol Tambah nonaktif — bukan angka/data palsu.
// Form alamat memakai ulang AddressInput (saran TomTom, seperti
// alur pesan) + "Pilih dari peta" (TomTomMap + reverseGeocode, seperti
// pemilih titik QuickOrder). Koordinat disimpan bila tersedia.

const TABS = [
  { id: "PERSONAL", label: "dash.address.tab.personal", icon: "user" },
  { id: "BUSINESS", label: "dash.address.tab.business", icon: "briefcase" },
];
const CATEGORY_TILE = {
  Rumah: { icon: "home", tone: "blue" },
  Kantor: { icon: "briefcase", tone: "violet" },
  Hotel: { icon: "store", tone: "sky" },
  Lainnya: { icon: "pin", tone: "teal" },
};
const CATEGORY_LABEL = {
  Rumah: "dash.address.cat.home",
  Kantor: "dash.address.cat.office",
  Hotel: "dash.address.cat.hotel",
  Lainnya: "dash.address.cat.other",
};

export default function DashboardAlamat() {
  const { t } = useLanguage();
  const router = useRouter();
  const [places, setPlaces] = useState([]);
  // loading | ok | unavailable (503) | unauthorized (401) | error
  const [loadState, setLoadState] = useState("loading");
  const [tab, setTab] = useState("PERSONAL");
  const [toast, setToast] = useState("");
  const toastTimer = useRef(null);

  // Form tambah/ubah: null = tertutup; { place } = ubah, { place: null }
  // = tambah. type default = tab aktif; category default "Lainnya"
  // (netral — tidak menebak kategori alamat pengguna).
  const [form, setForm] = useState(null);
  const [fName, setFName] = useState("");
  const [fAddress, setFAddress] = useState("");
  const [fCategory, setFCategory] = useState("Lainnya");
  const [fType, setFType] = useState("PERSONAL");
  const [fCoords, setFCoords] = useState(null); // { lat, lng } | null
  const [fError, setFError] = useState("");
  const [fBusy, setFBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  // Menu titik tiga per kartu (id tempat yang menunya terbuka) dan
  // konfirmasi hapus (id tempat yang diminta dihapus).
  const [menuId, setMenuId] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  function showToast(msg) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  }

  async function load() {
    const r = await fetchSavedPlaces();
    setLoadState(r.status);
    setPlaces(r.status === "ok" ? r.places : []);
  }

  useEffect(() => {
    if (!getSession()) {
      router.replace("/dashboard/masuk");
      return;
    }
    load();
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const unavailable = loadState === "unavailable";
  const visible = places.filter((p) => p.type === tab);

  function openAdd() {
    if (unavailable) return;
    setFName("");
    setFAddress("");
    setFCategory("Lainnya");
    setFType(tab);
    setFCoords(null);
    setFError("");
    setForm({ place: null });
    setMenuId(null);
    setConfirmId(null);
  }

  function openEdit(place) {
    setFName(place.name || "");
    setFAddress(place.address || "");
    setFCategory(
      PLACE_CATEGORIES.includes(place.category) ? place.category : "Lainnya"
    );
    setFType(place.type === "BUSINESS" ? "BUSINESS" : "PERSONAL");
    setFCoords(
      typeof place.lat === "number" && typeof place.lng === "number"
        ? { lat: place.lat, lng: place.lng }
        : null
    );
    setFError("");
    setForm({ place });
    setMenuId(null);
    setConfirmId(null);
  }

  async function saveForm() {
    const name = fName.trim();
    const address = fAddress.trim();
    if (!name || !address) {
      setFError(t("dash.address.form.errEmpty"));
      return;
    }
    if (!PLACE_CATEGORIES.includes(fCategory)) {
      setFError(t("dash.address.form.errCategory"));
      return;
    }
    setFError("");
    setFBusy(true);
    const body = { type: fType, name, address, category: fCategory };
    if (fCoords) {
      body.lat = fCoords.lat;
      body.lng = fCoords.lng;
    }
    const editing = form?.place;
    const r = editing
      ? await apiFetch(`/places/${editing.id}`, { method: "PATCH", body })
      : await apiFetch("/places", { method: "POST", body });
    setFBusy(false);
    if (r.ok) {
      setForm(null);
      setMapOpen(false);
      await load();
      showToast(editing ? t("dash.address.toast.updated") : t("dash.address.toast.saved"));
    } else if (r.status === 503) {
      setLoadState("unavailable");
      setFError(t("dash.address.unavailable"));
    } else {
      setFError(
        typeof r.error === "string" && r.error && !/^HTTP \d+$/.test(r.error)
          ? r.error
          : t("dash.address.form.errSave")
      );
    }
  }

  async function deletePlace(place) {
    setDeleteBusy(true);
    const r = await apiFetch(`/places/${place.id}`, { method: "DELETE" });
    setDeleteBusy(false);
    setConfirmId(null);
    setMenuId(null);
    if (r.ok) {
      await load();
      showToast(t("dash.address.toast.deleted"));
    } else if (r.status === 503) {
      setLoadState("unavailable");
    } else {
      showToast(t("dash.address.toast.deleteFailed"));
    }
  }

  // Bagikan: Web Share API bila tersedia, fallback salin nama + alamat
  // ke clipboard dengan pesan "Alamat disalin.".
  async function sharePlace(place) {
    const text = `${place.name} — ${place.address}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: place.name, text });
        return;
      } catch (e) {
        // Dibatalkan pengguna -> diam; gagal lain -> lanjut ke salin.
        if (e && e.name === "AbortError") return;
      }
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showToast(t("dash.address.toast.copied"));
    } catch {
      showToast(t("dash.address.toast.shareFailed"));
    }
  }

  // Titik dipilih dari peta: balik geocoding isi alamat + koordinat.
  async function handleMapClick(latlng) {
    const place = await reverseGeocode(latlng.lat, latlng.lng).catch(() => null);
    if (place) {
      setFAddress(place.label);
      setFCoords({ lat: place.lat, lng: place.lon });
    } else {
      setFAddress(t("dash.address.map.pointLabel"));
      setFCoords({ lat: latlng.lat, lng: latlng.lng });
    }
    setMapOpen(false);
  }

  return (
    <div className="sp-page">
      {/* Header putih ala Gojek: kembali + judul + "Tambah baru". */}
      <div className="sp-head">
        <Link href="/dashboard/profil" className="sp-back" aria-label={t("dash.address.back")}>
          <ServiceIcon name="back" size={22} />
        </Link>
        <h1 className="sp-title">{t("dash.address.title")}</h1>
        <button
          type="button"
          className="up-add-pill"
          onClick={openAdd}
          disabled={unavailable || loadState === "loading"}
        >
          {t("dash.address.addNew")}
        </button>
      </div>

      {/* Tab Personal / Bisnis — menyaring daftar menurut `type`. */}
      <div className="ui-seg up-seg" role="tablist" aria-label={t("dash.address.form.typeLabel")}>
        {TABS.map((tb) => (
          <button
            key={tb.id}
            type="button"
            role="tab"
            aria-selected={tab === tb.id}
            className={tab === tb.id ? "ui-seg-on" : ""}
            onClick={() => setTab(tb.id)}
          >
            <ServiceIcon name={tb.icon} size={18} />
            {t(tb.label)}
          </button>
        ))}
      </div>

      {loadState === "loading" && <p className="sp-msg">{t("dash.address.loading")}</p>}
      {unavailable && (
        <p className="sp-msg" role="alert">
          {t("dash.address.unavailable")}
        </p>
      )}
      {loadState === "unauthorized" && (
        <p className="sp-msg" role="alert">
          {t("dash.address.sessionExpiredPrefix")}<Link href="/dashboard/masuk">{t("dash.address.sessionExpiredLink")}</Link>{t("dash.address.sessionExpiredSuffix")}
        </p>
      )}
      {loadState === "error" && (
        <p className="sp-msg" role="alert">
          {t("dash.address.loadError")}{" "}
          <button type="button" className="up-add-pill" onClick={load}>
            {t("dash.common.tryAgain")}
          </button>
        </p>
      )}

      {/* Form tambah/ubah alamat. */}
      {form && (
        <div className="ui-card up-panel up-form">
          <h2 className="up-panel-title">
            {form.place ? t("dash.address.form.editTitle") : t("dash.address.form.addTitle")}
          </h2>
          <div className="field">
            <label htmlFor="sp-name">{t("dash.address.form.nameLabel")}</label>
            <input
              className="ui-field"
              id="sp-name"
              value={fName}
              onChange={(e) => setFName(e.target.value)}
              placeholder={t("dash.address.form.namePlaceholder")}
              autoComplete="off"
            />
          </div>
          <AddressInput
            label={t("dash.address.form.addressLabel")}
            value={fAddress}
            onChange={(v) => {
              setFAddress(v);
              setFCoords(null);
            }}
            onSelect={(s) => {
              setFAddress(s.label);
              setFCoords({ lat: s.lat, lng: s.lon });
            }}
            placeholder={t("dash.address.form.addressPlaceholder")}
            footerRows={[
              { icon: "pin", label: t("dash.address.pickFromMap"), onClick: () => setMapOpen(true) },
            ]}
          />
          {fCoords && (
            <p className="up-note">{t("dash.address.form.mapPicked")}</p>
          )}
          <div className="field">
            <span className="sp-field-label" id="sp-category-label">{t("dash.address.form.categoryLabel")}</span>
            <div className="sp-chips" role="group" aria-labelledby="sp-category-label">
              {PLACE_CATEGORIES.map((c) => (
                <button
                  key={t(CATEGORY_LABEL[c] || "dash.address.cat.other")}
                  type="button"
                  className={`ui-chip up-chip${fCategory === c ? " ui-chip--on" : ""}`}
                  aria-pressed={fCategory === c}
                  onClick={() => setFCategory(c)}
                >
                  {t(CATEGORY_LABEL[c] || "dash.address.cat.other")}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="sp-field-label" id="sp-type-label">{t("dash.address.form.typeLabel")}</span>
            <div className="ui-seg" role="group" aria-labelledby="sp-type-label">
              {TABS.map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  className={fType === tb.id ? "ui-seg-on" : ""}
                  aria-pressed={fType === tb.id}
                  onClick={() => setFType(tb.id)}
                >
                  {t(tb.label)}
                </button>
              ))}
            </div>
          </div>
          {fError && (
            <p className="field-error" role="alert">
              {fError}
            </p>
          )}
          <div className="up-actions">
            <button type="button" className="ui-cta" onClick={saveForm} disabled={fBusy}>
              <span className="ui-cta-main">
                <span className="ui-cta-label">
                  {fBusy ? t("dash.address.form.saving") : t("dash.address.form.save")}
                </span>
              </span>
              <span className="ui-cta-arrow" aria-hidden="true">
                <ServiceIcon name="chevron" size={20} />
              </span>
            </button>
            <button
              type="button"
              className="up-ghost"
              onClick={() => {
                setForm(null);
                setMapOpen(false);
              }}
            >
              {t("dash.common.cancel")}
            </button>
          </div>
        </div>
      )}

      {/* Daftar alamat — mulai kosong, tanpa data contoh. */}
      {loadState === "ok" && visible.length === 0 && !form && (
        <div className="up-empty">
          <p>{t("dash.address.empty")}</p>
          <button type="button" className="ui-cta" onClick={openAdd} disabled={unavailable}>
            <span className="ui-cta-main">
              <span className="ui-cta-label">{t("dash.address.form.addTitle")}</span>
            </span>
            <span className="ui-cta-arrow" aria-hidden="true">
              <ServiceIcon name="plus" size={20} />
            </span>
          </button>
        </div>
      )}

      {loadState === "ok" && visible.length > 0 && (
        <div className="ui-card ui-card--flush up-list-card">
          <ul className="up-place-list">
            {visible.map((p) => {
              const tile = CATEGORY_TILE[p.category] || CATEGORY_TILE.Lainnya;
              return (
                <li key={p.id} className="up-place">
                  <div className="up-place-row">
                    <span className={`ui-tile ui-tile--${tile.tone}`} aria-hidden="true">
                      <ServiceIcon name={tile.icon} size={22} />
                    </span>
                    <span className="ui-row-main">
                      <span className="ui-row-title">{p.name}</span>
                      <span className="ui-row-sub">{p.address}</span>
                      {p.category && (
                        <span className="up-place-cat">
                          <span className="ui-chip ui-chip--on">
                            {t(CATEGORY_LABEL[p.category] || "dash.address.cat.other")}
                          </span>
                        </span>
                      )}
                    </span>
                    <span className="up-place-actions">
                      <button
                        type="button"
                        className="sp-icon-btn"
                        onClick={() => sharePlace(p)}
                        aria-label={t("dash.address.shareAria").replace("{name}", p.name)}
                      >
                        <ServiceIcon name="share" size={20} />
                      </button>
                      <button
                        type="button"
                        className="sp-icon-btn"
                        onClick={() => {
                          setMenuId(menuId === p.id ? null : p.id);
                          setConfirmId(null);
                        }}
                        aria-label={t("dash.address.optionsAria").replace("{name}", p.name)}
                        aria-expanded={menuId === p.id}
                      >
                        <ServiceIcon name="dots" size={20} />
                      </button>
                    </span>
                  </div>
                  {menuId === p.id && (
                    <div className="sp-menu" role="menu">
                      <button type="button" onClick={() => openEdit(p)}>
                        {t("dash.address.edit")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmId(p.id);
                          setMenuId(null);
                        }}
                      >
                        {t("dash.address.delete")}
                      </button>
                    </div>
                  )}
                  {confirmId === p.id && (
                    <div className="sp-confirm">
                      <p>{t("dash.address.confirmDelete").replace("{name}", p.name)}</p>
                      <div className="up-actions up-actions--flush">
                        <button
                          type="button"
                          className="up-danger"
                          onClick={() => deletePlace(p)}
                          disabled={deleteBusy}
                        >
                          {deleteBusy ? t("dash.address.deleting") : t("dash.address.delete")}
                        </button>
                        <button
                          type="button"
                          className="up-ghost"
                          onClick={() => setConfirmId(null)}
                        >
                          {t("dash.common.cancel")}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {toast && (
        <p className="sp-toast" role="status">
          {toast}
        </p>
      )}

      {/* Pemilih titik di peta — pola overlay QuickOrder (qo-map-picker)
          + TomTomMap langsung (pickMode truthy = ketukan memilih titik);
          geocoding balik mengisi alamat + koordinat form. */}
      {mapOpen && (
        <div className="qo-map-picker" role="dialog" aria-modal="true" aria-label={t("dash.address.map.title")}>
          <div className="qo-map-picker-bar">
            <button type="button" className="up-ghost" onClick={() => setMapOpen(false)}>
              {t("dash.common.cancel")}
            </button>
            <strong>{t("dash.address.map.title")}</strong>
            <span className="qo-map-picker-spacer" aria-hidden="true" />
          </div>
          <div className="sp-map-body">
            <TomTomMap
              pickup={fCoords ? { lat: fCoords.lat, lon: fCoords.lon, label: fName || "Alamat" } : null}
              dest={null}
              route={null}
              height="100%"
              pickMode="pickup"
              onMapClick={handleMapClick}
            />
          </div>
          <p className="qo-map-picker-hint">{t("dash.address.map.hint")}</p>
        </div>
      )}
    </div>
  );
}
