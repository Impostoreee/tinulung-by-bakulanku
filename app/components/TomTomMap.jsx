"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM, loadTomTomMap, isTomTomConfigured, tomtomMapStyle, distanceMeters } from "../lib/tomtom";
import { interpolatePoint, prefersReducedMotion, routeSlice, shouldAnimateMove } from "../lib/map-motion";
import { useLanguage } from "./LanguageProvider";

// Peta TomTom: tile raster TomTom dirender MapLibre GL JS (CDN saat
// runtime, tanpa npm install), sekali saja, lalu dipakai ulang oleh
// semua peta. Atribusi "© TomTom" sudah di style tile.
// Marker memakai elemen div sendiri supaya tidak bergantung pada
// gambar marker bawaan yang bisa gagal dimuat dari CDN.
//
// Tanpa API key (NEXT_PUBLIC_TOMTOM_API_KEY belum diset), tampilkan
// pesan "Peta TomTom belum dikonfigurasi" — bukan kotak kosong dan
// bukan crash. Selama MapLibre/tile belum tampil, tampilkan overlay
// "Memuat peta…" supaya tidak ada kotak biru kosong yang terlihat
// rusak; bila gagal, tampilkan pesan ramah + tombol muat ulang.

function dotElement(color, label, ring = "#fff") {
  const el = document.createElement("div");
  el.className = "tt-dot-marker";
  el.innerHTML = `<span title="${label}" style="display:block;width:18px;height:18px;border-radius:50%;background:${color};border:3px solid ${ring};box-shadow:0 1px 6px rgba(0,0,0,.4)"></span>`;
  return el;
}

// Palet peta. mono=true HANYA customer rebuild monokrom (prop mono
// dari pemanggil customer, atau terdeteksi dari leluhur
// .rb-customer): pin jemput/tujuan hitam-putih, rute hitam/putih,
// titik lokasi hitam ring putih (malam kebalikannya). Tanpa mono
// (portal driver/merchant) palet biru lama TIDAK berubah.
function mapPalette(mono, dark) {
  if (!mono) {
    return {
      pickup: "#274BA7", dest: "#1B9BFF", dot: "#1B9BFF", self: "#1B9BFF",
      halo: "rgba(27,155,255,.25)", haloSoft: "rgba(27,155,255,.2)",
      ring: "#fff", inner: "#fff", route: null, casing: "#ffffff",
      accuracyFill: "#1b9bff", accuracyLine: "#274ba7", driver: "#274ba7",
    };
  }
  return dark
    ? {
      pickup: "#ffffff", dest: "#ffffff", dot: "#ffffff", self: "#ffffff",
      halo: "rgba(255,255,255,.22)", haloSoft: "rgba(255,255,255,.18)",
      ring: "#111111", inner: "#111111", route: "#ffffff", casing: "#111111",
      accuracyFill: "#ffffff", accuracyLine: "#ffffff", driver: "#ffffff",
    }
    : {
      pickup: "#111111", dest: "#111111", dot: "#111111", self: "#111111",
      halo: "rgba(17,17,17,.16)", haloSoft: "rgba(17,17,17,.12)",
      ring: "#ffffff", inner: "#ffffff", route: "#111111", casing: "#ffffff",
      accuracyFill: "#111111", accuracyLine: "#111111", driver: "#111111",
    };
}

