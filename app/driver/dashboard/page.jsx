"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { rupiah, orderNeedsPhotos, orderIsPassenger } from "../../lib/fares";
import {
  apiFetch, getDriverSession, setDriverSession,
  statusLabel, formatDateTime, driverHeaders, DRIVER_DOC_TYPES,
} from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import FreshnessBadge from "../../components/FreshnessBadge";
import OrderChat from "../../components/OrderChat";
import SosButton from "../../components/SosButton";
import DriverOfferCard from "../../components/DriverOfferCard";
import DriverGoodsPriceBox from "../../components/DriverGoodsPriceBox";
import DriverPushSettings from "../../components/DriverPushSettings";
import DriverOnlineHeartbeat from "../../components/DriverOnlineHeartbeat";
import PayoutSection from "./PayoutSection";
import TomTomMap from "../../components/TomTomMap";
import QRCode from "qrcode";

// Sudut arah (bearing) dari dua titik GPS, derajat 0–359,9 (0 = utara).
// Dipakai supaya pin driver di peta pelanggan berputar mengikuti arah
// jalan (pola Kemana: Position.angle). coords.heading dari browser
// dipakai bila tersedia, kalau tidak dihitung dari posisi sebelumnya.
function bearingBetween(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// Jarak pendekatan dua titik GPS (meter) — untuk mengabaikan bearing
// dari pergeseran GPS yang terlalu kecil (noise).
function approxMeters(a, b) {
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((a.lat * Math.PI) / 180);
  const dx = (b.lng - a.lng) * mPerDegLng;
  const dy = (b.lat - a.lat) * mPerDegLat;
  return Math.hypot(dx, dy);
}

// Kotak foto bukti untuk layanan antar/belanja/makanan (aturan Andrea
// 11 Des 2026, migrasi 018): driver wajib mengunggah foto PICKUP
// (pesanan diambil) sebelum mulai perjalanan dan foto DELIVERY (pesanan
// diterima) sebelum menyelesaikan order. Server menolak transisi tanpa
// foto; tombol di sini juga dikunci sampai fotonya ada supaya driver
// tidak menekan sia-sia.
function OrderPhotoBox({ order, onUploaded, td }) {
  const [uploading, setUploading] = useState(null);
  const [uploadMsg, setUploadMsg] = useState("");
  const photos = Array.isArray(order.order_photos) ? order.order_photos : [];
  const pickup = photos.find((p) => p.photo_type === "PICKUP") || null;
  const delivery = photos.find((p) => p.photo_type === "DELIVERY") || null;
  const status = String(order.status || "").toUpperCase();

  async function uploadPhoto(type, file) {
    if (!file) return;
    setUploading(type);
    setUploadMsg("");
    const form = new FormData();
    form.append("photo_type", type);
    form.append("file", file);
    let res;
    try {
      res = await fetch(`/api/tinulung/orders/${order.id}/photos`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
    } catch {
      setUploading(null);
      setUploadMsg(td("drv.dash.photoUploadFail"));
      return;
    }
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    setUploading(null);
    if (res.ok && raw?.ok) {
      setUploadMsg(td("drv.dash.photoUploaded"));
      onUploaded();
    } else {
      setUploadMsg(raw?.error ? td("drv.dash.photoUploadFailGeneric", { error: raw.error }) : td("drv.dash.photoUploadFail"));
    }
  }

  function section(type, photo, titleKey, hintKey) {
    const busy = uploading === type;
    return (
      <div style={{ borderTop: "1px solid var(--line)", paddingTop: "0.75rem", marginTop: "0.75rem" }}>
        <p style={{ margin: "0 0 0.25rem", fontWeight: 700 }}>{td(titleKey)}</p>
        <p style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", color: "#5b6b8c" }}>{td(hintKey)}</p>
        {photo && (
          <p style={{ margin: "0 0 0.5rem" }}>
            <img src={photo.url} alt={td(titleKey)} className="ord-photo-thumb" />
          </p>
        )}
        <label className="btn btn-ghost" style={{ cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1 }}>
          {busy ? td("drv.dash.photoUploading") : td("drv.dash.photoChoose")}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            disabled={busy}
            onChange={(e) => { uploadPhoto(type, e.target.files?.[0]); e.target.value = ""; }}
          />
        </label>
      </div>
    );
  }

  return (
    <div>
      {(status === "ARRIVED" || status === "IN_TRIP") &&
        section("PICKUP", pickup, "drv.dash.photoPickupTitle", "drv.dash.photoPickupHint")}
      {status === "IN_TRIP" &&
        section("DELIVERY", delivery, "drv.dash.photoDeliveryTitle", "drv.dash.photoDeliveryHint")}
      {uploadMsg && <p style={{ margin: "0.5rem 0 0" }}>{uploadMsg}</p>}
    </div>
  );
}

// Dashboard driver: toggle ONLINE/OFFLINE (POST /drivers/[id]/location
// dengan GPS segar + is_online), lokasi GPS terakhir + kesegaran
// (GET /drivers/[id]/location — freshness dihitung server), order aktif
// + riwayat trip (GET /rides/history dengan header driver), dan chat
// order sebagai driver.
//
// Pendapatan driver dibaca dari ledger (GET /drivers/me/earnings):
// total & hari ini + bulan ini + riwayat mutasi DRIVER_PAYABLE.
// Pendapatan HANYA tampil di portal driver — tidak pernah di
// halaman pelanggan.
//
// Dua bahasa (10 Des 2026, i18n batch kedua): kamus drv.* di
// app/lib/i18n/driver.js lewat helper td(); bahasa aktif diteruskan ke
// statusLabel()/formatDateTime() dari tinulung-api.
export default function DriverDashboard() {
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [driver, setDriver] = useState(null);
  const [profile, setProfile] = useState(null); // {name, vehicle_brand, vehicle_plate}
  const [driverIdInput, setDriverIdInput] = useState("");
  const [online, setOnline] = useState(false);
  const [gps, setGps] = useState(null); // {lat, lng, bearing, updated_at, freshness}
  const [gpsError, setGpsError] = useState("");
  const [activeOrder, setActiveOrder] = useState(null);
  // Minta driver menelepon (ITEM 1): info telepon penumpang untuk trip
  // aktif — {customer_name, customer_phone, is_guest, call_requested,
  // call_requested_at} | null. Nomor LENGKAP (bukan masker) karena
  // endpoint /request-call hanya menjawab driver order itu selama trip
  // aktif; respons order biasa tetap termasker.
  const [callInfo, setCallInfo] = useState(null);
  const [trips, setTrips] = useState([]);
  const [earnings, setEarnings] = useState(null); // dari GET /drivers/me/earnings (ledger)
  const [earningsError, setEarningsError] = useState("");
  const [loading, setLoading] = useState(false);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState("beranda"); // "beranda" (peta) | "pendapatan" | "pesan" | "akun"
  const [mapDark, setMapDark] = useState(false);
  // Tab Pesan: daftar percakapan driver–penumpang (GET /drivers/me/chats)
  // + percakapan yang sedang dibuka (OrderChat untuk order itu).
  const [chats, setChats] = useState([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatsError, setChatsError] = useState("");
  const [openChatOrderId, setOpenChatOrderId] = useState(null);
  const openChat = chats.find((c) => c.order_id === openChatOrderId) || null;
  const totalUnread = chats.reduce((n, c) => n + (c.unread_count || 0), 0);
  // Halaman Akun (ketuk avatar): "menu" | "edit" | "settings" | "status" | "invite" | "checkapp" | "qr" | "agreement" | "help".
  const [accountView, setAccountView] = useState("menu");
  const [facePhotoUrl, setFacePhotoUrl] = useState(null); // FOTO_WAJAH APPROVED terbaru (download_url)
  const [docsLatest, setDocsLatest] = useState({}); // type -> dokumen terbaru (Status akun)
  const [driverStatus, setDriverStatus] = useState("");
  // Kode QR saya — dibuat dari ID driver saat tampilan "qr" dibuka
  // (isi QR: TINULUNG-DRIVER:<id>). Tidak ada halaman verifikasi publik.
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrError, setQrError] = useState("");
  const qrValue = driver?.id ? `TINULUNG-DRIVER:${driver.id}` : "";
  useEffect(() => {
    if (accountView !== "qr" || !qrValue) return;
    let cancelled = false;
    setQrDataUrl("");
    setQrError("");
    QRCode.toDataURL(qrValue, { errorCorrectionLevel: "M", margin: 1, width: 240 })
      .then((url) => { if (!cancelled) setQrDataUrl(url); })
      .catch(() => { if (!cancelled) setQrError(td("drv.account.qrFail")); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountView, qrValue]);
  // Bantuan Driver — FAQ akordeon (satu jawaban terbuka).
  const [helpOpen, setHelpOpen] = useState(-1);
  // Edit Profil baru (11 Des 2026): HANYA email, kata sandi, dan nomor
  // HP yang bisa diubah (masing-masing wajib verifikasi OTP). Nama +
  // kendaraan hanya-baca. Foto profil lewat CS (mailto).
  const [editEmail, setEditEmail] = useState("");
  const [editEmailCode, setEditEmailCode] = useState("");
  const [editEmailSent, setEditEmailSent] = useState(false);
  const [editEmailMsg, setEditEmailMsg] = useState("");
  const [editEmailBusy, setEditEmailBusy] = useState(false);
  // Verifikasi email sungguhan (11 Des 2026): kode 6 digit dikirim ke
  // alamat email baru lewat Resend; null = status belum dicek.
  const [editEmailVerified, setEditEmailVerified] = useState(null);
  const [editEmailVerifyCode, setEditEmailVerifyCode] = useState("");
  const [editEmailVerifySent, setEditEmailVerifySent] = useState(false);
  const [editEmailVerifyMsg, setEditEmailVerifyMsg] = useState("");
  const [editEmailVerifyBusy, setEditEmailVerifyBusy] = useState(false);
  const [editPhone, setEditPhone] = useState("");
  const [editPhoneCode, setEditPhoneCode] = useState("");
  const [editPhoneSent, setEditPhoneSent] = useState(false);
  const [editPhoneMsg, setEditPhoneMsg] = useState("");
  const [editPhoneBusy, setEditPhoneBusy] = useState(false);
  const [editOldPw, setEditOldPw] = useState("");
  const [editNewPw, setEditNewPw] = useState("");
  const [editNewPwConfirm, setEditNewPwConfirm] = useState("");
  const [editPwCode, setEditPwCode] = useState("");
  const [editPwSent, setEditPwSent] = useState(false);
  const [editPwMsg, setEditPwMsg] = useState("");
  const [editPwBusy, setEditPwBusy] = useState(false);
  const [inviteMsg, setInviteMsg] = useState("");
  // Posisi driver untuk pin di peta (useMemo supaya objeknya stabil —
  // TomTomMap menggambar ulang marker tiap objek pickup berubah).
  const driverPos = useMemo(
    () => (gps ? { lat: gps.lat, lon: gps.lng, label: td("drv.home.myLocation") } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gps?.lat, gps?.lng],
  );
  // Avatar = inisial nama driver (foto wajah belum tersedia di data
  // dashboard; huruf awal selalu ada).
  const avatarInitial = ((profile?.name || driver?.name || "D").trim().charAt(0) || "D").toUpperCase();
  const sendingRef = useRef(false);
  const prevPosRef = useRef(null); // posisi GPS sebelumnya (untuk bearing)

  // Trip aktif = ada order ASSIGNED/ARRIVED/IN_TRIP dan driver ONLINE.
  const tripActive =
    online &&
    activeOrder &&
    ["ASSIGNED", "ARRIVED", "IN_TRIP"].includes((activeOrder.status || "").toUpperCase());

  useEffect(() => {
    const s = getDriverSession();
    if (s) setDriver(s);
  }, []);

  const loadAll = useCallback(async (id) => {
    setLoading(true);
    const headers = driverHeaders();
    const [me, loc, rides, earn, docs] = await Promise.all([
      apiFetch(`/drivers?id=${encodeURIComponent(id)}`, { headers }),
      apiFetch(`/drivers/${id}/location`, { headers }),
      apiFetch("/rides/history", { headers }),
      apiFetch("/drivers/me/earnings", { headers }),
      apiFetch(`/drivers/${id}/documents`, { headers }),
    ]);
    setLoading(false);
    if (me.ok || loc.ok || rides.ok || earn.ok) setApiDown(false);
    else setApiDown(true);
    if (me.ok) {
      const d = me.data?.driver || me.data || {};
      if (typeof d.is_online === "boolean") setOnline(d.is_online);
      // Profil lengkap dipakai kartu Akun (nama, ID, rating, kendaraan,
      // status) dan sheet Beranda (merk + plat).
      setProfile({
        name: d.name || null,
        email: d.email || null,
        phone: d.phone || null,
        vehicle_type: d.vehicle_type || null,
        vehicle_brand: d.vehicle_brand || null,
        vehicle_plate: d.vehicle_plate || null,
        vehicle_category: d.vehicle_category || "standard",
        status: d.status || null,
        rating_avg: d.rating_avg != null ? Number(d.rating_avg) : null,
        rating_count: d.rating_count ?? 0,
      });
    }
    if (loc.ok) {
      const l = loc.data || {};
      if (l.last_lat != null && l.last_lng != null) {
        setGps({
          lat: Number(l.last_lat),
          lng: Number(l.last_lng),
          bearing: l.last_bearing != null ? Number(l.last_bearing) : null,
          updated_at: l.last_location_at || null,
          freshness: l.freshness || null,
        });
        prevPosRef.current = { lat: Number(l.last_lat), lng: Number(l.last_lng) };
      }
      if (typeof l.is_online === "boolean") setOnline(l.is_online);
    }
    if (rides.ok) {
      const list = Array.isArray(rides.data) ? rides.data : rides.data?.rides || [];
      const active = list.find((o) => ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"].includes((o.status || "").toUpperCase()));
      setActiveOrder(active || null);
      setTrips(list.filter((o) => (o.status || "").toUpperCase() === "COMPLETED"));
      // Detail order aktif (GET /orders/[id]) membawa foto bukti —
      // daftar riwayat tidak memuatnya. Gabungkan supaya kotak foto
      // di bawah selalu menampilkan status unggahan terbaru.
      if (active) {
        const det = await apiFetch(`/orders/${active.id}`, { headers });
        if (det.ok) {
          const full = det.data?.order || det.data || {};
          setActiveOrder((prev) => (prev && prev.id === active.id ? { ...prev, ...full } : prev));
        }
      }
    }
    // Pendapatan dari ledger DRIVER_PAYABLE (bukan kolom saldo).
    if (earn.ok) {
      setEarnings(earn.data || null);
      setEarningsError("");
    } else {
      setEarnings(null);
      setEarningsError(earn.error || "");
    }
    // Foto wajah + status dokumen (halaman Akun): HANYA FOTO_WAJAH
    // yang sudah APPROVED dipakai sebagai foto profil (11 Des 2026,
    // Andrea — tutup celah foto PENDING: driver bisa unggah ulang
    // FOTO_WAJAH via /dokumen, tapi foto yang belum disetujui admin
    // TIDAK BOLEH tampil sebagai avatar; sama seperti endpoint
    // pelanggan /rides/history dan /orders/[id] yang hanya menampilkan
    // FOTO_WAJAH APPROVED). Status tiap dokumen dipakai tampilan
    // "Status akun". Bila belum ada foto yang disetujui, avatar
    // tetap inisial.
    if (docs.ok) {
      const latest = docs.data?.latest_by_type || {};
      setDocsLatest(latest);
      setDriverStatus(docs.data?.driver_status || "");
      const face = latest.FOTO_WAJAH;
      setFacePhotoUrl(face?.status === "APPROVED" ? face.download_url : null);
    }
  }, []);

  useEffect(() => {
    if (driver?.id) loadAll(driver.id);
  }, [driver, loadAll]);

  // Trip aktif untuk keperluan telepon: status saja (tanpa syarat
  // ONLINE — driver bisa saja OFFLINE sesaat di tengah trip).
  const callActive =
    activeOrder &&
    ["ASSIGNED", "ARRIVED", "IN_TRIP"].includes(
      (activeOrder.status || "").toUpperCase(),
    );
  // Muat info telepon + penanda permintaan; di-poll tiap 30 detik selama
  // trip aktif supaya penanda "diminta menelepon" muncul tanpa muat ulang.
  const loadCallInfo = useCallback(async () => {
    if (!activeOrder?.id || !callActive) return;
    const r = await apiFetch(`/orders/${activeOrder.id}/request-call`, {
      headers: driverHeaders(),
    });
    if (r.ok) setCallInfo(r.data || null);
    // Gagal (mis. trip baru saja selesai) = biarkan tampilan terakhir;
    // kotak hilang sendiri saat activeOrder berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOrder?.id, callActive]);

  useEffect(() => {
    if (!callActive || !activeOrder?.id) {
      setCallInfo(null);
      return;
    }
    loadCallInfo();
    const timer = setInterval(loadCallInfo, 30000);
    return () => clearInterval(timer);
  }, [callActive, activeOrder?.id, loadCallInfo]);

  const loadChats = useCallback(async () => {
    if (!driver?.id) return;
    setChatsLoading(true);
    setChatsError("");
    const r = await apiFetch("/drivers/me/chats", { headers: driverHeaders() });
    setChatsLoading(false);
    if (r.ok) {
      const list = Array.isArray(r.data) ? r.data : r.data?.chats || [];
      setChats(list);
    } else {
      setChatsError(r.error === "unavailable" ? td("drv.dash.apiDown") : td("drv.chat.loadError"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driver?.id]);

  // Muat daftar Pesan sekali saat driver ada (untuk lencana belum dibaca
  // di menu bawah), dan muat ulang tiap kali tab Pesan dibuka.
  useEffect(() => { if (driver?.id) loadChats(); }, [driver, loadChats]);
  useEffect(() => { if (tab === "pesan" && driver?.id) loadChats(); }, [tab, driver, loadChats]);

  // Kirim lokasi otomatis tiap 10 detik selama trip aktif — ini yang
  // menggerakkan pin live di halaman pelanggan: server meneruskan tiap
  // update sebagai event realtime `location:update` (WebSocket bila ada,
  // polling bila tidak). Tanpa ini, posisi driver hanya terkirim saat
  // tombol ONLINE / "Perbarui lokasi saya" ditekan manual. Butuh izin
  // lokasi browser + dashboard tetap terbuka. Satu pengiriman dalam satu
  // waktu (guard sendingRef) supaya tidak menumpuk.
  useEffect(() => {
    if (!tripActive || !driver?.id) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      if (cancelled || sendingRef.current) return;
      const pos = await readGeolocation();
      if (cancelled || !pos) return;
      sendingRef.current = true;
      try {
        await postLocation(
          pos.coords.latitude,
          pos.coords.longitude,
          true,
          bearingFromFix(pos),
        );
      } finally {
        sendingRef.current = false;
      }
    }, 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripActive, driver?.id]);

  function saveDriverId(e) {
    e.preventDefault();
    const id = driverIdInput.trim();
    if (!id) return;
    setDriverSession({ id });
    setDriver({ id });
  }

  function readGeolocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { timeout: 8000 });
    });
  }

  // Bearing dari satu pembacaan GPS: pakai coords.heading bila ada
  // (browser yang sedang bergerak), kalau tidak hitung dari posisi
  // sebelumnya — hanya bila bergeser > 5 m supaya noise GPS tidak
  // membuat panah berputar liar.
  function bearingFromFix(pos) {
    const heading = pos.coords.heading;
    if (Number.isFinite(heading) && heading >= 0 && heading < 360) {
      prevPosRef.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      return Math.round(heading * 10) / 10;
    }
    const prev = prevPosRef.current;
    const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    let bearing = null;
    if (prev && approxMeters(prev, next) > 5) {
      bearing = Math.round(bearingBetween(prev, next) * 10) / 10;
    }
    prevPosRef.current = next;
    return bearing;
  }

  async function postLocation(lat, lng, isOnline, bearing = null) {
    const r = await apiFetch(`/drivers/${driver.id}/location`, {
      method: "POST",
      headers: driverHeaders(),
      body: { lat, lng, bearing, is_online: isOnline },
    });
    if (r.ok) {
      const d = r.data || {};
      setGps({
        lat,
        lng,
        bearing: d.last_bearing != null ? Number(d.last_bearing) : bearing,
        updated_at: d.last_location_at || new Date().toISOString(),
        freshness: d.freshness || null,
      });
      setOnline(d.is_online === true ? true : isOnline);
    }
    return r;
  }

  async function refreshGps() {
    setGpsError("");
    const pos = await readGeolocation();
    if (!pos) { setGpsError(td("drv.dash.gpsError")); return; }
    const r = await postLocation(pos.coords.latitude, pos.coords.longitude, online, bearingFromFix(pos));
    if (!r.ok) setMsg(td("drv.dash.gpsNotSent"));
  }

  async function toggleOnline() {
    if (!driver?.id) return;
    const next = !online;
    setGpsError("");
    const pos = await readGeolocation();
    if (!pos) {
      setMsg(td("drv.dash.onlineNeedGps"));
      return;
    }
    const r = await postLocation(pos.coords.latitude, pos.coords.longitude, next, bearingFromFix(pos));
    if (!r.ok) {
      setMsg(r.error === "unavailable"
        ? td("drv.dash.onlineFail")
        : td("drv.dash.onlineFailGeneric", { error: r.error }));
      return;
    }
    setOnline(next);
    setMsg(next ? td("drv.dash.onlineOn") : td("drv.dash.onlineOff"));
  }

  async function updateOrderStatus(nextStatus) {
    if (!activeOrder?.id) return;
    const r = await apiFetch(`/orders/${activeOrder.id}`, {
      method: "PATCH",
      headers: driverHeaders(),
      body: { to_status: nextStatus, version: activeOrder.version },
    });
    if (r.ok) {
      setMsg(td("drv.dash.statusChanged", { status: statusLabel(nextStatus, lang) }));
      loadAll(driver.id);
    } else {
      setMsg(r.error === "unavailable" ? td("drv.dash.statusFail") : td("drv.dash.statusFailGeneric", { error: r.error }));
    }
  }

  // ---- Halaman Akun (ketuk avatar di pojok kiri atas) ----
  function openAccount() {
    setAccountView("menu");
    setTab("akun");
  }
  function accountBack() {
    if (accountView !== "menu") setAccountView("menu");
    else setTab("beranda");
  }
  function startEdit() {
    setEditEmail(profile?.email || "");
    setEditEmailCode("");
    setEditEmailSent(false);
    setEditEmailMsg("");
    setEditEmailVerifyCode("");
    setEditEmailVerifySent(false);
    setEditEmailVerifyMsg("");
    loadEmailVerifyStatus();
    setEditPhone("");
    setEditPhoneCode("");
    setEditPhoneSent(false);
    setEditPhoneMsg("");
    setEditOldPw("");
    setEditNewPw("");
    setEditNewPwConfirm("");
    setEditPwCode("");
    setEditPwSent(false);
    setEditPwMsg("");
    setAccountView("edit");
  }
  function editFail(error) {
    return error === "unavailable"
      ? td("drv.account.saveFail")
      : td("drv.account.saveFailGeneric", { error });
  }
  async function requestEditEmailCode() {
    if (!driver?.id || editEmailBusy) return;
    setEditEmailBusy(true);
    setEditEmailMsg("");
    const r = await apiFetch("/drivers/me/email-otp", {
      method: "POST",
      headers: driverHeaders(),
      body: { email: editEmail.trim() },
    });
    setEditEmailBusy(false);
    if (r.ok) {
      setEditEmailSent(true);
      setEditEmailMsg(td("drv.account.codeSent"));
    } else {
      setEditEmailMsg(editFail(r.error));
    }
  }
  async function saveEditEmail(e) {
    e.preventDefault();
    if (!driver?.id || editEmailBusy) return;
    setEditEmailBusy(true);
    setEditEmailMsg("");
    const r = await apiFetch(`/drivers?id=${encodeURIComponent(driver.id)}`, {
      method: "PATCH",
      headers: driverHeaders(),
      body: {
        email: editEmail.trim(),
        email_otp_code: editEmailCode.replace(/\D/g, ""),
      },
    });
    setEditEmailBusy(false);
    if (r.ok) {
      const d = r.data?.driver || {};
      setProfile((p) => ({ ...(p || {}), email: d.email ?? editEmail.trim() }));
      setEditEmailMsg(td("drv.account.emailSaved"));
      setEditEmailSent(false);
      setEditEmailCode("");
      // Email baru belum terbukti milik driver — tampilkan kotak
      // verifikasi kode ke email baru (Resend).
      setEditEmailVerified(false);
      setEditEmailVerifyCode("");
      setEditEmailVerifySent(false);
      setEditEmailVerifyMsg("");
    } else {
      setEditEmailMsg(editFail(r.error));
    }
  }

  // ---- Verifikasi email sungguhan (kode ke alamat email baru) ----
  async function loadEmailVerifyStatus() {
    if (!driver?.id) return;
    const r = await apiFetch("/drivers/me/email-verify", { headers: driverHeaders() });
    if (r.ok) setEditEmailVerified(Boolean(r.data?.email_verified));
    else setEditEmailVerified(null);
  }
  async function requestEmailVerifyCode() {
    if (!driver?.id || editEmailVerifyBusy) return;
    setEditEmailVerifyBusy(true);
    setEditEmailVerifyMsg("");
    const r = await apiFetch("/drivers/me/email-verify", {
      method: "POST",
      headers: driverHeaders(),
      body: { action: "request" },
    });
    setEditEmailVerifyBusy(false);
    if (r.ok) {
      setEditEmailVerifySent(true);
      setEditEmailVerifyMsg(td("drv.account.emailVerifySent"));
    } else {
      setEditEmailVerifyMsg(editFail(r.error));
    }
  }
  async function submitEmailVerifyCode(e) {
    e.preventDefault();
    if (!driver?.id || editEmailVerifyBusy) return;
    setEditEmailVerifyBusy(true);
    setEditEmailVerifyMsg("");
    const r = await apiFetch("/drivers/me/email-verify", {
      method: "POST",
      headers: driverHeaders(),
      body: { action: "verify", code: editEmailVerifyCode.replace(/\D/g, "") },
    });
    setEditEmailVerifyBusy(false);
    if (r.ok) {
      setEditEmailVerified(true);
      setEditEmailVerifySent(false);
      setEditEmailVerifyCode("");
      setEditEmailVerifyMsg(td("drv.account.emailVerified"));
    } else {
      setEditEmailVerifyMsg(editFail(r.error));
    }
  }
  async function requestEditPhoneCode() {
    if (!driver?.id || editPhoneBusy) return;
    setEditPhoneBusy(true);
    setEditPhoneMsg("");
    const r = await apiFetch("/drivers/me/phone-otp", {
      method: "POST",
      headers: driverHeaders(),
      body: { phone: editPhone.trim() },
    });
    setEditPhoneBusy(false);
    if (r.ok) {
      setEditPhoneSent(true);
      setEditPhoneMsg(td("drv.account.codeSent"));
    } else {
      setEditPhoneMsg(editFail(r.error));
    }
  }
  async function saveEditPhone(e) {
    e.preventDefault();
    if (!driver?.id || editPhoneBusy) return;
    setEditPhoneBusy(true);
    setEditPhoneMsg("");
    const r = await apiFetch(`/drivers?id=${encodeURIComponent(driver.id)}`, {
      method: "PATCH",
      headers: driverHeaders(),
      body: {
        phone: editPhone.trim(),
        phone_otp_code: editPhoneCode.replace(/\D/g, ""),
      },
    });
    setEditPhoneBusy(false);
    if (r.ok) {
      const d = r.data?.driver || {};
      const newPhone = d.phone ?? editPhone.trim();
      setProfile((p) => ({ ...(p || {}), phone: newPhone }));
      const s = getDriverSession();
      if (s) setDriverSession({ ...s, phone: newPhone });
      setEditPhoneMsg(td("drv.account.phoneSaved"));
      setEditPhoneSent(false);
      setEditPhoneCode("");
      setEditPhone("");
    } else {
      setEditPhoneMsg(editFail(r.error));
    }
  }
  async function requestEditPasswordCode() {
    if (!driver?.id || editPwBusy) return;
    setEditPwBusy(true);
    setEditPwMsg("");
    const r = await apiFetch("/drivers/me/password-otp", {
      method: "POST",
      headers: driverHeaders(),
    });
    setEditPwBusy(false);
    if (r.ok) {
      setEditPwSent(true);
      setEditPwMsg(td("drv.account.codeSent"));
    } else {
      setEditPwMsg(editFail(r.error));
    }
  }
  async function saveEditPassword(e) {
    e.preventDefault();
    if (!driver?.id || editPwBusy) return;
    setEditPwBusy(true);
    setEditPwMsg("");
    const r = await apiFetch("/drivers/me/password", {
      method: "POST",
      headers: driverHeaders(),
      body: {
        current_password: editOldPw || undefined,
        otp_code: editPwCode.replace(/\D/g, "") || undefined,
        password: editNewPw,
        password_confirm: editNewPwConfirm,
      },
    });
    setEditPwBusy(false);
    if (r.ok) {
      setEditPwMsg(td("drv.account.passwordSaved"));
      setEditOldPw("");
      setEditNewPw("");
      setEditNewPwConfirm("");
      setEditPwCode("");
      setEditPwSent(false);
    } else {
      setEditPwMsg(editFail(r.error));
    }
  }
  function photoRequestHref() {
    const subject = td("drv.account.photoMailSubject");
    const body = td("drv.account.photoMailBody", {
      id: driver?.id || "—",
      name: profile?.name || driver?.name || "—",
    });
    return `mailto:cs@tinulung.web.id?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  async function logoutDriver() {
    if (typeof window !== "undefined" && !window.confirm(td("drv.account.logoutConfirm"))) return;
    try {
      await fetch("/api/tinulung/auth/logout", { method: "POST", credentials: "include" });
    } catch {}
    setDriverSession(null);
    window.location.href = "/masuk";
  }
  function inviteLink() {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/daftar`;
  }
  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteLink());
      setInviteMsg(td("drv.account.copied"));
    } catch {
      setInviteMsg(td("drv.account.copyFail"));
    }
  }
  async function shareInvite() {
    const link = inviteLink();
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: "Tinulung", text: td("drv.account.inviteText"), url: link });
      } catch {}
    } else {
      copyInviteLink();
    }
  }

  if (!driver) {
    return (
      <div style={{ padding: "1.5rem 1.25rem", maxWidth: 560, margin: "0 auto" }}>
        <h1>{td("drv.dash.title")}</h1>
        <p className="lead">{td("drv.dash.enterIdLead")}</p>
        <form onSubmit={saveDriverId} className="card" style={{ maxWidth: 480 }}>
          <div className="field"><label>{td("drv.dash.idLabel")}</label><input value={driverIdInput} onChange={(e) => setDriverIdInput(e.target.value)} placeholder={td("drv.dash.idPh")} /></div>
          <button className="btn" type="submit">{td("drv.dash.enter")}</button>
        </form>
        <p>{td("drv.dash.notRegistered")} <Link href="/daftar">{td("drv.dash.registerHere")}</Link> · <Link href="/dokumen">{td("drv.dash.documents")}</Link></p>
      </div>
    );
  }

  // Foto bukti mengunci tombol transisi (aturan 11 Des 2026): tanpa
  // foto PICKUP tidak bisa mulai perjalanan; tanpa foto DELIVERY tidak
  // bisa menyelesaikan order. Server menegakkan hal yang sama.
  const activeNeedsPhotos = activeOrder ? orderNeedsPhotos(activeOrder.service_type) : false;
  const activePhotos = Array.isArray(activeOrder?.order_photos) ? activeOrder.order_photos : [];
  const activeHasPickup = activePhotos.some((p) => p.photo_type === "PICKUP");
  const activeHasDelivery = activePhotos.some((p) => p.photo_type === "DELIVERY");
  const startLocked = activeOrder?.status === "ARRIVED" && activeNeedsPhotos && !activeHasPickup;
  const completeLocked = activeOrder?.status === "IN_TRIP" && activeNeedsPhotos && !activeHasDelivery;

  return (
    <div className="drv-home">
      {/* Heartbeat lokasi saat ONLINE tanpa trip (11 Des 2026): kirim
          lokasi tiap 30 detik supaya ikon driver tidak hilang dari peta
          pelanggan setelah 5 menit. Return null, tanpa UI. */}
      <DriverOnlineHeartbeat driverId={driver?.id} />
      {tab === "beranda" ? (
        <>
          <div className="drv-map">
            <TomTomMap pickup={driverPos} height="100%" dark={mapDark} />
            <div className="drv-top">
              <button type="button" className="drv-avatar" onClick={openAccount} aria-label={td("drv.account.title")}>
                {facePhotoUrl ? <img src={facePhotoUrl} alt={profile?.name || td("drv.account.title")} /> : avatarInitial}
              </button>
              <button type="button" className={"drv-pill" + (online ? " on" : "")} onClick={toggleOnline}>
                <span className="drv-dot" aria-hidden="true" />
                {online ? td("drv.home.online") : td("drv.home.offline")}
                <span aria-hidden="true">›</span>
              </button>
              <button
                type="button"
                className={"drv-power" + (online ? " on" : "")}
                onClick={toggleOnline}
                aria-label={online ? td("drv.home.online") : td("drv.home.offline")}
              >
                <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 3v8" />
                  <path d="M6.3 6.5a8 8 0 1 0 11.4 0" />
                </svg>
              </button>
            </div>
            <div className="drv-side">
              <button
                type="button"
                className="drv-round"
                onClick={() => setMapDark(!mapDark)}
                aria-label={mapDark ? td("drv.home.mapLight") : td("drv.home.mapDark")}
              >
                {mapDark ? (
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z" />
                  </svg>
                )}
              </button>
              <button type="button" className="drv-round" onClick={refreshGps} aria-label={td("drv.home.recenter")}>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="6.5" />
                  <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
                  <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                </svg>
              </button>
              {/* Tombol SOS driver (Paket 2, 11 Des 2026): cermin tombol SOS
                  merah pelanggan di DriverTracker — bulat merah di peta,
                  menggulir ke SosButton di sheet bawah. SosButton yang
                  sama dipakai pelanggan: minta konfirmasi dulu, lalu
                  kirim GPS + order_id ke POST /api/tinulung/sos;
                  identitas DRIVER diambil server dari sesi. */}
              <button
                type="button"
                className="drv-round"
                onClick={() => document.getElementById("drv-sos")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                aria-label={td("drv.home.sosBtn")}
                title={td("drv.home.sosBtn")}
                style={{ background: "#dc2626", color: "#fff", fontSize: "0.8rem", fontWeight: 800, letterSpacing: "0.02em" }}
              >
                SOS
              </button>
            </div>
            {!gps && <p className="drv-map-note">{td("drv.home.noGpsMap")}</p>}
          </div>
          <div className="drv-sheet">
            {msg && <p className="drv-msg">{msg}</p>}
            {loading && <p className="drv-msg">{td("drv.dash.loading")}</p>}
            {apiDown && <p className="drv-msg">{td("drv.dash.apiDown")}</p>}
            <DriverOfferCard onRespond={() => loadAll(driver.id)} />
            {activeOrder ? (
              <div className="drv-order">
                <p><strong>{activeOrder.service_type || ""} · {activeOrder.variant || ""}</strong> — {statusLabel(activeOrder.status, lang)}</p>
                <p>{activeOrder.pickup_address || ""} → {activeOrder.destination_address || ""}</p>
                <p>{td("drv.dash.fareTotal")} {activeOrder.total_fare != null ? rupiah(activeOrder.total_fare) : "—"} · {td("drv.dash.payBy")} {activeOrder.payment_method || "—"}</p>
                {/* Uang order T-Food Tunai (Batch D T Merchant):
                    talangan bersih ke warung + tunai diterima dari
                    pelanggan. Bersih dari merchant_net_amount bila
                    payload meneruskannya, fallback 90% total makanan
                    (komisi merchant 10%). Bagian driver tidak ada di
                    payload order saat ini, jadi baris potongan hanya
                    tampil bila payload kelak menyediakannya
                    (driver_share/driver_amount). */}
                {(() => {
                  const pay = String(activeOrder.payment_method || "").trim().toLowerCase();
                  const isCash = pay === "tunai" || pay === "cash";
                  const foodTotal = Number(
                    activeOrder.merchant_food_total ??
                    activeOrder.food_total ??
                    activeOrder.food_order?.total,
                  );
                  const isFood =
                    String(activeOrder.service_type || "").toLowerCase().includes("food") ||
                    activeOrder.food_order != null ||
                    foodTotal > 0;
                  if (!isCash || !isFood || !(foodTotal > 0)) return null;
                  const pct = Number(activeOrder.merchant_commission_percent);
                  const net = activeOrder.merchant_net_amount != null
                    ? Number(activeOrder.merchant_net_amount)
                    : foodTotal - Math.round((foodTotal * (Number.isFinite(pct) ? pct : 10)) / 100);
                  const totalFare = Number(activeOrder.total_fare);
                  const driverShareRaw = activeOrder.driver_share ?? activeOrder.driver_amount;
                  const driverShare = driverShareRaw != null ? Number(driverShareRaw) : null;
                  const deduction =
                    driverShare != null && Number.isFinite(driverShare) && Number.isFinite(totalFare)
                      ? totalFare - net - driverShare
                      : null;
                  return (
                    <div style={{ margin: "0.5rem 0", padding: "0.75rem", border: "1px solid #f5d9a8", borderRadius: "12px", background: "#fff7e6" }}>
                      <p style={{ margin: "0 0 0.35rem", fontWeight: 800, color: "#8a5a00" }}>{td("drv.dash.foodCashTitle")}</p>
                      <p style={{ margin: "0.15rem 0", fontWeight: 700 }}>{td("drv.dash.foodAdvance", { amount: rupiah(net) })}</p>
                      {Number.isFinite(totalFare) && (
                        <p style={{ margin: "0.15rem 0", fontWeight: 700 }}>{td("drv.dash.foodCollect", { amount: rupiah(totalFare) })}</p>
                      )}
                      {deduction != null && deduction >= 0 && (
                        <p style={{ margin: "0.15rem 0" }}>{td("drv.dash.foodDeduction", { amount: rupiah(deduction) })}</p>
                      )}
                      <p style={{ margin: "0.35rem 0 0", fontSize: "0.85rem", color: "#5b6b8c" }}>{td("drv.dash.foodCashNote")}</p>
                    </div>
                  );
                })()}
                {/* Telepon penumpang (ITEM 1): nomor HP penumpang +
                    tombol tel: + penanda bila penumpang meminta
                    ditelepon. Hanya tampil selama trip aktif; kunci
                    drv.call.* ditambahkan ke driver.js setelah
                    perubahan room Driver yang sedang berjalan di file
                    itu selesai (lihat laporan). */}
                {callActive && callInfo?.customer_phone && (
                  <div style={{ margin: "0.5rem 0", padding: "0.75rem", border: "1px solid var(--line)", borderRadius: "12px", background: "var(--surface-muted, #f1f5f9)" }}>
                    <p style={{ margin: "0 0 0.25rem", fontWeight: 700 }}>{td("drv.call.title")}</p>
                    {callInfo.call_requested && (
                      <p style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", fontWeight: 700, color: "#274ba7" }}>{td("drv.call.requested")}</p>
                    )}
                    <p style={{ margin: "0 0 0.5rem", fontSize: "0.9rem" }}>
                      {callInfo.customer_name || td("drv.chat.unknownPassenger")}
                    </p>
                    <a className="btn" href={`tel:${callInfo.customer_phone}`}>
                      {td("drv.call.btn")} {callInfo.customer_phone}
                    </a>
                    <p style={{ margin: "0.5rem 0 0", fontSize: "0.8rem", color: "var(--muted, #64748b)" }}>{td("drv.call.hint")}</p>
                  </div>
                )}
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", margin: "0.5rem 0" }}>
                  {activeOrder.status === "ASSIGNED" && <button className="btn" onClick={() => updateOrderStatus("ARRIVED")}>{td("drv.dash.arrived")}</button>}
                  {activeOrder.status === "ARRIVED" && <button className="btn" disabled={startLocked} style={startLocked ? { opacity: 0.5 } : undefined} onClick={() => updateOrderStatus("IN_TRIP")}>{orderIsPassenger(activeOrder.service_type) ? td("drv.dash.withPassenger") : td("drv.dash.startTrip")}</button>}
                  {activeOrder.status === "IN_TRIP" && <button className="btn" disabled={completeLocked} style={completeLocked ? { opacity: 0.5 } : undefined} onClick={() => updateOrderStatus("COMPLETED")}>{td("drv.dash.completeTrip")}</button>}
                </div>
                {startLocked && <p style={{ margin: "0.5rem 0 0", fontSize: "0.9rem" }}>{td("drv.dash.photoNeedPickup")}</p>}
                {completeLocked && <p style={{ margin: "0.5rem 0 0", fontSize: "0.9rem" }}>{td("drv.dash.photoNeedDelivery")}</p>}
                {activeNeedsPhotos && <OrderPhotoBox order={activeOrder} onUploaded={() => loadAll(driver.id)} td={td} />}
                {activeOrder && (activeOrder.service_type === "T-Mart" || activeOrder.service_type === "T-Shop") && <DriverGoodsPriceBox order={activeOrder} onSaved={() => loadAll(driver.id)} />}
                {["ASSIGNED", "ARRIVED", "IN_TRIP"].includes((activeOrder.status || "").toUpperCase()) && (
                  <div style={{ marginTop: "1rem" }}>
                    <OrderChat orderId={activeOrder.id} role="driver" />
                  </div>
                )}
                {/* SOS driver saat trip (Paket 2): komponen yang sama
                    seperti pelanggan — konfirmasi dulu, lalu kirim GPS
                    driver + order_id ke POST /api/tinulung/sos. */}
                <div id="drv-sos" style={{ marginTop: "1rem" }}>
                  <SosButton orderId={activeOrder.id} role="driver" lat={gps?.lat ?? null} lon={gps?.lng ?? null} />
                </div>
              </div>
            ) : (
              <div className="drv-status">
                <p><strong>{online ? td("drv.dash.onlineText") : td("drv.dash.offlineText")}</strong></p>
                {online && <p>{td("drv.home.searching")}</p>}
                {profile && (profile.vehicle_brand || profile.vehicle_plate) && (
                  <p>
                    {td("drv.dash.vehicle")}: {profile.vehicle_brand || "—"}
                    {profile.vehicle_plate ? ` · ${td("drv.dash.plate")} ${profile.vehicle_plate}` : ""}
                    {profile.vehicle_category === "comfort" ? ` · ${td("drv.dash.comfortTag")}` : ""}
                    {profile.vehicle_category === "xl" ? ` · ${td("drv.dash.xlTag")}` : ""}
                  </p>
                )}
                {earnings && (
                  <p>{td("drv.dash.today")}: <strong>{rupiah(earnings.earned_today ?? 0)}</strong> · {(earnings.trips_today ?? 0) === 1 ? td("drv.dash.tripOne", { n: earnings.trips_today ?? 0 }) : td("drv.dash.tripMany", { n: earnings.trips_today ?? 0 })}</p>
                )}
                {gps ? (
                  <p style={{ fontSize: "0.9rem" }}>
                    {gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}
                    {gps.bearing != null && ` · ${td("drv.dash.gpsBearing", { deg: Math.round(gps.bearing) })}`}{" "}
                    <FreshnessBadge updatedAt={gps.updated_at} serverFreshness={gps.freshness} />
                  </p>
                ) : (
                  <p>{td("drv.dash.gpsNone")}</p>
                )}
                {gpsError && <p>{gpsError}</p>}
                <p style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-ghost" onClick={refreshGps}>{td("drv.dash.refreshGps")}</button>
                  <Link href="/dokumen">{td("drv.dash.checkDocs")}</Link>
                </p>
                {tripActive && (
                  <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{td("drv.dash.gpsAuto")}</p>
                )}
                {/* SOS driver tanpa trip (Paket 2): darurat bisa terjadi
                    saat menunggu order — order_id null, GPS driver tetap
                    terkirim ke POST /api/tinulung/sos. */}
                <div id="drv-sos" style={{ marginTop: "1rem" }}>
                  <SosButton orderId={null} role="driver" lat={gps?.lat ?? null} lon={gps?.lng ?? null} />
                </div>
              </div>
            )}
          </div>
        </>
      ) : tab === "pendapatan" ? (
        <div className="drv-earn">
          <h2 style={{ marginTop: 0 }}>{td("drv.dash.earningsTitle")}</h2>
          {earnings ? (
            <>
              <p style={{ fontSize: "1.6rem", fontWeight: 800, margin: "0.25rem 0" }}>{rupiah(earnings.balance_payable ?? 0)}</p>
              <p>{td("drv.dash.balanceNote")}</p>
              <p>{td("drv.dash.today")}: <strong>{rupiah(earnings.earned_today ?? 0)}</strong> · {(earnings.trips_today ?? 0) === 1 ? td("drv.dash.tripOne", { n: earnings.trips_today ?? 0 }) : td("drv.dash.tripMany", { n: earnings.trips_today ?? 0 })} · {td("drv.dash.thisMonth")}: <strong>{rupiah(earnings.earned_this_month ?? 0)}</strong> · {td("drv.dash.total")}: <strong>{rupiah(earnings.total_earned ?? 0)}</strong> ({(earnings.trips_paid ?? 0) === 1 ? td("drv.dash.paidOne", { n: earnings.trips_paid ?? 0 }) : td("drv.dash.paidMany", { n: earnings.trips_paid ?? 0 })})</p>
              {(earnings.refunded ?? 0) > 0 && <p>{td("drv.dash.refunded", { amount: rupiah(earnings.refunded) })}</p>}
              <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{earnings.payout_note || td("drv.dash.payoutDefault")}</p>
              {Array.isArray(earnings.entries) && earnings.entries.length > 0 && (
                <>
                  <h3 style={{ marginBottom: "0.25rem" }}>{td("drv.dash.recentTitle")}</h3>
                  {earnings.entries.slice(0, 5).map((e) => (
                    <p key={e.id} style={{ fontSize: "0.9rem", margin: "0.25rem 0" }}>
                      {formatDateTime(e.created_at, lang)} · {e.description || e.ref_type || ""} ·{" "}
                      <span style={{ color: e.amount >= 0 ? "#0a7d3b" : "#c0392b" }}>
                        {e.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(e.amount))}
                      </span>
                    </p>
                  ))}
                </>
              )}
              {(!earnings.entries || earnings.entries.length === 0) && (
                <p>{td("drv.dash.noEarnings")}</p>
              )}
            </>
          ) : (
            <>
              <p>{earningsError && earningsError !== "unavailable" ? td("drv.dash.earningsErr", { error: earningsError }) : td("drv.dash.earningsDown")}</p>
              <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{td("drv.dash.earningsNote")}</p>
            </>
          )}
          {/* Tarik saldo (PayoutSection) sengaja di luar blok earnings di
              atas: ia memuat saldonya sendiri lewat GET /drivers/me/payouts,
              jadi driver tetap bisa meminta penarikan walau ringkasan
              ledger earnings gagal dimuat. */}
          <PayoutSection />
          <h2>{td("drv.dash.tripsTitle")}</h2>
          {trips.length === 0 && <p>{td("drv.dash.noTrips")}</p>}
          {trips.slice(0, 20).map((t) => (
            <div className="card" key={t.id}>
              <p><strong>{t.service_type || ""} · {t.variant || ""}</strong> — {statusLabel(t.status, lang)}</p>
              <p>{t.pickup_address || ""} → {t.destination_address || ""}</p>
              <p>{formatDateTime(t.updated_at || t.created_at, lang)} · {t.total_fare != null ? rupiah(t.total_fare) : ""}</p>
            </div>
          ))}
        </div>
      ) : tab === "akun" ? (
        <div className="drv-earn">
          <div className="drv-account-head">
            <button type="button" className="drv-back" onClick={accountBack}>
              {accountView === "menu" ? td("drv.account.back") : td("drv.account.backToAccount")}
            </button>
            <h2>
              {accountView === "edit" ? td("drv.account.editTitle")
                : accountView === "settings" ? td("drv.account.settingsTitle")
                : accountView === "status" ? td("drv.account.statusTitle")
                : accountView === "invite" ? td("drv.account.inviteTitle")
                : accountView === "checkapp" ? td("drv.account.checkTitle")
                : accountView === "qr" ? td("drv.account.qrTitle")
                : accountView === "agreement" ? td("drv.account.agreementTitle")
                : accountView === "help" ? td("drv.account.helpTitle")
                : td("drv.account.title")}
            </h2>
          </div>
          {accountView === "menu" ? (
            <>
              <div className="drv-account-card">
                <span className="drv-account-photo">
                  {facePhotoUrl ? <img src={facePhotoUrl} alt={profile?.name || td("drv.account.title")} /> : avatarInitial}
                </span>
                <div style={{ minWidth: 0 }}>
                  <p className="drv-account-name">{profile?.name || driver?.name || "—"}</p>
                  <p className="drv-account-id">{td("drv.account.driverId", { id: driver?.id || "—" })}</p>
                  <p className="drv-account-rating">
                    {profile?.rating_count > 0 && profile?.rating_avg != null
                      ? `★ ${Number(profile.rating_avg).toFixed(1)} · ${td("drv.account.reviews", { n: profile.rating_count })}`
                      : td("drv.account.noRating")}
                  </p>
                </div>
              </div>
              <p className="drv-account-section">{td("drv.account.menuTitle")}</p>
              <div className="drv-account-menu">
                <button type="button" className="drv-account-item" onClick={startEdit}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                  <span>{td("drv.account.editProfile")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </button>
                <button type="button" className="drv-account-item" onClick={() => setAccountView("settings")}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.24.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.65 0-1.27.4-1.51 1Z" />
                  </svg>
                  <span>{td("drv.account.settings")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </button>
                <button type="button" className="drv-account-item" onClick={() => setAccountView("status")}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z" />
                    <path d="m9 11.5 2 2 4-4" />
                  </svg>
                  <span>{td("drv.account.accountStatus")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </button>
                <button type="button" className="drv-account-item" onClick={() => setAccountView("qr")}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="7" height="7" rx="1" />
                    <rect x="14" y="3" width="7" height="7" rx="1" />
                    <rect x="3" y="14" width="7" height="7" rx="1" />
                    <path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M21 21v.01M18 18h.01" />
                  </svg>
                  <span>{td("drv.account.myQr")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </button>
                <Link href="/dokumen" className="drv-account-item">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 2.5h8L19 8v13.5H6Z" />
                    <path d="M13.5 2.5V8H19" />
                    <path d="M9 12.5h6M9 16h6" />
                  </svg>
                  <span>{td("drv.account.documents")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </Link>
                <button type="button" className="drv-account-item" onClick={() => { setInviteMsg(""); setAccountView("invite"); }}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9.5" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M15.5 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                  <span>{td("drv.account.invite")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </button>
                <button type="button" className="drv-account-item" onClick={() => setAccountView("agreement")}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                    <path d="M14 2v6h6" />
                    <path d="M9 13h6M9 17h6" />
                  </svg>
                  <span>{td("drv.account.agreement")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </button>
                <button type="button" className="drv-account-item" onClick={() => { setHelpOpen(-1); setAccountView("help"); }}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                    <path d="M12 17h.01" />
                  </svg>
                  <span>{td("drv.account.help")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </button>
                <button type="button" className="drv-account-item" onClick={() => setAccountView("checkapp")}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M23 4v6h-6" />
                    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                  </svg>
                  <span>{td("drv.account.checkApp")}</span>
                  <span className="drv-account-chev" aria-hidden="true">›</span>
                </button>
              </div>
            </>
          ) : accountView === "edit" ? (
            <div style={{ maxWidth: 480 }}>
              <p className="sheet-hint">{td("drv.account.editLead")}</p>
              <div className="drv-account-row"><span>{td("drv.account.name")}</span><span>{profile?.name || driver?.name || "—"}</span></div>
              <div className="drv-account-row"><span>{td("drv.account.vehicle")}</span><span>{[profile?.vehicle_brand, profile?.vehicle_plate].filter(Boolean).join(" · ") || "—"}</span></div>
              {/* Kelas kendaraan — hanya-baca di sini (Paket 4, 11 Des 2026):
                  driver tidak bisa mengubah kelas sendiri; perubahan
                  kelas dilakukan admin dari /admin/drivers. */}
              <div className="drv-account-row"><span>{td("drv.account.vehicleClass")}</span><span>{profile?.vehicle_type === "MOBIL"
                ? (profile?.vehicle_category === "xl" ? td("drv.account.carXl") : td("drv.account.carStandard"))
                : profile?.vehicle_type === "MOTOR"
                  ? (profile?.vehicle_category === "comfort" ? td("drv.account.comfort") : td("drv.account.standard"))
                  : td("drv.account.classStandard")}</span></div>
              <p className="drv-account-section">{td("drv.account.email")}</p>
              <form onSubmit={saveEditEmail} className="card">
                <div className="field"><label>{td("drv.account.emailCurrent")}</label><input value={profile?.email || ""} readOnly /></div>
                <div className="field"><label>{td("drv.account.emailNew")}</label><input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} placeholder="nama@email.com" /></div>
                {editEmailSent && (
                  <div className="field"><label>{td("drv.account.codeLabel")}</label><input value={editEmailCode} onChange={(e) => setEditEmailCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" /><small style={{ color: "#5b6b8c" }}>{td("drv.account.emailCodeHint")}</small></div>
                )}
                <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-ghost" onClick={requestEditEmailCode} disabled={editEmailBusy}>{editEmailBusy ? td("drv.account.sending") : td("drv.account.emailSendCode")}</button>
                  <button className="btn" type="submit" disabled={editEmailBusy}>{editEmailBusy ? td("drv.account.saving") : td("drv.account.emailSave")}</button>
                </p>
                {editEmailMsg && <p style={{ margin: "0.5rem 0 0" }}>{editEmailMsg}</p>}
              </form>
              {editEmailVerified === false && (
                <form onSubmit={submitEmailVerifyCode} className="card" style={{ marginTop: "0.75rem" }}>
                  <p className="sheet-hint" style={{ marginTop: 0 }}>{td("drv.account.emailVerifyLead")}</p>
                  {editEmailVerifySent && (
                    <div className="field"><label>{td("drv.account.codeLabel")}</label><input value={editEmailVerifyCode} onChange={(e) => setEditEmailVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" /><small style={{ color: "#5b6b8c" }}>{td("drv.account.emailVerifyHint")}</small></div>
                  )}
                  <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                    <button type="button" className="btn btn-ghost" onClick={requestEmailVerifyCode} disabled={editEmailVerifyBusy}>{editEmailVerifyBusy ? td("drv.account.sending") : td("drv.account.emailVerifySend")}</button>
                    {editEmailVerifySent && <button className="btn" type="submit" disabled={editEmailVerifyBusy}>{editEmailVerifyBusy ? td("drv.account.saving") : td("drv.account.emailVerifySubmit")}</button>}
                  </p>
                  {editEmailVerifyMsg && <p style={{ margin: "0.5rem 0 0" }}>{editEmailVerifyMsg}</p>}
                </form>
              )}
              {editEmailVerified === true && (
                <p className="sheet-hint">✓ {td("drv.account.emailVerifiedBadge")}</p>
              )}
              <p className="drv-account-section">{td("drv.account.phone")}</p>
              <form onSubmit={saveEditPhone} className="card">
                <div className="field"><label>{td("drv.account.phoneCurrent")}</label><input value={profile?.phone || driver?.phone || ""} readOnly /></div>
                <div className="field"><label>{td("drv.account.phoneNew")}</label><input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="0812…" inputMode="tel" /><small style={{ color: "#5b6b8c" }}>{td("drv.account.phoneWarn")}</small></div>
                {editPhoneSent && (
                  <div className="field"><label>{td("drv.account.codeLabel")}</label><input value={editPhoneCode} onChange={(e) => setEditPhoneCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" /><small style={{ color: "#5b6b8c" }}>{td("drv.account.phoneCodeHint")}</small></div>
                )}
                <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-ghost" onClick={requestEditPhoneCode} disabled={editPhoneBusy}>{editPhoneBusy ? td("drv.account.sending") : td("drv.account.phoneSendCode")}</button>
                  <button className="btn" type="submit" disabled={editPhoneBusy}>{editPhoneBusy ? td("drv.account.saving") : td("drv.account.phoneSave")}</button>
                </p>
                {editPhoneMsg && <p style={{ margin: "0.5rem 0 0" }}>{editPhoneMsg}</p>}
              </form>
              <p className="drv-account-section">{td("drv.account.password")}</p>
              <form onSubmit={saveEditPassword} className="card">
                <div className="field"><label>{td("drv.account.oldPassword")}</label><input type="password" value={editOldPw} onChange={(e) => setEditOldPw(e.target.value)} autoComplete="current-password" /></div>
                <div className="field"><label>{td("drv.account.newPassword")}</label><input type="password" value={editNewPw} onChange={(e) => setEditNewPw(e.target.value)} autoComplete="new-password" /></div>
                <div className="field"><label>{td("drv.account.passwordConfirm")}</label><input type="password" value={editNewPwConfirm} onChange={(e) => setEditNewPwConfirm(e.target.value)} autoComplete="new-password" /><small style={{ color: "#5b6b8c" }}>{td("drv.account.passwordHint")}</small></div>
                {editPwSent && (
                  <div className="field"><label>{td("drv.account.codeLabel")}</label><input value={editPwCode} onChange={(e) => setEditPwCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" /></div>
                )}
                <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-ghost" onClick={requestEditPasswordCode} disabled={editPwBusy}>{editPwBusy ? td("drv.account.sending") : td("drv.account.passwordSendCode")}</button>
                  <button className="btn" type="submit" disabled={editPwBusy}>{editPwBusy ? td("drv.account.saving") : td("drv.account.passwordSave")}</button>
                </p>
                {editPwMsg && <p style={{ margin: "0.5rem 0 0" }}>{editPwMsg}</p>}
              </form>
              <p className="drv-account-section">{td("drv.account.photoTitle")}</p>
              <div className="card">
                <p style={{ marginTop: 0 }}>{td("drv.account.photoNote")}</p>
                <p style={{ marginBottom: 0 }}><a className="btn" href={photoRequestHref()}>{td("drv.account.photoRequest")}</a></p>
              </div>
            </div>
          ) : accountView === "settings" ? (
            <>
              <div className="drv-account-row"><span>{td("drv.account.appVersion")}</span><span>v1.0</span></div>
              <p className="drv-account-section">{td("drv.push.title")}</p>
              <DriverPushSettings />
              <p style={{ marginTop: "1rem" }}>
                <button type="button" className="btn btn-ghost drv-account-danger" onClick={logoutDriver}>{td("drv.account.logout")}</button>
              </p>
            </>
          ) : accountView === "status" ? (
            <>
              <div className="drv-account-row"><span>{td("drv.account.regStatus")}</span><span>{driverStatus || profile?.status || "—"}</span></div>
              <div className="drv-account-row"><span>{td("drv.account.rating")}</span><span>{profile?.rating_count > 0 && profile?.rating_avg != null ? `★ ${Number(profile.rating_avg).toFixed(1)} · ${td("drv.account.reviews", { n: profile.rating_count })}` : td("drv.account.noRating")}</span></div>
              <div className="drv-account-row"><span>{td("drv.account.vehicle")}</span><span>{[profile?.vehicle_brand, profile?.vehicle_plate].filter(Boolean).join(" · ") || "—"}</span></div>
              <div className="drv-account-row"><span>{td("drv.account.vehicleClass")}</span><span>{profile?.vehicle_type === "MOBIL"
                ? (profile?.vehicle_category === "xl" ? td("drv.account.carXl") : td("drv.account.carStandard"))
                : profile?.vehicle_type === "MOTOR"
                  ? (profile?.vehicle_category === "comfort" ? td("drv.account.comfort") : td("drv.account.standard"))
                  : td("drv.account.classStandard")}</span></div>
              {(driverStatus || profile?.status) === "APPROVED" && <p className="sheet-hint">{td("drv.docs.regApproved")}</p>}
              {(driverStatus || profile?.status) === "REJECTED" && <p className="sheet-hint">{td("drv.docs.regRejected")}</p>}
              {(driverStatus || profile?.status) === "PENDING" && <p className="sheet-hint">{td("drv.docs.regPending")}</p>}
              <p className="drv-account-section">{td("drv.account.docsTitle")}</p>
              {DRIVER_DOC_TYPES.map((t) => {
                const doc = docsLatest[t.id];
                const status = doc?.status;
                const label = lang === "en" && t.label_en ? t.label_en : t.label;
                return (
                  <div className="drv-account-row" key={t.id}>
                    <span>{label}</span>
                    <span>{status ? td(`drv.docs.status.${String(status).toLowerCase()}`) : td("drv.account.notUploaded")}</span>
                  </div>
                );
              })}
            </>
          ) : accountView === "invite" ? (
            <>
              <p>{td("drv.account.inviteText")}</p>
              <div className="field"><label>{td("drv.account.inviteLink")}</label><input value={inviteLink()} readOnly onFocus={(e) => e.target.select()} /></div>
              <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button type="button" className="btn" onClick={copyInviteLink}>{td("drv.account.copyLink")}</button>
                <button type="button" className="btn btn-ghost" onClick={shareInvite}>{td("drv.account.shareLink")}</button>
              </p>
              {inviteMsg && <p>{inviteMsg}</p>}
            </>
          ) : accountView === "qr" ? (
            <div className="drv-qr-card">
              {qrError ? (
                <p>{qrError}</p>
              ) : !qrDataUrl ? (
                <p>{td("drv.account.qrLoading")}</p>
              ) : (
                <>
                  <img src={qrDataUrl} alt={td("drv.account.qrTitle")} className="drv-qr-img" />
                  <p className="drv-account-name">{profile?.name || driver?.name || "—"}</p>
                  <p className="drv-account-id">{td("drv.account.driverId", { id: driver?.id || "—" })}</p>
                  <p className="drv-qr-note">{td("drv.account.qrNote")}</p>
                  <p className="drv-qr-value">{td("drv.account.qrValue", { value: qrValue })}</p>
                  <p style={{ margin: "1rem 0 0" }}>
                    <a className="btn btn-ghost" href={qrDataUrl} download="kode-qr-driver-tinulung.png">{td("drv.account.qrSave")}</a>
                  </p>
                </>
              )}
            </div>
          ) : accountView === "agreement" ? (
            <div className="drv-agreement">
              <p><span className="drv-draft-badge">{td("drv.account.agreementDraft")}</span></p>
              <p className="sheet-hint" style={{ marginTop: 0 }}>{td("drv.account.agreementDate")}</p>
              <p>{td("drv.account.agreementIntro")}</p>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <div key={n}>
                  <h3>{n}. {td(`drv.account.agreement.s${n}t`)}</h3>
                  <p>{td(`drv.account.agreement.s${n}b`)}</p>
                </div>
              ))}
            </div>
          ) : accountView === "help" ? (
            <>
              <p>{td("drv.account.helpLead")}</p>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <div className="drv-help-item" key={n}>
                  <button
                    type="button"
                    className="drv-help-q"
                    aria-expanded={helpOpen === n}
                    onClick={() => setHelpOpen(helpOpen === n ? -1 : n)}
                  >
                    <span>{td(`drv.account.help.q${n}`)}</span>
                    <span aria-hidden="true">{helpOpen === n ? "−" : "+"}</span>
                  </button>
                  {helpOpen === n && <p className="drv-help-a">{td(`drv.account.help.a${n}`)}</p>}
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="drv-account-row"><span>{td("drv.account.appVersion")}</span><span>v1.0</span></div>
              <p>{td("drv.account.versionCurrent", { v: "v1.0" })}</p>
              <p className="sheet-hint">{td("drv.account.webUpdateNote")}</p>
            </>
          )}
        </div>
      ) : (
        <div className="drv-earn">
          {openChat ? (
            <>
              <p style={{ marginTop: 0 }}>
                <button type="button" className="btn btn-ghost" onClick={() => { setOpenChatOrderId(null); loadChats(); }}>
                  {td("drv.chat.back")}
                </button>
              </p>
              <h2 style={{ marginTop: "0.5rem" }}>
                {openChat.customer_name || td("drv.chat.unknownPassenger")}
                {openChat.service_type ? ` · ${openChat.service_type}` : ""}
              </h2>
              {["COMPLETED", "CANCELLED"].includes(String(openChat.status || "").toUpperCase()) && (
                <p className="sheet-hint">{td("drv.chat.closedHistory")}</p>
              )}
              <OrderChat orderId={openChat.order_id} role="driver" />
            </>
          ) : (
            <>
              <h2 style={{ marginTop: 0 }}>{td("drv.chat.title")}</h2>
              {chatsLoading && <p>{td("drv.chat.loading")}</p>}
              {chatsError && <p>{chatsError}</p>}
              {!chatsLoading && !chatsError && chats.length === 0 && (
                <>
                  <p>{td("drv.chat.empty")}</p>
                  <p className="sheet-hint">{td("drv.chat.emptyHint")}</p>
                </>
              )}
              {chats.map((c) => (
                <button key={c.order_id} type="button" className="drv-chat-item" onClick={() => setOpenChatOrderId(c.order_id)}>
                  <span className="drv-chat-avatar" aria-hidden="true">
                    {((c.customer_name || "P").trim().charAt(0) || "P").toUpperCase()}
                  </span>
                  <span className="drv-chat-body">
                    <span className="drv-chat-top">
                      <strong>{c.customer_name || td("drv.chat.unknownPassenger")}</strong>
                      <span className="drv-chat-time">{formatDateTime(c.last_at, lang)}</span>
                    </span>
                    <span className="drv-chat-sub">
                      {c.service_type || ""}{c.variant ? ` · ${c.variant}` : ""} — {statusLabel(c.status, lang)}
                    </span>
                    <span className="drv-chat-preview">
                      {c.last_attachment_type === "image"
                        ? td("drv.chat.photoPreview")
                        : c.last_attachment_type === "file"
                          ? `${td("drv.chat.filePreview")}${c.last_attachment_name ? ` ${c.last_attachment_name}` : ""}`
                          : (c.last_message || "")}
                    </span>
                  </span>
                  {c.unread_count > 0 && (
                    <span className="drv-chat-unread">{c.unread_count > 99 ? "99+" : c.unread_count}</span>
                  )}
                </button>
              ))}
            </>
          )}
        </div>
      )}
      <nav className="drv-nav">
        <button type="button" className={tab === "beranda" ? "on" : ""} onClick={() => setTab("beranda")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 11.5 12 3.5l9 8" />
            <path d="M5.5 10.5V20h13v-9.5" />
          </svg>
          <span>{td("drv.home.tabHome")}</span>
        </button>
        <button type="button" className={tab === "pendapatan" ? "on" : ""} onClick={() => setTab("pendapatan")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
            <rect x="2.5" y="6" width="19" height="13" rx="2.5" />
            <path d="M2.5 10h19" />
            <circle cx="17.5" cy="14.5" r="1.4" fill="currentColor" stroke="none" />
          </svg>
          <span>{td("drv.home.tabEarnings")}</span>
        </button>
        <button type="button" className={tab === "pesan" ? "on" : ""} onClick={() => setTab("pesan")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
          </svg>
          <span>{td("drv.home.tabMessages")}</span>
          {totalUnread > 0 && (
            <span className="drv-nav-badge">{totalUnread > 99 ? "99+" : totalUnread}</span>
          )}
        </button>
        <Link href="/dokumen" className="">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 2.5h8L19 8v13.5H6Z" />
            <path d="M13.5 2.5V8H19" />
            <path d="M9 12.5h6M9 16h6" />
          </svg>
          <span>{td("drv.home.tabDocs")}</span>
        </Link>
      </nav>
    </div>
  );
}
