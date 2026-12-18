"use client";
import { useEffect, useRef, useState } from "react";
import { geocodeAddress } from "../lib/tomtom";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";

// Input alamat dengan saran dari TomTom (Fuzzy Search).
// Pencarian di-debounce 500 ms (kuota gratis TomTom 2.500 request
// non-tile/hari — jangan boros). Bila pencarian gagal, saran disembunyikan saja
// dan alamat tetap bisa diketik manual — tidak ada error mentah.
// onSelect dipanggil dengan { label, short, lat, lon } saat saran dipilih.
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
// TomTom, dengan judul "Alamat tersimpan", ikon bookmark, nama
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
  // Setelah saran dipilih, nilai input berubah ke label saran — tanpa
  // penanda ini, efek pencarian di bawah akan mencari lagi dan dropdown
  // saran + teks "Mencari alamat…" muncul kembali (glitch).
  const suppressSearch = useRef(false);
  // Saat komponen dipasang ulang (mis. kembali ke Langkah 1 wizard)
  // dengan nilai yang SUDAH terpilih, jangan cari lagi: pencarian
  // ulang itu membuka dropdown saran basi + teks "Mencari alamat…"
  // yang menggantung untuk alamat yang sudah punya titik di peta.
  // HANYA bila nilai AWAL memang sudah >= 3 karakter (inspeksi #10):
  // kolom kosong lalu ketikan pertama mencapai 3 karakter adalah
  // pencarian sungguhan, bukan pemasangan ulang — dulu ketikan
  // pertama itu ikut terlewati karena penanda ini selalu true.
  const firstRun = useRef((value || "").trim().length >= 3);
  // Urutan + pembatalan pencarian (inspeksi #10): tiap perubahan
  // nilai menaikkan nomor urut dan membatalkan fetch sebelumnya,
  // jadi hasil kueri lama yang datang belakangan tidak pernah
  // menimpa saran kueri yang lebih baru.
  const searchSeq = useRef(0);
  const searchAbort = useRef(null);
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
    // Nilai berubah: pencarian sebelumnya (debounce/fetch) tidak
    // berlaku lagi — batalkan dan naikkan nomor urutnya.
    searchSeq.current += 1;
    const seq = searchSeq.current;
    if (searchAbort.current) searchAbort.current.abort();
    searchAbort.current = null;
    // Pilihan saran barusan: jangan cari lagi, jangan tampilkan loading.
    if (suppressSearch.current) {
      suppressSearch.current = false;
      firstRun.current = false;
      setLoading(false);
      setSuggest([]);
      setOpen(false);
      return undefined;
    }
    const q = (value || "").trim();
    if (q.length < 3) {
      setLoading(false);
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
    // Saran kueri sebelumnya dibersihkan sekarang juga, bukan
    // menunggu hasil baru — daftar lama di bawah ketikan baru
    // menyesatkan (titiknya untuk alamat yang berbeda).
    setSuggest([]);
    setLoading(true);
    timer.current = setTimeout(async () => {
      const ctrl = new AbortController();
      searchAbort.current = ctrl;
      try {
        const results = await geocodeAddress(q, ctrl.signal);
        if (searchSeq.current !== seq) return; // sudah digantikan kueri baru
        setSuggest(results);
        setOpen(results.length > 0 || hasFooter);
      } catch {
        if (searchSeq.current !== seq) return;
        setSuggest([]);
        setOpen(hasFooter);
      } finally {
        if (searchSeq.current === seq) setLoading(false);
      }
    }, 500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (searchAbort.current) searchAbort.current.abort();
    };
  }, [value]);

  useEffect(() => {
    function outside(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, []);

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
                key={`${s.lat},${s.lon}`}
                type="button"
                onClick={() => {
                  suppressSearch.current = true;
                  setLoading(false);
                  setSuggest([]);
                  setOpen(false);
                  onChange(s.short);
                  onSelect(s);
                }}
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
      {loading && variant !== "uber" && <small style={{ color: "var(--muted)" }}>{t("dash.addrinput.searching")}</small>}
    </div>
  );
}