// Pin jemput tetes panah naik + halo, tujuan tetes titik tengah,
// dot Beranda — warna dari palet (mono customer / biru driver).
function previewPinElement(kind, label, pal = mapPalette(false, false)) {
  const el = document.createElement("div");
  el.className = `tt-pin-marker tt-pin-marker--${kind}`;
  el.setAttribute("title", label || "");
  if (kind === "dot") {
    el.style.width = "44px";
    el.style.height = "44px";
    el.style.zIndex = "5";
    el.style.pointerEvents = "none";
    el.innerHTML =
      `<span style="display:block;width:44px;height:44px;border-radius:50%;background:${pal.halo};position:relative">` +
      `<span style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:22px;height:22px;border-radius:50%;background:${pal.dot};border:4px solid ${pal.ring};box-sizing:border-box;box-shadow:0 1px 6px rgba(0,0,0,.35)"></span></span>`;
    return el;
  }
  // Titik lokasi sendiri driver (Andrea 12 Des 19:01 WIB: besarkan
  // lagi) — lapis DOM seukuran terlihat layer GeoJSON tt-self-*:
  // halo diameter 60px (radius 30), cincin putih diameter 36px
  // (radius 18), inti biru+stroke putih diameter 33px (radius inti
  // 14 + stroke 5 yang menstraddle tepi, biru terlihat radius
  // 11,5px sama seperti GeoJSON). Terpisah dari kind "dot" supaya
  // dot jemput pelanggan tidak ikut membesar.
  if (kind === "self") {
    el.style.width = "60px";
    el.style.height = "60px";
    el.style.zIndex = "5";
    el.style.pointerEvents = "none";
    el.innerHTML =
      `<span style="display:block;width:60px;height:60px;border-radius:50%;background:${pal.halo};position:relative">` +
      `<span style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:36px;height:36px;border-radius:50%;background:${pal.ring}"></span>` +
      `<span style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:33px;height:33px;border-radius:50%;background:${pal.self};border:5px solid ${pal.ring};box-sizing:border-box;box-shadow:0 1px 8px rgba(0,0,0,.4)"></span></span>`;
    return el;
  }
  if (kind === "pickup") {
    el.innerHTML =
      '<svg width="44" height="46" viewBox="-22 -38 44 46" aria-hidden="true">' +
      `<circle r="20" fill="${pal.haloSoft}"/>` +
      `<path d="M0 6C-13-8-15-14-15-21a15 15 0 1 1 30 0c0 7-2 13-15 27Z" fill="${pal.pickup}" stroke="${pal.ring}" stroke-width="2.5"/>` +
      `<path d="M0-28v13m-5-5 5-5 5 5" stroke="${pal.inner}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return el;
  }
  el.innerHTML =
    '<svg width="34" height="48" viewBox="-17 -40 34 48" aria-hidden="true">' +
    `<path d="M0 8C-14-8-16-15-16-23a16 16 0 1 1 32 0c0 8-2 15-16 31Z" fill="${pal.dest}" stroke="${pal.ring}" stroke-width="2.5"/>` +
    `<circle cy="-23" r="6" fill="${pal.inner}"/></svg>`;
  return el;
}

// Ikon kendaraan kecil di peta pelanggan (ala Gojek, Andrea 11 Des
// 09:39 WIB): lingkaran biru Tinulung 30px berisi ikon kendaraan putih
// (jalur SVG yang sama dengan ServiceIcon: motor / mobil / truk).
// Hanya ikon — tanpa nama, plat, atau data driver lain.
const DRIVER_ICON_PATHS = {
  MOTOR:
    '<circle cx="5.5" cy="17.5" r="3"/><circle cx="18.5" cy="17.5" r="3"/><path d="M8.5 17.5h7"/><path d="M15.5 17.5 13 9h-2.5"/><path d="M10.5 9 8 17.5"/><path d="M13 9l3.5 3h2"/>',
  MOBIL:
    '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  TRUCK:
    '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
};

function driverIconElement(vehicleType, pal = mapPalette(false, false)) {
  const kind = vehicleType === "MOBIL" ? "MOBIL" : vehicleType === "MOTOR" ? "MOTOR" : "TRUCK";
  const el = document.createElement("div");
  el.className = "tt-driver-marker";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML =
    `<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:${pal.driver};border:2px solid ${pal.ring};box-shadow:0 1px 6px rgba(0,0,0,.45)">` +
    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${pal.inner}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${DRIVER_ICON_PATHS[kind]}</svg></span>`;
  return el;
}

// Lingkaran radius akurasi GPS (meter asli dari coords.accuracy)
// sebagai poligon GeoJSON di sekitar titik jemput — jujur soal
// seberapa tepat titiknya, bukan hiasan.
function accuracyCircleCoords(lat, lon, radiusM) {
  const pts = [];
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= 64; i += 1) {
    const a = (i / 64) * Math.PI * 2;
    pts.push([lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
  }
  return pts;
}

// Props: pickup / dest = { lat, lon, label } | null, route = [[lat, lon]] | null
// dark = pakai tile gelap (TomTom night)
// pickMode = "pickup" | "dest" | null — bila aktif, ketukan di peta
// memanggil onMapClick({ lat, lng }) untuk memilih titik dari peta.
// accuracyCircle = { lat, lon, radiusM } | null — lingkaran radius
// akurasi GPS di sekitar titik jemput (Andrea 11 Des 19:09 WIB).
// focusPoint = { lat, lon, nonce } | null — nonce baru menggeser/
// zoom peta ke titik itu (titik jemput hasil akuratkan lokasi) dan
// menahan kamera di sana: gambar ulang marker/rute berikutnya tidak
// menarik kamera kembali ke seluruh rute selama titik jemput masih
// titik fokus itu.
// preserveCamera + cameraKey (inspeksi 11 Des 2026 temuan 17, dipakai
// /lacak): kamera hanya di-fit saat titik/rute pertama tampil atau
// cameraKey berubah (mis. status trip) — polling posisi driver yang
// menggambar ulang marker tidak me-reset zoom/geser manual. Tanpa
// preserveCamera perilaku lama tidak berubah (wizard pemesanan).
// centerPinRatio (opt-in, hanya layar Set lokasi jemput T-Bike/T-Car):
// ujung pin visual tetap di rasio tinggi layar itu (0.33, di atas
// sheet bawah), jadi padding bawah peta sebesar (1 - 2*ratio) tinggi
// kontainer menggeser pusat tampak MapLibre ke titik pin yang sama.
// Tanpa ini initialCenter/focusPoint/getCenter berada di 50% layar
// dan pin menunjuk jalan lain dari koordinat terpilih (uji Diioskyy
// 1 Jan 2027: GPS+label Jalan Anggrek benar, pin meleset ke utara).
// onMoveEnd menerima (koordinat titik pin, { user, dragged }):
// gerakan programatik (flyTo GPS, resize, padding) tidak punya
// originalEvent, gerakan seret pengguna punya — pemanggil hanya
// menandai titik manual untuk seretan pengguna sungguhan.
export default function TomTomMap({ pickup, dest, route, height = 340, dark = false, pickMode = null, onMapClick, fitPadding = 40, onlineDrivers = [], accuracyCircle = null, focusPoint = null, preserveCamera = false, cameraKey = null, oneFingerPan = false, hideControls = false, onMoveEnd = null, onUserMoveStart = null, centerPinRatio = null, refitNonce = null, centerOnce = false, initialCenter = null, initialZoom = null, pinStyle = null, selfLocation = null, selfCompact = false, pulsePoint = null, mono = null, smoothDrivers = false, animateRoute = false }) {
  const { t, lang } = useLanguage();
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const clickRef = useRef(null);
  const moveEndRef = useRef(null);
  moveEndRef.current = onMoveEnd;
  const userMoveStartRef = useRef(null);
  userMoveStartRef.current = onUserMoveStart;
  const centerPinRatioRef = useRef(null);
  centerPinRatioRef.current = Number.isFinite(Number(centerPinRatio)) && Number(centerPinRatio) > 0 && Number(centerPinRatio) < 0.5
    ? Number(centerPinRatio) : null;
  // Seretan pengguna yang sedang berlangsung (dragstart ber-
  // originalEvent) — dibaca moveend berikutnya lalu direset.
  const userDraggedRef = useRef(false);
  // Pengguna sedang menyentuh peta (seret/cubit): gerak kamera
  // programatik ditahan supaya tidak melawan jari (jumping).
  const userInteractingRef = useRef(false);
  const refitSeenRef = useRef(null);
  const fitPaddingRef = useRef(fitPadding);
  fitPaddingRef.current = fitPadding;
  clickRef.current = onMapClick;
  const pickRef = useRef(null);
  pickRef.current = pickMode;
  const [status, setStatus] = useState(() => (isTomTomConfigured() ? "loading" : "not-configured"));
  // mono: prop eksplisit menang; tanpa prop, deteksi leluhur
  // .rb-customer (customer) — portal driver/merchant tidak punya
  // leluhur itu, jadi tampilannya tetap biru lama.
  const [monoAuto, setMonoAuto] = useState(false);
  const monoOn = mono != null ? Boolean(mono) : monoAuto;
  const pal = mapPalette(monoOn, dark);
  const palRef = useRef(pal);
  palRef.current = pal;
  const [mapReady, setMapReady] = useState(false);
  // Nonce fokus terakhir yang sudah diterapkan — selama titik jemput
  // masih titik fokus ini, efek marker/rute tidak menggerakkan kamera.
  const focusHoldRef = useRef(null);
  // Kunci fit kamera terakhir (preserveCamera): fit hanya bila berubah.
  const fittedKeyRef = useRef(null);
  // Kunci kamera terakhir (jemput/tujuan/cameraKey): gambar ulang
  // marker karena driver online/palet tema berubah TIDAK boleh
  // menarik kamera kembali (geser manual pengguna hilang).
  const lastCamKeyRef = useRef(null);
  const centeredOnceRef = useRef(false);
  // Titik biru lokasi sendiri (Andrea 12 Des 18:18 WIB): marker
  // persisten terpisah dari marker pickup/dest yang digambar ulang,
  // supaya tidak hilang saat tab/zoom/geser dan bergerak mengikuti
  // posisi terbaru (cache/GPS/heartbeat).
  const selfMarkerRef = useRef(null);
  const pulseMarkerRef = useRef(null);
  // Batch poles 3 (opt-in customer): marker driver persisten yang
  // diinterpolasi antar update + animasi garis rute progresif.
  // Tanpa prop ini perilaku lama (gambar ulang) tidak berubah.
  const driverMarkersRef = useRef(new Map());
  const driverAnimRef = useRef(new Map());
  const routeAnimRef = useRef(null);

  useEffect(() => {
    if (mono == null && elRef.current?.closest?.(".rb-customer")) setMonoAuto(true);
    if (!isTomTomConfigured()) {
      setStatus("not-configured");
      return undefined;
    }
    let cancelled = false;
    let map = null;
    loadTomTomMap()
      .then((maplibregl) => {
        if (cancelled || !elRef.current || mapRef.current) return;
        // Padding bawah menyelaraskan pusat tampak dengan ujung pin
        // tetap (centerPinRatio) sejak frame pertama, supaya
        // initialCenter tampil tepat di bawah ujung pin.
        const pinRatio = centerPinRatioRef.current;
        const pinPadding = pinRatio
          ? { top: 0, bottom: Math.round(Math.max(0, 1 - 2 * pinRatio) * (elRef.current.clientHeight || 0)), left: 0, right: 0 }
          : null;
        map = new maplibregl.Map({
          container: elRef.current,
          style: tomtomMapStyle(),
          center: initialCenter ? [initialCenter.lon, initialCenter.lat] : [MADIUN_CENTER.lon, MADIUN_CENTER.lat],
          zoom: initialZoom ?? MADIUN_ZOOM,
          ...(pinPadding ? { padding: pinPadding } : {}),
          // oneFingerPan (T-Bike/T-Car pratinjau): peta digeser satu
          // jari seperti aplikasi ojek; pemakai lama tetap dua jari.
          cooperativeGestures: !oneFingerPan,
          minZoom: oneFingerPan ? 8 : 10,
          maxZoom: 18,
          renderWorldCopies: false,
          fadeDuration: 0,
          locale: lang === "en" ? undefined : {
            "CooperativeGesturesHandler.WindowsHelpText": "Tekan Ctrl + gulir untuk memperbesar peta",
            "CooperativeGesturesHandler.MacHelpText": "Tekan ⌘ + gulir untuk memperbesar peta",
            "CooperativeGesturesHandler.MobileHelpText": "Gunakan dua jari untuk menggerakkan peta",
          },
        });
        if (!hideControls) {
          map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
        }
        map.on("dragstart", (e) => {
          if (!e?.originalEvent) return;
          userDraggedRef.current = true;
          userInteractingRef.current = true;
          if (userMoveStartRef.current) userMoveStartRef.current();
        });
        map.on("dragend", () => { userInteractingRef.current = false; });
        map.on("zoomstart", (e) => {
          if (e?.originalEvent) userInteractingRef.current = true;
        });
        map.on("zoomend", () => { userInteractingRef.current = false; });
        map.on("moveend", (e) => {
          const dragged = userDraggedRef.current;
          userDraggedRef.current = false;
          if (!moveEndRef.current) return;
          // Koordinat terpilih = titik di bawah ujung pin tetap,
          // bukan pusat geometris layar. Dengan padding di atas
          // keduanya sama; unproject menjaga kesamaan itu walau
          // padding berubah karena resize.
          const ratio = centerPinRatioRef.current;
          const el = elRef.current;
          const c = ratio && el
            ? map.unproject([el.clientWidth / 2, el.clientHeight * ratio])
            : map.getCenter();
          moveEndRef.current(
            { lat: c.lat, lng: c.lng },
            { user: Boolean(e?.originalEvent), dragged },
          );
        });
        map.on("click", (e) => {
          if (clickRef.current && pickRef.current) {
            clickRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
          }
        });
        let readyShown = false;
        const showReady = () => {
          if (cancelled || readyShown) return;
          readyShown = true;
          map.resize();
          setStatus("ready");
          setMapReady(true);
        };
        map.on("load", showReady);
        // Overlay "Memuat peta…" hilang begitu ubin pertama benar-
        // benar tampil, tidak menunggu seluruh ubin selesai
        // (foto Andrea 18 Des 2026 19:18 WIB: peta terasa lama
        // karena overlay menutup ubin yang sudah terunduh sebagian).
        map.on("sourcedata", (e) => {
          if ((e.sourceId === "tt-day" || e.sourceId === "tt-night") && e.isSourceLoaded) {
            showReady();
          }
        });
        // Wadah berubah ukuran sesudah layout (sheet/panel): tile
        // harus memenuhi wadah, bukan tertinggal persegi tengah.
        // Putaran 3 (video Andrea): cubit zoom keluar di Safari
        // menyusutkan kanvas jadi kotak kecil di tengah — visual
        // viewport berubah sesaat saat pinch dan ResizeObserver
        // wadah tidak selalu menangkap pulihnya. Dengarkan juga
        // visualViewport/orientasi dan periksa sesudah zoomend:
        // kanvas yang tidak sama ukuran wadah di-resize ulang.
        const resizeIfMismatch = () => {
          try {
            const el = elRef.current;
            const canvas = map.getCanvas();
            if (!el || !canvas) return;
            if (Math.abs(canvas.clientWidth - el.clientWidth) > 1 ||
                Math.abs(canvas.clientHeight - el.clientHeight) > 1) {
              map.resize();
            }
          } catch { /* peta sudah dilepas */ }
        };
        map.on("zoomend", resizeIfMismatch);
        if (typeof window !== "undefined") {
          window.addEventListener("orientationchange", resizeIfMismatch);
          window.visualViewport?.addEventListener("resize", resizeIfMismatch);
          map.once("remove", () => {
            window.removeEventListener("orientationchange", resizeIfMismatch);
            window.visualViewport?.removeEventListener("resize", resizeIfMismatch);
          });
        }
        if (typeof ResizeObserver !== "undefined" && elRef.current) {
          const ro = new ResizeObserver(() => {
            try {
              map.resize();
              // Tinggi berubah (rotasi, bilah browser): padding pin
              // dihitung ulang supaya ujung pin tetap di pusat
              // tampak. moveend yang timbul programatik (tanpa
              // originalEvent), jadi tidak menandai titik manual.
              const ratio = centerPinRatioRef.current;
              const el = elRef.current;
              if (ratio && el && typeof map.setPadding === "function") {
                map.setPadding({
                  top: 0,
                  bottom: Math.round(Math.max(0, 1 - 2 * ratio) * (el.clientHeight || 0)),
                  left: 0,
                  right: 0,
                });
              }
            } catch { /* peta sudah dilepas */ }
          });
          ro.observe(elRef.current);
          map.once("remove", () => ro.disconnect());
        }
        map.on("error", () => {
          if (!cancelled) setStatus("failed");
        });
        mapRef.current = map;
      })
      .catch(() => {
        if (!cancelled) setStatus("failed");
      });
    return () => {
      cancelled = true;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      if (selfMarkerRef.current) { selfMarkerRef.current.remove(); selfMarkerRef.current = null; }
      if (pulseMarkerRef.current) { pulseMarkerRef.current.remove(); pulseMarkerRef.current = null; }
      driverAnimRef.current.forEach((id) => cancelAnimationFrame(id));
      driverAnimRef.current.clear();
      driverMarkersRef.current.forEach((m) => m.remove());
      driverMarkersRef.current.clear();
      if (routeAnimRef.current) cancelAnimationFrame(routeAnimRef.current);
      if (map) {
        map.remove();
        map = null;
      }
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Warna peta customer mengikuti contoh Andrea (18 Des 2026
  // 19:20 WIB): terang biru-abu muda, jalan biru keabuan, sungai
  // biru, taman hijau muda — bukan grayscale total lagi. Filter
  // hanya kanvas; marker DOM di atasnya tidak ikut terfilter.
  // Malam: tile night dilembutkan saturasinya saja.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    try {
      map.getCanvas().style.filter = monoOn
        ? dark
          ? "saturate(0.55) brightness(0.98)"
          : "saturate(0.8) brightness(1.05) contrast(0.95)"
        : "";
    } catch { /* kanvas sudah dilepas */ }
  }, [monoOn, dark, mapReady]);

  // Ganti tile terang/gelap tanpa membuat ulang peta.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    // Satu layer visible saja (lihat tomtomMapStyle): ubin mode
    // yang tidak aktif tidak diunduh.
    if (map.getLayer("tt-day")) map.setLayoutProperty("tt-day", "visibility", dark ? "none" : "visible");
    if (map.getLayer("tt-night")) map.setLayoutProperty("tt-night", "visibility", dark ? "visible" : "none");
  }, [dark, mapReady]);

  // Akuratkan lokasi: geser/zoom peta ke titik jemput presisi.
  // Dideklarasikan SEBELUM efek marker/rute supaya penahan kamera
  // sudah terpasang saat efek itu menggambar ulang di commit yang sama.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !focusPoint || !focusPoint.nonce) return;
    if (focusHoldRef.current === focusPoint.nonce) return;
    focusHoldRef.current = focusPoint.nonce;
    // Pengguna sedang menyentuh peta: jangan lawan jarinya.
    if (userInteractingRef.current) return;
    const c = map.getCenter();
    // Sudah di titik itu (<2 m): kamera diam, tidak ada animasi.
    if (distanceMeters({ lat: c.lat, lon: c.lng }, focusPoint) < 2) return;
    // Ease pendek sekali, zoom pengguna dipertahankan (flyTo lama
    // memaksa zoom <=16 tiap update GPS: peta terasa jumping
    // masuk-keluar). Zoom hanya dinaikkan bila masih terlalu jauh.
    map.easeTo({
      center: [focusPoint.lon, focusPoint.lat],
      ...(map.getZoom() < 15.5 ? { zoom: 15.5 } : {}),
      duration: 450,
    });
  }, [focusPoint, mapReady]);

  // Tombol target T-Bike/T-Car: nonce baru = fit ulang seluruh rute
  // (reset geser manual), tanpa mengubah marker/rute.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !refitNonce) return;
    if (refitSeenRef.current === refitNonce) return;
    refitSeenRef.current = refitNonce;
    fittedKeyRef.current = null;
    lastCamKeyRef.current = null;
    const pts = [];
    if (pickup) pts.push([pickup.lon, pickup.lat]);
    if (dest) pts.push([dest.lon, dest.lat]);
    if (route && route.length > 1) route.forEach(([lat, lon]) => pts.push([lon, lat]));
    if (pts.length >= 2) {
      const lons = pts.map((p) => p[0]);
      const lats = pts.map((p) => p[1]);
      map.fitBounds(
        [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        { padding: fitPaddingRef.current, duration: 500 },
      );
    } else if (pts.length === 1) {
      map.flyTo({ center: pts[0], zoom: 15, duration: 500 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refitNonce, mapReady]);

  // Titik lokasi sendiri (putaran 6, video Andrea 18:44 WIB): yang
  // tampil di HP hanya lingkaran akurasi mungil — marker DOM 44px
  // tidak terlihat di Safari walau elemennya benar (terbukti render
  // lokal MapLibre). Titik kini DIGAMBAR peta sendiri sebagai layer
  // GeoJSON circle (radius piksel layar, tidak menyusut saat zoom):
  // halo 30px + cincin putih 18px + inti biru 14px stroke putih 5px
  // (Andrea 12 Des 19:01 WIB: besarkan lagi dari 22/13/10), selalu
  // di atas lingkaran akurasi. Marker DOM "self" dipertahankan
  // sebagai lapis kedua seukuran terlihat sama (60/36/33px).
  // Kamera hanya dipusatkan sekali (centerOnce).
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.maplibregl) return;
    const valid = selfLocation && Number.isFinite(Number(selfLocation.lat)) && Number.isFinite(Number(selfLocation.lon));
    const data = valid
      ? { type: "Feature", geometry: { type: "Point", coordinates: [Number(selfLocation.lon), Number(selfLocation.lat)] } }
      : { type: "FeatureCollection", features: [] };
    try {
      if (map.getSource("tt-self")) {
        map.getSource("tt-self").setData(data);
      } else {
        map.addSource("tt-self", { type: "geojson", data });
      }
      // selfCompact (layar Set lokasi jemput): titik posisi kecil
      // supaya tidak menutupi ujung pin; layar lain ukuran lama.
      const selfR = selfCompact ? { halo: 17, white: 10, core: 7, stroke: 3 } : { halo: 30, white: 18, core: 14, stroke: 5 };
      if (!map.getLayer("tt-self-halo")) {
        map.addLayer({ id: "tt-self-halo", type: "circle", source: "tt-self", paint: { "circle-radius": selfR.halo, "circle-color": pal.self, "circle-opacity": 0.28 } });
        map.addLayer({ id: "tt-self-white", type: "circle", source: "tt-self", paint: { "circle-radius": selfR.white, "circle-color": pal.ring, "circle-opacity": 1 } });
        map.addLayer({ id: "tt-self-core", type: "circle", source: "tt-self", paint: { "circle-radius": selfR.core, "circle-color": pal.self, "circle-opacity": 1, "circle-stroke-color": pal.ring, "circle-stroke-width": selfR.stroke } });
      } else {
        // Layer dari versi sebelumnya dalam sesi yang sama: paksa
        // ukuran baru, jangan tertahan radius lama.
        map.setPaintProperty("tt-self-halo", "circle-radius", selfR.halo);
        map.setPaintProperty("tt-self-white", "circle-radius", selfR.white);
        map.setPaintProperty("tt-self-core", "circle-radius", selfR.core);
        map.setPaintProperty("tt-self-core", "circle-stroke-width", selfR.stroke);
        map.setPaintProperty("tt-self-halo", "circle-color", pal.self);
        map.setPaintProperty("tt-self-white", "circle-color", pal.ring);
        map.setPaintProperty("tt-self-core", "circle-color", pal.self);
        map.setPaintProperty("tt-self-core", "circle-stroke-color", pal.ring);
      }
      // Selalu paling atas: lingkaran akurasi yang digambar ulang
      // efek marker tidak boleh menutup titik lokasi.
      ["tt-self-halo", "tt-self-white", "tt-self-core"].forEach((id) => {
        if (map.getLayer(id)) map.moveLayer(id);
      });
    } catch { /* style belum siap: efek berikutnya memasang lagi */ }
    if (!valid) {
      if (selfMarkerRef.current) { selfMarkerRef.current.remove(); selfMarkerRef.current = null; }
      return;
    }
    if (selfCompact) {
      // Titik ringkas cukup layer GeoJSON; marker DOM 60px akan
      // menutupi ujung pin jemput.
      if (selfMarkerRef.current) { selfMarkerRef.current.remove(); selfMarkerRef.current = null; }
      return;
    }
    const selfPalKey = `${pal.self}|${pal.ring}`;
    if (selfMarkerRef.current && selfMarkerRef.current.__palKey !== selfPalKey) {
      selfMarkerRef.current.remove();
      selfMarkerRef.current = null;
    }
    if (!selfMarkerRef.current) {
      selfMarkerRef.current = new window.maplibregl.Marker({
        element: previewPinElement("self", selfLocation.label || "", pal),
        anchor: "center",
      }).setLngLat([Number(selfLocation.lon), Number(selfLocation.lat)]).addTo(map);
      selfMarkerRef.current.__palKey = selfPalKey;
    } else {
      selfMarkerRef.current.setLngLat([Number(selfLocation.lon), Number(selfLocation.lat)]);
    }
    if (centerOnce && !centeredOnceRef.current) {
      centeredOnceRef.current = true;
      map.setCenter([Number(selfLocation.lon), Number(selfLocation.lat)]);
      if (map.getZoom() < 15.5) map.setZoom(15.5);
    }
  }, [selfLocation, selfCompact, mapReady, centerOnce, monoOn, dark]);

  // Denyut radar mencari driver (video 20:22 WIB): marker MapLibre
  // di KOORDINAT jemput, bukan lapisan tetap di tengah layar —
  // saat peta digeser denyut bergerak bersama pin jemput.
  const pulseKey = pulsePoint && Number.isFinite(Number(pulsePoint.lat)) && Number.isFinite(Number(pulsePoint.lon))
    ? `${pulsePoint.lat},${pulsePoint.lon}` : "";
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.maplibregl) return;
    if (!pulseKey) {
      if (pulseMarkerRef.current) { pulseMarkerRef.current.remove(); pulseMarkerRef.current = null; }
      driverAnimRef.current.forEach((id) => cancelAnimationFrame(id));
      driverAnimRef.current.clear();
      driverMarkersRef.current.forEach((m) => m.remove());
      driverMarkersRef.current.clear();
      if (routeAnimRef.current) cancelAnimationFrame(routeAnimRef.current);
      return;
    }
    const [lat, lon] = pulseKey.split(",").map(Number);
    if (!pulseMarkerRef.current) {
      const el = document.createElement("div");
      el.className = `tt-pulse-marker${palRef.current.route ? " tt-pulse-marker--mono" : ""}`;
      el.setAttribute("aria-hidden", "true");
      el.innerHTML = "<span></span><span></span><span></span>";
      pulseMarkerRef.current = new window.maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([lon, lat]).addTo(map);
    } else {
      pulseMarkerRef.current.setLngLat([lon, lat]);
    }
  }, [pulseKey, mapReady]);

  // Kunci nilai untuk efek marker/rute di bawah.
  const pickupKey = pickup ? `${pickup.lat},${pickup.lon},${pickup.label || ""}` : "";
  const destKey = dest ? `${dest.lat},${dest.lon},${dest.label || ""}` : "";
  const routeKey = route && route.length > 1
    ? `${route.length}:${route[0]}:${route[Math.floor(route.length / 2)]}:${route[route.length - 1]}` : "";
  const driversKey = (Array.isArray(onlineDrivers) ? onlineDrivers : [])
    .map((d) => `${d?.lat},${d?.lng},${d?.vehicle_type}`).join(";");

  // Marker driver halus (opt-in smoothDrivers, layar customer):
  // marker persisten per indeks+jenis kendaraan, posisi
  // diinterpolasi ~900 ms antar update. Lompatan jauh snap,
  // reduced-motion snap, animasi dibatalkan saat unmount/update baru.
  useEffect(() => {
    const map = mapRef.current;
    if (!smoothDrivers || !mapReady || !map || typeof window === "undefined" || !window.maplibregl) return undefined;
    const list = (Array.isArray(onlineDrivers) ? onlineDrivers : [])
      .filter((d) => d && Number.isFinite(d.lat) && Number.isFinite(d.lng));
    const seen = new Set();
    list.forEach((d, i) => {
      const key = `${i}:${d.vehicle_type || ""}`;
      seen.add(key);
      const to = { lat: d.lat, lon: d.lng };
      let marker = driverMarkersRef.current.get(key);
      if (!marker) {
        marker = new window.maplibregl.Marker({ element: driverIconElement(d.vehicle_type, palRef.current), anchor: "center" })
          .setLngLat([to.lon, to.lat]).addTo(map);
        marker.__pos = to;
        driverMarkersRef.current.set(key, marker);
        return;
      }
      const from = marker.__pos || to;
      if (driverAnimRef.current.has(key)) cancelAnimationFrame(driverAnimRef.current.get(key));
      if (prefersReducedMotion() || !shouldAnimateMove(from, to)) {
        marker.setLngLat([to.lon, to.lat]);
        marker.__pos = to;
        return;
      }
      const start = performance.now();
      const duration = 900;
      const step = (now) => {
        const p = Math.min(1, (now - start) / duration);
        const cur = interpolatePoint(from, to, p);
        marker.setLngLat([cur.lon, cur.lat]);
        marker.__pos = cur;
        if (p < 1) driverAnimRef.current.set(key, requestAnimationFrame(step));
        else { marker.__pos = to; driverAnimRef.current.delete(key); }
      };
      driverAnimRef.current.set(key, requestAnimationFrame(step));
    });
    driverMarkersRef.current.forEach((marker, key) => {
      if (!seen.has(key)) {
        if (driverAnimRef.current.has(key)) cancelAnimationFrame(driverAnimRef.current.get(key));
        driverAnimRef.current.delete(key);
        marker.remove();
        driverMarkersRef.current.delete(key);
      }
    });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driversKey, smoothDrivers, mapReady, monoOn, dark]);

  const accuracyKey = accuracyCircle
    ? `${accuracyCircle.lat},${accuracyCircle.lon},${Math.ceil(accuracyCircle.radiusM)}` : "";
  const focusNonce = focusPoint?.nonce || null;

  // Lingkaran akurasi diperbarui lewat setData pada source yang
  // sama, bukan hapus+buat ulang layer tiap update GPS (kedip
  // jumping). Radius dibulatkan ke meter penuh di kunci efek.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    const valid = accuracyCircle && Number.isFinite(accuracyCircle.radiusM) && accuracyCircle.radiusM > 0;
    const data = valid
      ? {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [accuracyCircleCoords(accuracyCircle.lat, accuracyCircle.lon, Math.ceil(accuracyCircle.radiusM))],
          },
        }
      : { type: "FeatureCollection", features: [] };
    try {
      if (map.getSource("tt-accuracy")) {
        map.getSource("tt-accuracy").setData(data);
      } else {
        map.addSource("tt-accuracy", { type: "geojson", data });
      }
      const accEmphasis = centerPinRatio != null;
      if (!map.getLayer("tt-accuracy-fill")) {
        map.addLayer({ id: "tt-accuracy-fill", type: "fill", source: "tt-accuracy", paint: { "fill-color": pal.accuracyFill, "fill-opacity": accEmphasis ? 0.18 : 0.15 } });
        map.addLayer({ id: "tt-accuracy-line", type: "line", source: "tt-accuracy", paint: { "line-color": pal.accuracyLine, "line-width": accEmphasis ? 2 : 1.5, "line-opacity": accEmphasis ? 0.7 : 0.55 } });
      } else {
        map.setPaintProperty("tt-accuracy-fill", "fill-color", pal.accuracyFill);
        map.setPaintProperty("tt-accuracy-fill", "fill-opacity", accEmphasis ? 0.18 : 0.15);
        map.setPaintProperty("tt-accuracy-line", "line-color", pal.accuracyLine);
        map.setPaintProperty("tt-accuracy-line", "line-width", accEmphasis ? 2 : 1.5);
        map.setPaintProperty("tt-accuracy-line", "line-opacity", accEmphasis ? 0.7 : 0.55);
      }
      ["tt-self-halo", "tt-self-white", "tt-self-core"].forEach((id) => {
        if (map.getLayer(id)) map.moveLayer(id);
      });
    } catch { /* style belum siap: efek berikutnya memasang lagi */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accuracyKey, mapReady, monoOn, dark]);

  // Gambar marker + rute, lalu pindah/zoom peta ke titik/rute.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.maplibregl) return;
    const maplibregl = window.maplibregl;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    if (map.getLayer("tt-route-blue")) map.removeLayer("tt-route-blue");
    if (map.getLayer("tt-route-casing")) map.removeLayer("tt-route-casing");
    if (map.getSource("tt-route")) map.removeSource("tt-route");
    // Lingkaran akurasi diurus efek setData tersendiri di atas;
    // sengaja TIDAK masuk bounds: kamera tidak melebar karenanya.
    const bounds = [];
    if (pickup) {
      const m = new maplibregl.Marker({
        element: pinStyle === "preview" ? previewPinElement("pickup", pickup.label || t("dash.map.pickupLabel"), pal)
          : pinStyle === "dot" ? previewPinElement("dot", pickup.label || t("dash.map.pickupLabel"), pal)
          : dotElement(pal.pickup, t("dash.map.pickupLabel"), pal.ring),
        anchor: pinStyle === "preview" ? "bottom" : "center",
      })
        .setLngLat([pickup.lon, pickup.lat])
        .addTo(map);
      markersRef.current.push(m);
      bounds.push([pickup.lon, pickup.lat]);
    }
    if (dest) {
      const m = new maplibregl.Marker({
        element: pinStyle === "preview" ? previewPinElement("dest", dest.label || t("dash.map.destLabel"), pal)
          : dotElement(pal.dest, t("dash.map.destLabel"), pal.ring),
        anchor: pinStyle === "preview" ? "bottom" : "center",
      })
        .setLngLat([dest.lon, dest.lat])
        .addTo(map);
      markersRef.current.push(m);
      bounds.push([dest.lon, dest.lat]);
    }
    // Ikon driver online di sekitar titik jemput (hanya ikon, tanpa
    // nama/plat). Sengaja TIDAK masuk bounds — peta tidak ikut
    // melebar/zoom-out hanya karena ada driver di tepi radius.
    (smoothDrivers ? [] : (Array.isArray(onlineDrivers) ? onlineDrivers : [])).forEach((d) => {
      if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lng)) return;
      const m = new maplibregl.Marker({ element: driverIconElement(d.vehicle_type, pal), anchor: "center" })
        .setLngLat([d.lng, d.lat])
        .addTo(map);
      markersRef.current.push(m);
    });
    if (routeAnimRef.current) { cancelAnimationFrame(routeAnimRef.current); routeAnimRef.current = null; }
    if (route && route.length > 1) {
      const coords = route.map(([lat, lon]) => [lon, lat]);
      const progressive = animateRoute && !prefersReducedMotion();
      map.addSource("tt-route", {
        type: "geojson",
        data: { type: "Feature", geometry: { type: "LineString", coordinates: progressive ? routeSlice(route, 0).map(([lat, lon]) => [lon, lat]) : coords } },
      });
      if (progressive) {
        const start = performance.now();
        const duration = 700;
        const step = (now) => {
          const p = Math.min(1, (now - start) / duration);
          try {
            map.getSource("tt-route")?.setData({
              type: "Feature",
              geometry: { type: "LineString", coordinates: routeSlice(route, p).map(([lat, lon]) => [lon, lat]) },
            });
          } catch { /* source sudah diganti */ }
          if (p < 1) routeAnimRef.current = requestAnimationFrame(step);
          else routeAnimRef.current = null;
        };
        routeAnimRef.current = requestAnimationFrame(step);
      }
      // Casing putih di bawah garis biru supaya garis rute BIRU terbaca
      // jelas di atas jalan.
      if (pinStyle === "preview") {
        // Garis rute pratinjau: biru tua 5px, casing tipis.
        map.addLayer({ id: "tt-route-casing", type: "line", source: "tt-route", paint: { "line-color": pal.casing, "line-width": 8, "line-opacity": 0.9 } });
        map.addLayer({ id: "tt-route-blue", type: "line", source: "tt-route", paint: { "line-color": pal.route || "#274BA7", "line-width": 5, "line-opacity": 1 } });
      } else {
        map.addLayer({ id: "tt-route-casing", type: "line", source: "tt-route", paint: { "line-color": pal.casing, "line-width": 9, "line-opacity": 0.95 } });
        map.addLayer({ id: "tt-route-blue", type: "line", source: "tt-route", paint: { "line-color": pal.route || "#1b9bff", "line-width": 6, "line-opacity": 0.95 } });
      }
      coords.forEach((p) => bounds.push(p));
    }
    // Kamera ditahan di titik jemput hasil akuratkan lokasi: jangan
    // tarik kembali ke seluruh rute selama titik jemput masih titik
    // fokus itu (marker/rute tetap digambar ulang seperti biasa).
    const holdingFocus = Boolean(
      focusPoint && focusPoint.nonce && focusHoldRef.current === focusPoint.nonce && pickup
      && Math.abs(pickup.lat - focusPoint.lat) < 1e-9
      && Math.abs(pickup.lon - focusPoint.lon) < 1e-9
    );
    // Kunci kamera HANYA pasangan jemput-tujuan + cameraKey:
    // geometri/jarak rute yang dihitung ulang (36,9 -> 36,5 km)
    // tidak boleh menarik kamera zoom masuk-keluar (video
    // 20:22 WIB). Fit pertama memakai kedua pin; rute yang tiba
    // sesudahnya tidak menggerakkan kamera lagi.
    const fitKey = preserveCamera
      ? [
          pickup ? `${Number(pickup.lat).toFixed(4)},${Number(pickup.lon).toFixed(4)}` : "",
          dest ? `${Number(dest.lat).toFixed(4)},${Number(dest.lon).toFixed(4)}` : "",
          cameraKey || "",
        ].join("#")
      : null;
    const camKey = `${pickupKey}|${destKey}|${cameraKey || ""}`;
    if (centerOnce && centeredOnceRef.current) {
      // Kamera manual driver tidak ditarik ulang tiap GPS berubah.
    } else if (lastCamKeyRef.current === camKey && bounds.length > 0) {
      // Hanya marker/palet yang berubah: kamera diam.
    } else if (holdingFocus) {
      // kamera diam di titik jemput
    } else if (preserveCamera && fittedKeyRef.current === fitKey) {
      // kamera diam: polling posisi tidak me-reset zoom/geser manual
    } else if (bounds.length >= 2) {
      lastCamKeyRef.current = camKey;
      if (centerOnce) centeredOnceRef.current = true;
      if (preserveCamera) fittedKeyRef.current = fitKey;
      const lons = bounds.map((p) => p[0]);
      const lats = bounds.map((p) => p[1]);
      map.fitBounds(
        [
          [Math.min(...lons), Math.min(...lats)],
          [Math.max(...lons), Math.max(...lats)],
        ],
        // fitPadding bisa objek {top, bottom, left, right}: langkah 4
        // wizard memberi ruang lebih di atas (kartu alamat) dan bawah
        // (sheet) serta kanan (kontrol zoom), supaya rute dan pin
        // tidak tersembunyi di balik panel. Default 40 di semua sisi.
        { padding: fitPaddingRef.current }
      );
    } else if (bounds.length === 1) {
      lastCamKeyRef.current = camKey;
      if (centerOnce) centeredOnceRef.current = true;
      if (preserveCamera) fittedKeyRef.current = fitKey;
      map.setCenter(bounds[0]);
      map.setZoom(14);
    }
    // Titik lokasi sendiri selalu di atas lingkaran akurasi/rute
    // yang baru digambar ulang di efek ini (putaran 6).
    ["tt-self-halo", "tt-self-white", "tt-self-core"].forEach((id) => {
      if (map.getLayer(id)) map.moveLayer(id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickupKey, destKey, routeKey, mapReady, driversKey, focusNonce, preserveCamera, cameraKey, pinStyle, monoOn, dark]);

  return (
    <div className="tt-map-wrap" style={{ height }}>
      <div ref={elRef} className="tt-map" style={{ height: "100%" }} />
      {monoOn && !dark && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 1,
            pointerEvents: "none",
            background: "#93a9d6",
            opacity: 0.24,
            mixBlendMode: "multiply",
          }}
        />
      )}
      {status === "loading" && (
        <div className="tt-loading">
          <span className="tt-spinner" aria-hidden="true" />
          {t("dash.map.loading")}
        </div>
      )}
      {status === "failed" && (
        <div className="tt-failed">
          <p>{t("dash.map.failed")}</p>
          <button type="button" onClick={() => window.location.reload()}>
            {t("dash.map.reload")}
          </button>
        </div>
      )}
      {status === "not-configured" && (
        <div className="tt-failed">
          <p>{t("dash.map.notConfigured")}</p>
        </div>
      )}
    </div>
  );
}
