"use client";
import { useEffect, useRef, useState } from "react";
import { geocodeAddress } from "../lib/osm";
import ServiceIcon from "./ServiceIcon";

// Input alamat dengan saran dari Nominatim (OpenStreetMap).
// Pencarian di-debounce 500 ms sesuai batas pemakaian wajar Nominatim
// (~1 permintaan/detik). Bila pencarian gagal, saran disembunyikan saja
// dan alamat tetap bisa diketik manual — tidak ada error mentah.
// onSelect dipanggil dengan { label, short, lat, lon } saat saran dipilih.
// Props tambahan (opsional, untuk wizard): icon = nama ikon ServiceIcon
// yang tampil di dalam kolom (titik/kotak ala Uber); inputRef = ref ke
// <input> supaya wizard bisa memindahkan fokus antar-kolom; ariaLabel =
// label aksesibel input bila label visual disembunyikan wizard.
export default function AddressInput({ label, value, onChange, onSelect, placeholder, icon = null, inputRef = null, ariaLabel = null }) {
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
  const firstRun = useRef(true);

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
      setOpen(false);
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
        const results = await geocodeAddress(q);
        setSuggest(results);
        setOpen(results.length > 0);
      } catch {
        setSuggest([]);
        setOpen(false);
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

  return (
    <div className="field">
      <label>{label}</label>
      <div className="addr-wrap" ref={boxRef}>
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
          onFocus={() => suggest.length > 0 && setOpen(true)}
          placeholder={placeholder}
          autoComplete="off"
          aria-label={ariaLabel || label}
        />
        {open && suggest.length > 0 && (
          <div className="addr-suggest">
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
                {s.short}
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {loading && <small style={{ color: "#5b6b8c" }}>Mencari alamat…</small>}
    </div>
  );
}
