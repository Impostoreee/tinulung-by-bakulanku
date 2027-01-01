"use client";
import { useEffect, useState } from "react";
import TomTomMap from "./TomTomMap";
import ServiceIcon from "./ServiceIcon";
import { reverseGeocode } from "../lib/tomtom";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";

// Panel peta ala dashboard Nujek: peta TomTom full-width di atas,
// dengan tombol mode terang/gelap (ikon bulan saja, tanpa teks) di
// sudut peta. Dipakai bersama oleh QuickOrder (Beranda / Pesan Cepat)
// dan DashboardOrderForm (/dashboard/pesan) supaya polanya sama.
// Chip "Riwayat" DIHAPUS atas perintah Andrea 11 Des 03:02 WIB
// (riwayat tetap bisa dilihat di Aktivitas).
// Penyelarasan referensi (Kelompok F, 11 Des 2026): pill rute,
// tombol mode terang/gelap bundar, dan pill petunjuk pilih titik
// distilkan di ui-trip.css (kelas lama dipertahankan supaya posisi
// wizard tidak berubah); perilaku panel tidak berubah.
//
// Props:
// - pickupPlace / destPlace / route: seperti TomTomMap
// - pickMode: "pickup" | "dest" | "stop:N" | null — bila aktif, ketukan
//   di peta memilih titik itu (geocoding balik TomTom).
// - onPickMode(mode): ganti mode pilih-dari-peta.
// - onPlacePicked(which, place): place = { label, short, lat, lon }.
// - onTextPicked(which, text): untuk riwayat lama tanpa koordinat —
//   hanya isi teks alamat, titiknya dipilih dari saran.
// - routePill: teks pill jarak & waktu, mis. "5,6 km ~8 menit" (null = sembunyikan).
// - showTools: tampilkan tombol "Gelap" di sudut peta
//   (default true — dipakai DashboardOrderForm).
// - darkOnly: tampilkan tombol "Gelap" — dipakai wizard QuickOrder
//   (langkah 4 + pemilih titik di peta) atas permintaan Andrea
//   11 Des 01:35 WIB. (Dulu darkOnly berarti "hanya Gelap tanpa
//   Riwayat"; kini Riwayat sudah dihapus, jadi keduanya sama.)
// - locate: { state: "idle" | "loading", onClick, label } | null —
//   tombol akuratkan lokasi (ikon target, Andrea 11 Des 19:09 WIB)
//   di bawah tombol bulan; hanya wizard yang mengisinya, form
//   dashboard tidak berubah.
// - accuracyCircle / focusPoint: diteruskan ke TomTomMap (lingkaran
//   radius akurasi GPS + geser/zoom ke titik jemput presisi).
export default function OrderMapPanel({
  pickupPlace,
  destPlace,
  route,
  pickMode,
  onPickMode,
  onPlacePicked,
  onTextPicked,
  routePill,
  height = 380,
  showTools = true,
  darkOnly = false,
  fitPadding,
  locate = null,
  accuracyCircle = null,
  focusPoint = null,
}) {
  const { t } = useLanguage();
  const { theme } = useTheme();
  // Peta mengikuti tema global (terang/malam dari Pengaturan, 11 Des 2026);
  // tombol "Gelap" tetap ada sebagai override khusus peta saja.
  const [dark, setDark] = useState(() => theme === "dark");
  useEffect(() => {
    setDark(theme === "dark");
  }, [theme]);
  // Ikon driver online di sekitar titik jemput (ala Gojek, Andrea 11 Des
  // 09:39 WIB) — dimuat dari endpoint bersesi pelanggan, diulang tiap 20
  // detik selama panel tampil. Tanpa titik jemput, tidak ada yang dimuat.
  const [onlineDrivers, setOnlineDrivers] = useState([]);
  useEffect(() => {
    const lat = pickupPlace && Number(pickupPlace.lat);
    const lng = pickupPlace && Number(pickupPlace.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setOnlineDrivers([]);
      return undefined;
    }
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(
          `/api/tinulung/drivers/online?lat=${lat}&lng=${lng}&radius_km=5`
        );
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => null);
        if (!cancelled) setOnlineDrivers(Array.isArray(data?.data?.drivers) ? data.data.drivers : Array.isArray(data?.drivers) ? data.drivers : []);
      } catch {
        if (!cancelled) setOnlineDrivers([]);
      }
    }
    load();
    // Jeda saat tab tersembunyi (performa 12 Des 2026); interval
    // aktif tetap 20 detik, terlihat lagi langsung dimuat ulang.
    const timer = setInterval(() => { if (!document.hidden) load(); }, 20000);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pickupPlace && pickupPlace.lat, pickupPlace && pickupPlace.lon]);

  async function handleMapClick(latlng) {
    if (!pickMode) return;
    const which = pickMode;
    onPickMode(null);
    const place = await reverseGeocode(latlng.lat, latlng.lng);
    onPlacePicked(
      which,
      place || {
        label: `${t("dash.mappanel.mapPoint")} (${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)})`,
        short: t("dash.mappanel.mapPoint"),
        lat: latlng.lat,
        lon: latlng.lng,
      }
    );
  }

  return (
    <div className="order-map">
      <TomTomMap
        pickup={pickupPlace}
        dest={destPlace}
        route={route}
        height={height}
        dark={dark}
        pickMode={pickMode}
        onMapClick={handleMapClick}
        fitPadding={fitPadding}
        onlineDrivers={onlineDrivers}
        accuracyCircle={accuracyCircle}
        focusPoint={focusPoint}
        mono
        smoothDrivers
        animateRoute
      />
      {(showTools || darkOnly) && (
        <div className={`map-tools${locate ? " map-tools--stack" : ""}`}>
          {/* Tombol Gelap ikon saja, tanpa teks (Andrea 11 Des 03:02 WIB):
              bulat 44px, ikon bulan/matahari; posisinya diatur CSS tepat
              di bawah kartu alamat, pojok kanan bawah kartu. */}
          <button
            type="button"
            className="map-tool-btn map-tool-btn--icon"
            onClick={() => setDark((v) => !v)}
            title={t("dash.mappanel.darkTitle")}
            aria-label={t("dash.mappanel.darkTitle")}
            aria-pressed={dark}
          >
            <ServiceIcon name={dark ? "sun" : "moon"} size={20} />
          </button>
          {/* Tombol akuratkan lokasi (Andrea 11 Des 19:09 WIB): ikon
              target yang sama dengan tombol lokasi layar trip,
              lingkaran 44px monokrom di bawah tombol
              bulan. Diketuk -> GPS akurasi tinggi memperbarui titik
              jemput (logika di QuickOrder). Saat memuat ikon
              berdenyut dan tombol nonaktif. */}
          {locate && (
            <button
              type="button"
              className={`map-tool-btn map-tool-btn--icon map-tool-btn--locate${locate.state === "loading" ? " is-loading" : ""}`}
              onClick={locate.onClick}
              disabled={locate.state === "loading"}
              title={locate.label}
              aria-label={locate.label}
              aria-busy={locate.state === "loading"}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="8" /></svg>
            </button>
          )}
        </div>
      )}
      {pickMode && (
        <div className="pick-hint">
          {t("dash.mappanel.pickHint").replace("{which}", pickMode === "pickup" ? t("dash.mappanel.pickup") : typeof pickMode === "string" && pickMode.startsWith("stop:") ? t("order.stopLabel").replace("{n}", String(Number(pickMode.slice(5)) + 1)) : t("dash.mappanel.dest"))}
          <button type="button" onClick={() => onPickMode(null)}>{t("dash.common.cancel")}</button>
        </div>
      )}
      {routePill && <div className="route-pill">{routePill}</div>}
    </div>
  );
}
