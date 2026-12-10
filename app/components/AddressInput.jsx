"use client";
import { useEffect, useRef, useState } from "react";
import { fetchPlaceSuggestions, fetchPlaceDetails, newAutocompleteSessionToken } from "../lib/gmaps";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";

// Input alamat dengan saran dari Google Places (Places API New).
// Pencarian di-debounce 500 ms untuk hemat kuota; satu sesi
// autocomplete = banyak ketikan + satu fetchFields saat saran
// dipilih (token sesi dibuat baru setelah tiap pilihan, karena
// fetchFields mengakhiri sesi). Bila pencarian gagal / key belum
// dikonfigurasi, saran disembunyikan saja dan alamat tetap bisa
// diketik manual — tidak ada error mentah.
// onSelect dipanggil dengan { label, short, lat, lon } saat saran dipilih
// (koordinat diambil lewat fetchFields SETELAH saran diklik).
// Props tambahan (opsional, untuk wizard): icon = nama ikon ServiceIcon
// yang tampil di dalam kolom (titik/kotak ala Uber); inputRef = ref ke
// <input> supaya wizard bisa memindahkan fokus antar-kolom; ariaLabel =
// label aksesibel input bila label visual disembunyikan wizard.
// variant="uber" (wizard langkah 1, layar "Plan your ride" Uber):
// label visual disembunyikan, kolom abu-abu tanpa border (border tebal
// BIRU saat fokus, diatur CSS), dan dropdown saran menampilkan baris
// footerRows di bawah hasil — mis. "Pilih dari peta" (baris saran) dan
// "Pakai lokasi saya" (tombol di bawah daftar, asButton: true).
// footerRows = [{ icon, label, onClick, disabled?, asButton? }].
// Dipakai juga DashboardOrderForm (tanpa variant/footerRows) — perilaku
// default di sana TIDAK berubah.
// saved = [{ id, name, address, lat, lng }] (opsional, dari
// GET /api/tinulung/places): alamat tersimpan tampil di ATAS saran
// Google Places, dengan judul "Alamat tersimpan", ikon bookmark, nama
// tempat tebal + alamat kecil — ketuk memanggil onSavedSelect(place)
// (pemanggil mengisi kolom + koordinatnya). Hanya tampil bila saved
// terisi; tanpa saved, dropdown berperilaku seperti sebelumnya.
export default function AddressInput({ label, value, onChange, onSelect, placeholder, icon = null, inputRef = null, ariaLabel = null, variant = null, footerRows = null, saved = null, onSavedSelect = null }) {
  const { t } = useLanguage();
  const [suggest, setSuggest] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timer = useRef(null);
  const boxRef = useRef(null);
  // Token sesi autocomplete Google Places: dibuat sekali per rangkaian
  // ketikan; dihapus setelah saran dipilih (fetchFields mengakhiri
  // sesi) supaya rangkaian ketikan berikutnya memakai token baru.
  // Setelah saran dipilih, nilai input berubah ke label saran — tanpa
  // penanda ini, efek pencarian di bawah akan mencari lagi dan dropdown
  // saran + teks "Mencari alamat…" muncul kembali (glitch).
  const suppressSearch = useRef(false);
  // Saat komponen dipasang ulang (mis. kembali ke Langkah 1 wizard)
  // dengan nilai yang SUDAH terpilih, jangan cari lagi: pencarian
  // ulang itu membuka dropdown saran basi + teks "Mencari alamat…"
  // yang menggantung untuk alamat yang sudah punya titik di peta.
  const firstRun = useRef(true);
  const hasFooter = Array.isArray(footerRows) && footerRows.length > 0;
  // Alamat tersimpan yang tampil: disaring kata kunci yang diketik
  // (nama/alamat mengandung kueri), atau semuanya bila kolom kosong;
  // maks. 5. Tanpa `saved`, daftar ini selalu kosong.
  const q = (value || "").trim().toLowerCase();
  const savedVisible = Array.isArray(saved)
    ? saved
        .filter(
          (p) =>
            q.length === 0 ||
            (p.name || "").toLowerCase().includes(q) ||
            (p.address || "").toLowerCase().includes(q)
        )
        .slice(0, 5)
    : [];

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    // Pilihan saran barusan: jangan cari lagi, jangan tampilkan loading.
    if (suppressSearch.current) {
      suppressSearch.current = false;
      setLoading(false);
      setSuggest([]);
      setOpen(false);
      return undefined;
    }
    const q = (value || "").trim();
    if (q.length < 3) {
      setSuggest([]);
      // Tanpa kueri, dropdown hanya dibuka oleh fokus (baris footer).
      return undefined;
    }
    // Pemasangan pertama dengan nilai yang sudah terpilih: lewati
    // sekali — ketikan baru setelahnya tetap memicu pencarian normal.
    if (firstRun.current) {
      firstRun.current = false;
      setLoading(false);
      setSuggest([]);
      setOpen(false);
      return undefined;
    }
    firstRun.current = false;
    timer.current = setTimeout(async () => {
      setLoading(true);
      try {
        const results = await fetchPlaceSuggestions(q, await getSessionToken());
        setSuggest(results);
        setOpen(results.length > 0 || hasFooter);
      } catch {
        setSuggest([]);
        setOpen(hasFooter);
      } finally {
        setLoading(false);
      }
    }, 500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [value]);

  useEffect(() => {
    function outside(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, []);

  const sessionRef = useRef(null);
  async function getSessionToken() {
    if (!sessionRef.current) sessionRef.current = await newAutocompleteSessionToken();
    return sessionRef.current;
  }
  // Dipanggil saat saran dipilih: ambil koordinat tempat itu, lalu
  // teruskan ke pemanggil. Teks kolom diisi langsung (s.short) supaya
  // terasa instan; bila detail gagal diambil, pilihan dibatalkan diam-
  // diam dan pengguna bisa memilih saran lagi (tanpa koordinat,
  // jarak tidak bisa dihitung).
  async function selectSuggestion(s) {
    suppressSearch.current = true;
    setLoading(false);
    setSuggest([]);
    setOpen(false);
    onChange(s.short);
    const place = await fetchPlaceDetails(s).catch(() => null);
    sessionRef.current = null;
    if (place) onSelect(place);
  }

  const showDropdown = open && (suggest.length > 0 || loading || hasFooter || savedVisible.length > 0);

  return (
    <div className={`field${variant === "uber" ? " addr-uber-field" : ""}`}>
      {variant === "uber" ? null : <label>{label}</label>}
      <div className={`addr-wrap${icon ? " addr-wrap-icon" : ""}`} ref={boxRef}>
        {icon && (
          <span className="addr-icon" aria-hidden="true">
            <ServiceIcon name={icon} size={18} />
          </span>
        )}
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            // Seperti Uber: daftar (saran + baris "Pilih dari peta" /
            // "Pakai lokasi saya") tampil begitu kolom difokuskan,
            // bukan hanya setelah ada hasil pencarian. Alamat
            // tersimpan juga tampil saat fokus dengan kolom kosong.
            if (suggest.length > 0 || hasFooter || savedVisible.length > 0) setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          aria-label={ariaLabel || label}
        />
        {showDropdown && (
          <div className="addr-suggest">
            {savedVisible.length > 0 && (
              <div className="addr-saved">
                <p className="addr-saved-title">{t("dash.addrinput.savedTitle")}</p>
                {savedVisible.map((p) => (
                  <button
                    key={p.id || `${p.name}-${p.address}`}
                    type="button"
                    onClick={() => {
                      suppressSearch.current = true;
                      setLoading(false);
                      setSuggest([]);
                      setOpen(false);
                      if (onSavedSelect) onSavedSelect(p);
                    }}
                  >
                    <span className="addr-suggest-ic" aria-hidden="true"><ServiceIcon name="bookmark" size={16} /></span>
                    <span className="addr-suggest-text">
                      <strong>{p.name}</strong>
                      <span>{p.address}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {suggest.map((s) => (
              <button
                key={s.placeId || `${s.label}`}
                type="button"
                onClick={() => selectSuggestion(s)}
              >
                <span className="addr-suggest-ic" aria-hidden="true"><ServiceIcon name="pin" size={16} /></span>
                <span className="addr-suggest-text">
                  <strong>{s.short}</strong>
                  <span>{s.label}</span>
                </span>
              </button>
            ))}
            {loading && (
              <p className="addr-suggest-loading">{t("dash.addrinput.searching")}</p>
            )}
            {hasFooter && (
              <div className="addr-suggest-foot">
                {footerRows.map((r, i) => (
                  <button
                    key={`${r.label}-${i}`}
                    type="button"
                    className={r.asButton ? "addr-suggest-btn" : "addr-suggest-row"}
                    disabled={r.disabled}
                    onClick={() => {
                      setOpen(false);
                      r.onClick();
                    }}
                  >
                    <span className="addr-suggest-ic" aria-hidden="true"><ServiceIcon name={r.icon} size={16} /></span>
                    <span className="addr-suggest-text"><strong>{r.label}</strong></span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {loading && variant !== "uber" && <small style={{ color: "#5b6b8c" }}>{t("dash.addrinput.searching")}</small>}
    </div>
  );
}
