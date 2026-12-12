"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, fetchMySession, getDriverSession, setDriverSession, DRIVER_DOC_TYPES, driverHeaders } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import DriverOnlineHeartbeat from "../../components/DriverOnlineHeartbeat";
import DriverBottomNav from "../../components/DriverBottomNav";
import { driverDict } from "../../lib/i18n/driver";
import { thumbUrl } from "../../lib/tinulung-thumb-url";
import { docRequiresExpiry, docExpiryState, jakartaToday } from "../../lib/tinulung-doc-expiry";
import { prepareUploadFile, postMultipart } from "../../lib/tinulung-upload-client";
import {
  driverStatusLabelKey,
  effectiveDriverStatus,
  isDriverAppealStatus,
  buildDriverAppealMailto,
  needsApprovedReuploadConfirm,
} from "../../lib/tinulung-driver-status";

// Dokumen driver: 6 jenis (KTP, SIM, STNK, FOTO_KENDARAAN, FOTO_WAJAH wajib;
// SKCK opsional — ditulis jelas).
//   Upload: file dipilih lalu dikirim LANGSUNG ke server sebagai
//     multipart/form-data ke POST /api/tinulung/drivers/[id]/documents
//     (JPG/PNG/WebP/PDF, maks 5 MB). File tersimpan di database server
//     — bukan tautan, bukan penyimpanan driver sendiri — dan hanya
//     bisa dibuka driver pemilik + admin.
//   Status: dibaca dari server (GET .../documents) — status TERBARU
//     per jenis + alasan penolakan bila ditolak. Upload ulang dokumen
//     yang ditolak membuat statusnya PENDING lagi.
//   Unduh: tautan download_url (route /file, butuh sesi) untuk melihat
//     file yang sudah tersimpan; gambar juga tampil sebagai thumbnail.
//
// Sesi (inspeksi 12 Des 2026): halaman TIDAK bergantung hanya pada
// cache localStorage. Cache ada -> langsung tampil (tanpa kedip);
// cache kosong -> sesi server diambil lewat fetchMySession()
// (user.driver_id) dan cache dipulihkan. Benar-benar tidak ada sesi
// -> ajakan masuk (/masuk), BUKAN form ketik ID manual. ID driver
// ditampilkan kecil + bisa disalin supaya driver tahu ID-nya.
//
// Sesudah unggah sukses, badge seksi berubah SEKETIKA dari dokumen di
// respons server dan pesan sukses tampil DI SEKSI itu (terlihat tanpa
// gulir ke atas); status lengkap tetap di-refresh di latar. Input
// file direset supaya nama file lama hilang.
//
// Keterangan SIM menyesuaikan vehicle_type driver. GET .../documents
// BELUM mengirim vehicle_type (hanya driver_status + latest_by_type),
// jadi jenis kendaraan dibaca dari GET /drivers?id= — jalur yang sama
// dengan dashboard. Bila belum terbaca, catatan gabungan lama dipakai
// (tidak mengklaim SIM yang salah).
//
// Dua bahasa: kamus drv.docs.* di app/lib/i18n/driver.js lewat td();
// label tiap jenis dari DRIVER_DOC_TYPES (label/label_en); cap waktu
// dokumen selalu zona WIB (Asia/Jakarta), bukan zona perangkat.
const DOC_ICONS = {
  KTP: (<><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><circle cx="8" cy="11" r="2.2" /><path d="M5.2 16.4c.7-1.4 4.9-1.4 5.6 0M14 9.5h4.5M14 13h4.5" /></>),
  SIM: (<><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><circle cx="8" cy="11" r="2.2" /><path d="M14 9.5h4.5M14 13h4.5M5.5 16.5h13" /></>),
  STNK: (<><path d="M6 2.5h8L19 8v13.5H6Z" /><path d="M13.5 2.5V8H19M9 12.5h6M9 16h6" /></>),
  FOTO_KENDARAAN: (<><path d="M4 16.5 5.6 9.8A2 2 0 0 1 7.5 8.3h9a2 2 0 0 1 1.9 1.5L20 16.5" /><path d="M3 16.5h18v3h-2.2M3 19.5h2.2" /><circle cx="7" cy="19.5" r="1.8" /><circle cx="17" cy="19.5" r="1.8" /></>),
  FOTO_WAJAH: (<><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20c1.2-3.4 4-5 7.5-5s6.3 1.6 7.5 5" /></>),
  SKCK: (<><path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z" /><path d="m9 11.5 2 2 4-4" /></>),
};
const DOC_ICON_FALLBACK = (<><path d="M6 2.5h8L19 8v13.5H6Z" /><path d="M13.5 2.5V8H19" /></>);

// Enum server -> kunci label ramah. Enum tak dikenal TIDAK ditampilkan
// mentah (mis. "PENDING"); jatuh ke label "dalam proses".
const DOC_STATUS_LABEL_KEY = {
  PENDING: "drv.docs.status.pending",
  APPROVED: "drv.docs.status.approved",
  REJECTED: "drv.docs.status.rejected",
  EXPIRED: "drv.docs.status.expired",
};
const REQUIRED_TYPES = DRIVER_DOC_TYPES.filter((t) => !t.optional);

// Cap waktu unggah selalu WIB, apa pun zona perangkat driver.
function formatWib(iso, lang) {
  if (!iso) return "—";
  try {
    const s = new Date(iso).toLocaleString(lang === "en" ? "en-US" : "id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
    return `${s} WIB`;
  } catch {
    return String(iso);
  }
}

function isImageDoc(doc) {
  if (!doc) return false;
  if (doc.mime_type) return String(doc.mime_type).startsWith("image/");
  return /\.(jpe?g|png|webp)$/i.test(doc.file_name || "");
}

// Pemilih file satu seksi: input asli tersembunyi tapi tetap bisa
// difokus keyboard; tombol label Bahasa Indonesia ("Pilih foto")
// menggantikan kontrol bawaan browser yang berbahasa Inggris.
// Pratinjau: gambar terpilih (object URL) didahulukan, lalu gambar
// tersimpan dari download_url; PDF tetap tautan "Lihat file".
function DocFilePicker({ td, typeId, label, file, savedDoc, disabled, onPick, priority = false }) {
  const inputId = `drv-doc-file-${typeId}`;
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file || !String(file.type || "").startsWith("image/")) {
      setPreview("");
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // Thumbnail versi kecil (?thumb=144 untuk slot 72px retina),
  // bukan foto penuh s.d. 5 MB (performa 12 Des 2026). Tautan
  // "Lihat file" tetap membuka berkas asli.
  const savedPreview = !file && savedDoc?.download_url && isImageDoc(savedDoc)
    ? thumbUrl(savedDoc.download_url, 144)
    : "";
  const thumb = preview || savedPreview;
  return (
    <div className="drv2-doc-picker">
      {(thumb || (savedDoc && isImageDoc(savedDoc))) && (
        <span className="drv2-doc-thumb-wrap" aria-hidden={!thumb || undefined}>
          {thumb ? (
            <img src={thumb} alt={label} className="drv2-doc-thumb" width="72" height="72" decoding="async" loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} />
          ) : (
            <span className="drv2-doc-thumb drv2-doc-thumb-empty" />
          )}
        </span>
      )}
      <div className="drv2-doc-picker-main">
        <input
          id={inputId}
          type="file"
          accept="image/*,.pdf"
          disabled={disabled}
          className="drv2-doc-file-input"
          onChange={(e) => {
            const picked = e.target.files?.[0] || null;
            // Reset nilai input: memilih file yang sama lagi tetap
            // memicu onChange dan nama file lama tidak tertinggal.
            e.target.value = "";
            onPick(picked);
          }}
          onCancel={(e) => {
            e.target.value = "";
            onPick(null);
          }}
        />
        <label
          htmlFor={disabled ? undefined : inputId}
          className={`drv2-doc-pick${disabled ? " is-disabled" : ""}`}
          aria-disabled={disabled || undefined}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 8h3l2-2.5h6L17 8h3v11H4Z" /><circle cx="12" cy="13" r="3.2" />
          </svg>
          {file ? td("drv.docs.changePhoto") : td("drv.docs.choosePhoto")}
        </label>
        {file && (
          <small className="drv2-doc-chosen">
            {td("drv.docs.chosen", { name: file.name, kb: Math.max(1, Math.round(file.size / 1024)) })}
          </small>
        )}
      </div>
    </div>
  );
}

export default function DriverDokumen() {
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  // "checking" (memulihkan sesi server, jangan kedip form/ajakan),
  // "none" (tidak ada sesi), "ready".
  const [sessionState, setSessionState] = useState("checking");
  const [driver, setDriver] = useState(null);
  const [files, setFiles] = useState({}); // type -> File
  const [expiryDates, setExpiryDates] = useState({}); // type -> 'YYYY-MM-DD' (SIM/STNK wajib)
  const [latest, setLatest] = useState({}); // type -> dokumen terbaru dari server
  const [driverStatus, setDriverStatus] = useState("");
  // Alasan admin REJECTED/SUSPENDED (migrasi 051) + nama untuk
  // mailto banding CS; kosong bila tidak diisi admin.
  const [driverStatusReason, setDriverStatusReason] = useState("");
  const [driverName, setDriverName] = useState("");
  const [vehicleType, setVehicleType] = useState("");
  const [driverCode, setDriverCode] = useState(""); // TL-xxxx tampil
  const [loaded, setLoaded] = useState(false);
  const [sending, setSending] = useState(null);
  // Pesan per-seksi: { [typeId]: { kind: "ok"|"err", text } }.
  const [sectionMsg, setSectionMsg] = useState({});
  const [copied, setCopied] = useState(false);
  // Badge belum dibaca menu bawah (komponen bersama DriverBottomNav):
  // sama seperti dashboard, dari daftar percakapan yang sama.
  const [unread, setUnread] = useState(0);
  const sessionCheckedRef = useRef(false);

  const loadStatus = useCallback(async (driverId) => {
    const r = await apiFetch(`/drivers/${driverId}/documents`, { headers: driverHeaders() });
    if (r.ok) {
      try {
        window.localStorage.setItem("tinulung-driver-docs-v1", JSON.stringify({
          driver_id: String(driverId), latest: r.data?.latest_by_type || {},
          driver_status: r.data?.driver_status || "", driver_code: r.data?.driver_code || "",
          driver_name: r.data?.driver_name || "", saved_at: Date.now(),
        }));
      } catch {}
      setLatest(r.data?.latest_by_type || {});
      setDriverStatus(r.data?.driver_status || "");
      setDriverStatusReason(r.data?.driver_status_reason || "");
      if (r.data?.driver_code) setDriverCode(r.data.driver_code);
      if (r.data?.driver_name) setDriverName(r.data.driver_name);
      // Bila API kelak mengirim vehicle_type di sini, pakai itu.
      if (r.data?.vehicle_type) setVehicleType(String(r.data.vehicle_type).toUpperCase());
      setLoaded(true);
      return true;
    }
    setLoaded(true);
    return false;
  }, []);

  // Jenis kendaraan untuk keterangan SIM (jalur dashboard yang sama).
  const loadVehicleType = useCallback(async (driverId) => {
    const r = await apiFetch(`/drivers?id=${encodeURIComponent(driverId)}`, { headers: driverHeaders() });
    if (r.ok) {
      const d = r.data?.driver || r.data || {};
      if (d.vehicle_type) setVehicleType(String(d.vehicle_type).toUpperCase());
      if (d.driver_code) setDriverCode(d.driver_code);
      if (d.name) setDriverName(d.name);
      if (d.status_reason) setDriverStatusReason(d.status_reason);
    }
  }, []);

  // Pulihkan sesi: cache dulu (tampil seketika), lalu cocokkan dengan
  // sesi server di latar. Cache kosong -> tunggu sesi server sebelum
  // memutuskan menampilkan ajakan masuk.
  useEffect(() => {
    if (sessionCheckedRef.current) return;
    sessionCheckedRef.current = true;
    const cache = getDriverSession();
    if (cache?.id) {
      setDriver(cache);
      setSessionState("ready");
      // Snapshot Dokumen kunjungan terakhir: tampil seketika,
      // status server menimpa di latar (skeleton hanya kunjungan
      // pertama tanpa cache).
      try {
        const snap = JSON.parse(window.localStorage.getItem("tinulung-driver-docs-v1") || "null");
        if (snap && String(snap.driver_id) === String(cache.id) && Date.now() - Number(snap.saved_at || 0) < 86400000) {
          setLatest(snap.latest || {});
          // Status pendaftaran dari snapshot hanya dipercaya 15
          // menit: snapshot lama bisa menulis PENDING padahal
          // server sudah APPROVED (temuan 12 Des 2026). Daftar
          // dokumen tetap tampil seketika; baris status menunggu
          // respons server (loadStatus selalu menimpa).
          if (Date.now() - Number(snap.saved_at || 0) < 900000) {
            setDriverStatus(snap.driver_status || "");
          }
          setDriverCode(snap.driver_code || "");
          setDriverName(snap.driver_name || "");
          setLoaded(true);
        }
      } catch {}
    }
    (async () => {
      const user = await fetchMySession().catch(() => null);
      if (user?.driver_id) {
        if (user.driver_id !== cache?.id) {
          const restored = { id: user.driver_id, name: user.name || cache?.name || null };
          setDriverSession(restored);
          setDriver(restored);
        }
        setSessionState("ready");
      } else if (!cache?.id) {
        setSessionState("none");
      }
      // Cache ada tapi sesi server kosong: biarkan halaman tampil;
      // loadStatus yang gagal 401/403 akan menurunkan ke ajakan masuk.
    })();
  }, []);

  useEffect(() => {
    if (sessionState !== "ready" || !driver?.id) return;
    let cancelled = false;
    (async () => {
      const ok = await loadStatus(driver.id);
      if (!ok && !cancelled) {
        // Cache mungkin basi (sesi berakhir / driver lain): periksa
        // sesi server sekali lagi sebelum menyerah.
        const user = await fetchMySession().catch(() => null);
        if (cancelled) return;
        if (user?.driver_id && user.driver_id !== driver.id) {
          const restored = { id: user.driver_id, name: user.name || null };
          setDriverSession(restored);
          setDriver(restored);
        } else if (!user?.driver_id) {
          setSessionState("none");
        }
      }
    })();
    loadVehicleType(driver.id);
    // Badge Pesan menu bawah: hitungan belum dibaca yang sama dengan
    // dashboard (GET /drivers/me/chats). Gagal = badge tidak tampil,
    // bukan angka karangan.
    (async () => {
      const r = await apiFetch("/drivers/me/chats", { headers: driverHeaders() });
      if (cancelled || !r.ok) return;
      const list = Array.isArray(r.data) ? r.data : r.data?.chats || [];
      setUnread(list.reduce((n, c) => n + (c.unread_count || 0), 0));
    })();
    return () => { cancelled = true; };
  }, [sessionState, driver, loadStatus, loadVehicleType]);

  function setMsgFor(typeId, kind, text) {
    setSectionMsg((m) => ({ ...m, [typeId]: text ? { kind, text } : null }));
  }

  const sendingRef = useRef(false);
  async function submit(t) {
    if (sendingRef.current) return;
    const typeId = t.id;
    const label = lang === "en" && t.label_en ? t.label_en : t.label;
    const file = files[typeId];
    if (!file) {
      setMsgFor(typeId, "err", td("drv.docs.noFile"));
      return;
    }
    // SIM/STNK wajib tanggal kedaluwarsa tidak lampau (audit 11) —
    // server menegakkan yang sama, ini hanya umpan balik cepat.
    const expiryDate = expiryDates[typeId] || "";
    if (docRequiresExpiry(typeId)) {
      if (!expiryDate) {
        setMsgFor(typeId, "err", td("drv.docs.expiryRequired", { type: label }));
        return;
      }
      if (expiryDate < jakartaToday()) {
        setMsgFor(typeId, "err", td("drv.docs.expiryPast", { type: label }));
        return;
      }
    }
    // Driver APPROVED unggah ulang dokumen wajib: status turun
    // menunggu verifikasi + offline selama ditinjau — konfirmasi
    // dulu, jangan langsung unggah (poin 5). Batal = file tetap
    // terpilih, tidak ada yang terkirim.
    if (
      needsApprovedReuploadConfirm({
        driverStatus: effectiveDriverStatus({
          driverStatus,
          allRequiredApproved: REQUIRED_TYPES.every((r) => latest[r.id]?.status === "APPROVED"),
        }),
        optional: t.optional,
      }) &&
      !window.confirm(td("drv.docs.reuploadApprovedConfirm", { type: label }))
    ) {
      return;
    }
    sendingRef.current = true;
    setSending(typeId);
    setMsgFor(typeId, "ok", "");
    // HEIC iPhone dikonversi + foto >5 MB dikecilkan di browser;
    // unggahan punya timeout 60 detik (audit 12 Des 2026).
    const prepared = await prepareUploadFile(file, { allowPdf: true });
    if (!prepared.file) {
      sendingRef.current = false;
      setSending(null);
      setMsgFor(typeId, "err", td("drv.docs.uploadFailed", {
        error: prepared.error === "too_big"
          ? "File terlalu besar (maks 5 MB)."
          : "Jenis file tidak didukung. Pakai JPG, PNG, WebP, atau PDF.",
      }));
      return;
    }
    const form = new FormData();
    form.append("doc_type", typeId);
    form.append("file", prepared.file);
    if (expiryDate) form.append("expires_at", expiryDate);
    let res;
    let raw = null;
    try {
      ({ res, raw } = await postMultipart(`/api/tinulung/drivers/${driver.id}/documents`, form));
    } catch {
      sendingRef.current = false;
      setSending(null);
      setMsgFor(typeId, "err", td("drv.docs.sendFail"));
      return;
    }
    sendingRef.current = false;
    setSending(null);
    if (res.ok && raw?.ok) {
      // Badge + meta seksi berubah seketika dari respons server,
      // tanpa menunggu refresh status selesai.
      const doc = raw.data?.document || {
        doc_type: typeId,
        status: "PENDING",
        file_name: prepared.file.name,
        mime_type: prepared.file.type,
        created_at: new Date().toISOString(),
        download_url: null,
      };
      setLatest((m) => ({ ...m, [typeId]: doc }));
      setFiles((m) => ({ ...m, [typeId]: null }));
      setExpiryDates((m) => ({ ...m, [typeId]: "" }));
      setMsgFor(typeId, "ok", td("drv.docs.saved", { type: label }));
      // Refresh status lengkap di latar (status pendaftaran, dsb.).
      loadStatus(driver.id);
    } else if (res.status === 401) {
      setMsgFor(typeId, "err", td("drv.docs.sessionExpired"));
    } else {
      setMsgFor(typeId, "err", td("drv.docs.uploadFailed", { error: raw?.error || `HTTP ${res.status}` }));
    }
  }

  async function copyDriverId() {
    try {
      await navigator.clipboard.writeText(String(driverCode || driver.driver_code || ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard ditolak browser: ID tetap bisa dipilih manual
      // (user-select: all di CSS).
    }
  }

  const backArrow = (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
  const head = (backHref, backLabelKey) => (
    <div className="drv2-docs-head">
      <Link href={backHref} className="drv2-back" aria-label={td(backLabelKey)}>{backArrow}</Link>
      <h2 className="drv2-docs-title">{td("drv.docs.title")}</h2>
    </div>
  );

  if (sessionState === "checking") {
    return (
      <div className="drv2-page drv2-docs">
        {head("/", "drv.login.back")}
        <p className="lead" role="status">{td("drv.docs.sessionLoading")}</p>
      </div>
    );
  }

  if (sessionState === "none" || !driver?.id) {
    return (
      <div className="drv2-page drv2-docs">
        {head("/", "drv.login.back")}
        <p className="lead">{td("drv.docs.signInLead")}</p>
        <p>
          <Link href="/masuk" className="btn drv2-doc-signin">{td("drv.docs.signIn")}</Link>
        </p>
        <p>{td("drv.docs.notRegistered")} <Link href="/daftar">{td("drv.docs.registerHere")}</Link></p>
      </div>
    );
  }

  // Progres dokumen wajib: terunggah = status PENDING/APPROVED
  // (ditolak/kedaluwarsa harus diunggah ulang, tidak dihitung).
  const uploadedCount = REQUIRED_TYPES.filter((t) => {
    const s = latest[t.id]?.status;
    return s === "PENDING" || s === "APPROVED";
  }).length;
  const approvedCount = REQUIRED_TYPES.filter((t) => latest[t.id]?.status === "APPROVED").length;
  const allUploaded = uploadedCount === REQUIRED_TYPES.length;
  const allApproved = approvedCount === REQUIRED_TYPES.length;

  // Status tampil jujur: snapshot basi PENDING tidak boleh menulis
  // "Menunggu verifikasi" bila semua dokumen wajib sudah APPROVED.
  const shownStatus = effectiveDriverStatus({ driverStatus, allRequiredApproved: allApproved });
  const regSuffix = shownStatus === "APPROVED"
    ? td("drv.docs.regApproved")
    : shownStatus === "REJECTED"
      ? td("drv.docs.regRejected")
      : shownStatus === "SUSPENDED"
        ? td("drv.docs.regSuspended")
        : allUploaded
          ? td("drv.docs.regPending")
          : td("drv.docs.regPendingUpload");

  return (
    <div className="drv2-page drv2-docs">
      {/* Heartbeat lokasi tetap jalan di Dokumen (12 Des 2026):
          komponen ini sebelumnya hanya di dashboard, jadi membuka
          Dokumen menghentikan heartbeat dan auto-offline 150 detik
          menyapu driver yang sedang ONLINE. Tick-nya membaca status
          server dulu dan hanya mengirim lokasi bila memang ONLINE,
          jadi aman dipasang tanpa tahu status lokal. */}
      <DriverOnlineHeartbeat driverId={driver.id} expectedOnline />
      {head("/dashboard", "drv.earn.back")}
      <p className="lead">{td("drv.docs.lead")}</p>
      <p className="drv2-doc-id">
        <span>{td("drv.docs.idLabel")}:</span>
        <code>{driverCode || driver.driver_code || "—"}</code>
        <button type="button" className="drv2-doc-copy" onClick={copyDriverId}>
          {copied ? td("drv.docs.copied") : td("drv.docs.copyId")}
        </button>
      </p>
      {shownStatus && (
        <p className="drv2-docs-status">
          {td("drv.docs.regStatus")}{" "}
          <strong>{td(driverStatusLabelKey(shownStatus))}</strong>
          {regSuffix}
        </p>
      )}
      {isDriverAppealStatus(shownStatus) && (
        <div className="drv2-docs-status">
          {driverStatusReason && (
            <p className="drv2-doc-reject" style={{ marginTop: 0 }}>
              {td("drv.status.reason", { reason: driverStatusReason })}
            </p>
          )}
          <p style={{ margin: driverStatusReason ? "8px 0 0" : 0 }}>{td("drv.status.appealNote")}</p>
          <p style={{ margin: "10px 0 0" }}>
            <a
              className="btn drv2-doc-signin"
              href={buildDriverAppealMailto({
                subject: td("drv.status.appealSubject", { id: driverCode || driver.driver_code || "—" }),
                body: td("drv.status.appealBody", {
                  id: driverCode || driver.driver_code || "—",
                  name: driverName || driver.name || "—",
                  status: td(driverStatusLabelKey(shownStatus)),
                }),
              })}
            >
              {td("drv.status.appealButton")}
            </a>
          </p>
        </div>
      )}
      {loaded && (
        <div className="drv2-doc-progress">
          <p className="drv2-doc-progress-text" role="status">
            {allApproved
              ? td("drv.docs.progressApproved")
              : allUploaded
                ? td("drv.docs.progressAll")
                : td("drv.docs.progress", { done: uploadedCount, total: REQUIRED_TYPES.length })}
          </p>
          <div
            className="drv2-doc-progress-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={REQUIRED_TYPES.length}
            aria-valuenow={uploadedCount}
            aria-label={td("drv.docs.progress", { done: uploadedCount, total: REQUIRED_TYPES.length })}
          >
            <span style={{ width: `${(uploadedCount / REQUIRED_TYPES.length) * 100}%` }} />
          </div>
        </div>
      )}
      <div className="drv2-docs-rule">
        <p className="drv2-docs-rule-title">{td("drv.docs.avatarRuleTitle")}</p>
        <p>{td("drv.docs.avatarRuleNote")}</p>
      </div>
      {!loaded && (
        <div className="drv2-docs-list" role="status" aria-label={td("drv.docs.loading")}>
          {DRIVER_DOC_TYPES.map((t) => (
            <div className="drv2-doc-row drv2-doc-skeleton" key={t.id} aria-hidden="true">
              <span className="drv2-doc-skel-line wide" />
              <span className="drv2-doc-skel-line" />
              <span className="drv2-doc-skel-thumb" />
            </div>
          ))}
        </div>
      )}
      {loaded && (
      <div className="drv2-docs-list">
        {DRIVER_DOC_TYPES.map((t, docIndex) => {
          const file = files[t.id];
          const doc = latest[t.id];
          const status = doc?.status;
          const label = lang === "en" && t.label_en ? t.label_en : t.label;
          let note = lang === "en" && t.note_en ? t.note_en : t.note;
          if (t.id === "SIM" && vehicleType) {
            note = vehicleType === "MOTOR"
              ? td("drv.docs.simNoteMotor")
              : vehicleType === "MOBIL"
                ? td("drv.docs.simNoteCar")
                : td("drv.docs.simNoteOther");
          }
          const msg = sectionMsg[t.id];
          const busy = sending === t.id;
          return (
            <div className="drv2-doc-row" key={t.id}>
              <div className="drv2-doc-head">
                <span className="drv2-doc-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    {DOC_ICONS[t.id] || DOC_ICON_FALLBACK}
                  </svg>
                </span>
                <span className="drv2-doc-main">
                  <span className="drv2-doc-title">
                    {label}
                    {t.optional && <span className="drv2-doc-chip blue">{td("drv.docs.optional")}</span>}
                  </span>
                  <span className="drv2-doc-sub">{note}</span>
                </span>
                <span className={`drv2-doc-chip ${status === "APPROVED" ? "ok" : status === "PENDING" ? "warn" : status ? "bad" : "blue"}`}>
                  {status
                    ? td(DOC_STATUS_LABEL_KEY[status] || "drv.docs.status.unknown")
                    : td("drv.account.notUploaded")}
                </span>
              </div>
              {status ? (
                <p className="drv2-doc-meta">
                  {td("drv.docs.uploadedAt", { when: formatWib(doc.created_at, lang) })}
                </p>
              ) : null}
              {status === "REJECTED" && doc.rejection_reason && (
                <p className="drv2-doc-reject">{td("drv.docs.rejectReason", { reason: doc.rejection_reason })}</p>
              )}
              {status === "EXPIRED" && (
                <p className="drv2-doc-expired">{td("drv.docs.expiredNote")}</p>
              )}
              {doc && docRequiresExpiry(t.id) && (() => {
                const ex = docExpiryState(doc);
                const fmt = (d) => d ? new Date(`${d}T00:00:00+07:00`).toLocaleDateString(lang === "en" ? "en-US" : "id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }) : "—";
                if (ex.state === "expired") return <p className="drv2-doc-expired" role="alert">{td("drv.docs.expiredOn", { type: label, date: fmt(ex.expiresAt) })}</p>;
                if (ex.state === "expiring") return <p className="drv2-doc-expired" role="status">{td("drv.docs.expiringSoon", { type: label, days: ex.daysLeft, date: fmt(ex.expiresAt) })}</p>;
                if (ex.state === "missing") return <p className="drv2-doc-expired" role="status">{td("drv.docs.expiryMissing", { type: label, date: fmt(ex.graceUntil) })}</p>;
                if (ex.state === "missing_expired") return <p className="drv2-doc-expired" role="alert">{td("drv.docs.expiryMissingNoGrace", { type: label })}</p>;
                if (ex.expiresAt) return <p className="drv2-doc-meta">{td("drv.docs.expiresOn", { date: fmt(ex.expiresAt) })}</p>;
                return null;
              })()}
              {doc?.download_url && (
                <p className="drv2-doc-view"><a href={doc.download_url} target="_blank" rel="noreferrer">{td("drv.docs.viewFile")}</a></p>
              )}
              <div className="drv2-doc-upload">
                <div className="field">
                  <label htmlFor={`drv-doc-file-${t.id}`}>
                    {status ? td("drv.docs.reuploadLabel") : td("drv.docs.uploadLabel")}
                  </label>
                  <DocFilePicker
                    td={td}
                    typeId={t.id}
                    label={label}
                    file={file || null}
                    savedDoc={doc || null}
                    priority={docIndex === 0}
                    disabled={busy}
                    onPick={(picked) => {
                      setFiles((m) => ({ ...m, [t.id]: picked }));
                      if (picked) setMsgFor(t.id, "ok", "");
                    }}
                  />
                </div>
                {docRequiresExpiry(t.id) && (
                  <div className="field">
                    <label htmlFor={`drv-doc-expiry-${t.id}`}>{td("drv.docs.expiryLabel", { type: label })}</label>
                    <input
                      id={`drv-doc-expiry-${t.id}`}
                      type="date"
                      min={jakartaToday()}
                      value={expiryDates[t.id] || ""}
                      disabled={busy}
                      onChange={(e) => setExpiryDates((m) => ({ ...m, [t.id]: e.target.value }))}
                    />
                    <small style={{ color: "#5b6b8c" }}>{td("drv.docs.expiryHint", { type: label })}</small>
                  </div>
                )}
                <button
                  type="button"
                  className="btn drv2-doc-upload-btn"
                  disabled={busy || !file || (docRequiresExpiry(t.id) && !expiryDates[t.id])}
                  onClick={() => submit(t)}
                >
                  {busy ? td("drv.docs.uploading") : status ? td("drv.docs.reupload") : td("drv.docs.upload")}
                </button>
                {msg && (
                  <p
                    className={`drv2-doc-msg ${msg.kind}`}
                    role={msg.kind === "err" ? "alert" : "status"}
                  >
                    {msg.text}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}
      <DriverBottomNav td={td} active="dokumen" unread={unread} className="drv2-docs-nav" />
    </div>
  );
}
