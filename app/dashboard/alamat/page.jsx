"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession } from "../../lib/dashboard";
import { apiFetch } from "../../lib/tinulung-api";
import { reverseGeocode } from "../../lib/osm";
import ServiceIcon from "../../components/ServiceIcon";
import AddressInput from "../../components/AddressInput";
import OsmMap from "../../components/OsmMap";
import { PLACE_CATEGORIES, fetchSavedPlaces } from "../../components/savedPlaces";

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
// Form alamat memakai ulang AddressInput (saran Nominatim, seperti
// alur pesan) + "Pilih dari peta" (OsmMap + reverseGeocode, seperti
// pemilih titik QuickOrder). Koordinat disimpan bila tersedia.

const TABS = [
  { id: "PERSONAL", label: "Personal", icon: "user" },
  { id: "BUSINESS", label: "Bisnis", icon: "briefcase" },
];

export default function DashboardAlamat() {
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
      setFError("Isi nama tempat dan alamatnya dulu.");
      return;
    }
    if (!PLACE_CATEGORIES.includes(fCategory)) {
      setFError("Pilih kategori alamat.");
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
      showToast(editing ? "Alamat diubah." : "Alamat tersimpan.");
    } else if (r.status === 503) {
      setLoadState("unavailable");
      setFError("Alamat tersimpan belum tersedia.");
    } else {
      setFError(
        typeof r.error === "string" && r.error && !/^HTTP \d+$/.test(r.error)
          ? r.error
          : "Alamat belum bisa disimpan. Coba lagi sebentar lagi."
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
      showToast("Alamat dihapus.");
    } else if (r.status === 503) {
      setLoadState("unavailable");
    } else {
      showToast("Alamat belum bisa dihapus. Coba lagi sebentar lagi.");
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
      showToast("Alamat disalin.");
    } catch {
      showToast("Alamat belum bisa dibagikan.");
    }
  }

  // Titik dipilih dari peta: balik geocoding isi alamat + koordinat.
  async function handleMapClick(latlng) {
    const place = await reverseGeocode(latlng.lat, latlng.lng).catch(() => null);
    if (place) {
      setFAddress(place.label);
      setFCoords({ lat: place.lat, lng: place.lon });
    } else {
      setFAddress("Titik di peta");
      setFCoords({ lat: latlng.lat, lng: latlng.lng });
    }
    setMapOpen(false);
  }

  return (
    <div className="sp-page">
      {/* Header putih ala Gojek: kembali + judul + "Tambah baru". */}
      <div className="sp-head">
        <Link href="/dashboard/profil" className="sp-back" aria-label="Kembali ke Profil">
          <ServiceIcon name="back" size={22} />
        </Link>
        <h1 className="sp-title">Alamat tersimpan</h1>
        <button
          type="button"
          className="sp-add"
          onClick={openAdd}
          disabled={unavailable || loadState === "loading"}
        >
          Tambah baru
        </button>
      </div>

      {/* Tab Personal / Bisnis — menyaring daftar menurut `type`. */}
      <div className="sp-tabs" role="tablist" aria-label="Jenis alamat">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`sp-tab${tab === t.id ? " active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            <ServiceIcon name={t.icon} size={18} />
            {t.label}
          </button>
        ))}
      </div>

      {loadState === "loading" && <p className="sp-msg">Memuat alamat tersimpan…</p>}
      {unavailable && (
        <p className="sp-msg" role="alert">
          Alamat tersimpan belum tersedia.
        </p>
      )}
      {loadState === "unauthorized" && (
        <p className="sp-msg" role="alert">
          Sesi kamu berakhir — <Link href="/dashboard/masuk">masuk lagi</Link> untuk
          melihat alamat tersimpan.
        </p>
      )}
      {loadState === "error" && (
        <p className="sp-msg" role="alert">
          Alamat tersimpan belum bisa dimuat.{" "}
          <button type="button" className="sp-add" onClick={load}>
            Coba lagi
          </button>
        </p>
      )}

      {/* Form tambah/ubah alamat. */}
      {form && (
        <div className="card pf-panel sp-form">
          <h2 className="pf-panel-title">
            {form.place ? "Ubah alamat" : "Tambah alamat baru"}
          </h2>
          <div className="field">
            <label htmlFor="sp-name">Nama tempat</label>
            <input
              id="sp-name"
              value={fName}
              onChange={(e) => setFName(e.target.value)}
              placeholder="Mis. Rumah, Kantor, Hotel Aveon"
              autoComplete="off"
            />
          </div>
          <AddressInput
            label="Alamat"
            value={fAddress}
            onChange={(v) => {
              setFAddress(v);
              setFCoords(null);
            }}
            onSelect={(s) => {
              setFAddress(s.label);
              setFCoords({ lat: s.lat, lng: s.lon });
            }}
            placeholder="Cari alamat…"
            footerRows={[
              { icon: "pin", label: "Pilih dari peta", onClick: () => setMapOpen(true) },
            ]}
          />
          {fCoords && (
            <p className="pf-note">Titik di peta sudah dipilih untuk alamat ini.</p>
          )}
          <div className="field">
            <span className="sp-field-label" id="sp-category-label">Kategori</span>
            <div className="sp-chips" role="group" aria-labelledby="sp-category-label">
              {PLACE_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`sp-chip${fCategory === c ? " active" : ""}`}
                  aria-pressed={fCategory === c}
                  onClick={() => setFCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="sp-field-label" id="sp-type-label">Jenis</span>
            <div className="sp-seg" role="group" aria-labelledby="sp-type-label">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={fType === t.id}
                  onClick={() => setFType(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          {fError && (
            <p className="field-error" role="alert">
              {fError}
            </p>
          )}
          <div className="pf-panel-actions">
            <button type="button" className="btn" onClick={saveForm} disabled={fBusy}>
              {fBusy ? "Menyimpan…" : "Simpan alamat"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setForm(null);
                setMapOpen(false);
              }}
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Daftar alamat — mulai kosong, tanpa data contoh. */}
      {loadState === "ok" && visible.length === 0 && !form && (
        <div className="sp-empty">
          <p>Belum ada alamat tersimpan.</p>
          <button type="button" className="btn" onClick={openAdd} disabled={unavailable}>
            Tambah alamat baru
          </button>
        </div>
      )}

      {loadState === "ok" && visible.length > 0 && (
        <ul className="sp-list">
          {visible.map((p) => (
            <li key={p.id} className="card sp-card">
              <div className="sp-card-top">
                <span className="sp-card-icon" aria-hidden="true">
                  <ServiceIcon name="bookmark" size={22} />
                </span>
                <strong className="sp-card-name">{p.name}</strong>
                <span className="sp-card-actions">
                  <button
                    type="button"
                    className="sp-icon-btn"
                    onClick={() => sharePlace(p)}
                    aria-label={`Bagikan ${p.name}`}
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
                    aria-label={`Opsi untuk ${p.name}`}
                    aria-expanded={menuId === p.id}
                  >
                    <ServiceIcon name="dots" size={20} />
                  </button>
                </span>
              </div>
              <p className="sp-card-address">{p.address}</p>
              {p.category && (
                <p className="sp-card-cat">
                  <ServiceIcon name="flag" size={16} />
                  {p.category}
                </p>
              )}
              {menuId === p.id && (
                <div className="sp-menu" role="menu">
                  <button type="button" onClick={() => openEdit(p)}>
                    Ubah
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmId(p.id);
                      setMenuId(null);
                    }}
                  >
                    Hapus
                  </button>
                </div>
              )}
              {confirmId === p.id && (
                <div className="sp-confirm">
                  <p>Hapus alamat &ldquo;{p.name}&rdquo;?</p>
                  <button
                    type="button"
                    className="btn sp-danger"
                    onClick={() => deletePlace(p)}
                    disabled={deleteBusy}
                  >
                    {deleteBusy ? "Menghapus…" : "Hapus"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setConfirmId(null)}
                  >
                    Batal
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {toast && (
        <p className="sp-toast" role="status">
          {toast}
        </p>
      )}

      {/* Pemilih titik di peta — pola overlay QuickOrder (qo-map-picker)
          + OsmMap langsung (pickMode truthy = ketukan memilih titik);
          geocoding balik mengisi alamat + koordinat form. */}
      {mapOpen && (
        <div className="qo-map-picker" role="dialog" aria-modal="true" aria-label="Pilih dari peta">
          <div className="qo-map-picker-bar">
            <button type="button" className="btn btn-ghost" onClick={() => setMapOpen(false)}>
              Batal
            </button>
            <strong>Pilih titik alamat</strong>
            <span className="qo-map-picker-spacer" aria-hidden="true" />
          </div>
          <div className="sp-map-body">
            <OsmMap
              pickup={fCoords ? { lat: fCoords.lat, lon: fCoords.lon, label: fName || "Alamat" } : null}
              dest={null}
              route={null}
              height="100%"
              pickMode="pickup"
              onMapClick={handleMapClick}
            />
          </div>
          <p className="qo-map-picker-hint">Ketuk peta untuk memilih titik alamat.</p>
        </div>
      )}
    </div>
  );
}
