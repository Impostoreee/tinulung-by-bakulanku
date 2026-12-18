"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ServiceIcon from "./ServiceIcon";
import { PROMOS } from "../lib/promos";
import { apiFetch, customerHeaders, statusLabel } from "../lib/tinulung-api";
import { getAccount, getSession, syncSessionFromServer } from "../lib/dashboard";
import { rupiah } from "../lib/services-public";

// Lonceng notifikasi Beranda (Andrea 18 Des 2026 18:22 WIB):
// klik TIDAK lagi membuka Aktivitas, melainkan sheet notifikasi
// khusus berkelompok Promo / Sistem / Keamanan.
//
// Sumber data — semuanya asli, tidak ada notifikasi karangan:
// - Promo: dua voucher ASLI app/lib/promos.js. Voucher pengguna
//   baru disembunyikan bila riwayat membuktikan sudah ada order
//   selesai (GET /rides/history?status=COMPLETED, pagination
//   .total); kelayakan final tetap divalidasi server saat order.
// - Sistem: belum ada sumber pengumuman sistem di kode/DB/admin,
//   jadi kelompok ini jujur "Belum ada pemberitahuan sistem",
//   ditambah pemberitahuan akun faktual saja (order aktif asli,
//   alamat tersimpan masih kosong) bila datanya memang begitu.
// - Keamanan: GET /auth/sessions (riwayat masuk asli: perangkat
//   + waktu; IP/lokasi memang tidak disimpan server). Sesi lain
//   yang aktif dan dibuat <= 7 hari dilabeli "Masuk baru
//   terdeteksi" — bukan klaim mencurigakan.
// Badge: hanya titik (tanpa angka karangan) bila ada order aktif
// asli atau sesi masuk lain yang belum pernah dilihat di
// perangkat ini (penanda terbaca lokal per akun, localStorage).
// Tamu: sheet sama berisi promo publik + ajakan masuk untuk
// notifikasi akun (sistem/keamanan butuh akun).

const NEW_LOGIN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function seenKey() {
  const acc = getAccount() || getSession() || {};
  const who = acc.id || acc.email || acc.phone || "akun";
  return `tinulung-notif-seen:${who}`;
}

function readSeen() {
  try {
    return Number(localStorage.getItem(seenKey())) || 0;
  } catch {
    return 0;
  }
}

function writeSeen(ts) {
  try {
    localStorage.setItem(seenKey(), String(ts));
  } catch {
    /* abaikan */
  }
}

function formatWhen(value, lang) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(lang === "en" ? "en-GB" : "id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function NotificationBell({ lang = "id", activeOrder = null, hasSavedPlaces = null }) {
  const en = lang === "en";
  const [open, setOpen] = useState(false);
  // Chip saring sejajar (Andrea 18 Des 2026 18:34 WIB):
  // Semua / Promo / Sistem / Keamanan.
  const [filter, setFilter] = useState("all");
  const [authKnown, setAuthKnown] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [unseenLogin, setUnseenLogin] = useState(false);
  // loading | ok | error — hanya kelompok Keamanan + kelayakan
  // voucher pengguna baru yang menunggu jaringan; promo dasar
  // dari konstanta asli tampil seketika.
  const [dataState, setDataState] = useState("idle");
  const [sessions, setSessions] = useState([]);
  const [completedTotal, setCompletedTotal] = useState(null);
  const [dragY, setDragY] = useState(0);
  const bellRef = useRef(null);
  const closeRef = useRef(null);
  const dragRef = useRef(null);

  const loadData = useCallback(async () => {
    setDataState("loading");
    const [sessRes, histRes] = await Promise.all([
      apiFetch("/auth/sessions", { headers: customerHeaders() }).catch(() => null),
      apiFetch("/rides/history?status=COMPLETED&page=1&limit=1", {
        headers: customerHeaders(),
      }).catch(() => null),
    ]);
    const list = Array.isArray(sessRes?.data?.sessions) ? sessRes.data.sessions : null;
    if (list) setSessions(list);
    const total = histRes?.data?.pagination?.total;
    if (typeof total === "number") setCompletedTotal(total);
    setDataState(list ? "ok" : "error");
    return list;
  }, []);

  // Titik penanda masuk-baru: satu panggilan ringan riwayat sesi
  // saat Beranda tampil (hanya bila masuk). Sesi lain yang dibuat
  // sesudah penanda terbaca lokal = belum dilihat.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!getSession()) await syncSessionFromServer().catch(() => null);
      if (cancelled) return;
      const isIn = Boolean(getSession());
      setLoggedIn(isIn);
      setAuthKnown(true);
      if (!isIn) return;
      const r = await apiFetch("/auth/sessions", { headers: customerHeaders() }).catch(() => null);
      if (cancelled) return;
      const list = Array.isArray(r?.data?.sessions) ? r.data.sessions : [];
      const seen = readSeen();
      const fresh = list.some(
        (s) =>
          !s.is_current &&
          !s.revoked &&
          new Date(s.created_at).getTime() > seen &&
          Date.now() - new Date(s.created_at).getTime() < NEW_LOGIN_WINDOW_MS
      );
      setUnseenLogin(fresh);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const openSheet = useCallback(() => {
    setOpen(true);
    setFilter("all");
    setDragY(0);
    if (loggedIn) {
      loadData().then((list) => {
        // Membuka sheet = notifikasi keamanan terbaca di
        // perangkat ini; titik penanda padam.
        const newest = (list || []).reduce(
          (max, s) => Math.max(max, new Date(s.created_at).getTime() || 0),
          0
        );
        if (newest) writeSeen(newest);
        setUnseenLogin(false);
      });
    }
  }, [loggedIn, loadData]);

  const closeSheet = useCallback(() => {
    setOpen(false);
    setDragY(0);
    bellRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") closeSheet();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, closeSheet]);

  // Seret pegangan ke bawah untuk menutup (1:1, tanpa karet).
  const onHandlePointerDown = (e) => {
    dragRef.current = { startY: e.clientY, pointerId: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onHandlePointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    setDragY(Math.max(0, e.clientY - drag.startY));
  };
  const onHandlePointerUp = (e) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (e.clientY - drag.startY > 90) closeSheet();
    else setDragY(0);
  };

  const promos = PROMOS.filter((p) => {
    // Voucher pengguna baru hanya untuk yang belum pernah
    // menyelesaikan order — sembunyikan bila terbukti tidak layak.
    if (p.id === "diskon-50-pengguna-baru" && completedTotal !== null && completedTotal > 0) {
      return false;
    }
    return true;
  });

  const now = Date.now();
  const recentSessions = sessions.slice(0, 3);
  const showDot = Boolean(activeOrder) || unseenLogin;

  return (
    <>
      <button
        ref={bellRef}
        type="button"
        className="rb-home-bell"
        aria-label={en ? "Notifications" : "Notifikasi"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openSheet}
      >
        <ServiceIcon name="bell" size={22} />
        {showDot && <span className="rb-home-bell-dot" aria-hidden="true" />}
      </button>

      {open && (
        <div className="rb-notif-backdrop" onClick={closeSheet}>
          <div
            className="rb-notif-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={en ? "Notifications" : "Notifikasi"}
            style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="rb-notif-handle"
              aria-hidden="true"
              onPointerDown={onHandlePointerDown}
              onPointerMove={onHandlePointerMove}
              onPointerUp={onHandlePointerUp}
              onPointerCancel={onHandlePointerUp}
            >
              <span />
            </div>
            <div className="rb-notif-head">
              <h2>{en ? "Notifications" : "Notifikasi"}</h2>
              <button
                ref={closeRef}
                type="button"
                className="rb-notif-close"
                aria-label={en ? "Close notifications" : "Tutup notifikasi"}
                onClick={closeSheet}
              >
                <ServiceIcon name="x" size={20} />
              </button>
            </div>

            <div className="rb-notif-chips" role="tablist" aria-label={en ? "Notification categories" : "Kategori notifikasi"}>
              {[
                ["all", en ? "All" : "Semua"],
                ["promo", en ? "Promos" : "Promo"],
                ["system", en ? "System" : "Sistem"],
                ["security", en ? "Security" : "Keamanan"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={filter === key}
                  className={`rb-notif-chip${filter === key ? " is-active" : ""}`}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="rb-notif-body">
              {/* Promo — voucher asli */}
              {(filter === "all" || filter === "promo") && (<>
              <h3 className="rb-notif-group">{en ? "Promos" : "Promo"}</h3>
              {promos.map((p) => (
                <Link key={p.id} className="rb-notif-card" href="/dashboard/promo" onClick={closeSheet}>
                  <span className="rb-notif-icon" aria-hidden="true">
                    <ServiceIcon name="percent" size={20} />
                  </span>
                  <span className="rb-notif-main">
                    <b>{en ? p.bannerTitle_en || p.bannerTitle : p.bannerTitle}</b>
                    <span>
                      {(en ? p.serviceLabel_en || p.serviceLabel : p.serviceLabel) +
                        " · " +
                        (en
                          ? `Min. fare ${rupiah(p.minOrder)}`
                          : `Min. tarif ${rupiah(p.minOrder)}`) +
                        " · " +
                        (en ? p.validity_en || p.validity : p.validity)}
                    </span>
                  </span>
                  <ServiceIcon name="chevron" size={18} />
                </Link>
              ))}
              </>)}

              {/* Sistem — belum ada sumber pengumuman; jujur + faktual */}
              {(filter === "all" || filter === "system") && (<>
              <h3 className="rb-notif-group">{en ? "System" : "Sistem"}</h3>
              {activeOrder && (
                <Link
                  className="rb-notif-card"
                  href={`/dashboard/aktivitas?order=${encodeURIComponent(activeOrder.id)}`}
                  onClick={closeSheet}
                >
                  <span className="rb-notif-icon" aria-hidden="true">
                    <ServiceIcon name="activity" size={20} />
                  </span>
                  <span className="rb-notif-main">
                    <b>{activeOrder.service || statusLabel(activeOrder.status, lang)}</b>
                    <span>
                      {statusLabel(activeOrder.status, lang)}
                      {activeOrder.dest ? ` · ${activeOrder.dest}` : ""}
                    </span>
                  </span>
                  <ServiceIcon name="chevron" size={18} />
                </Link>
              )}
              {loggedIn && hasSavedPlaces === false && (
                <Link className="rb-notif-card" href="/dashboard/alamat" onClick={closeSheet}>
                  <span className="rb-notif-icon" aria-hidden="true">
                    <ServiceIcon name="pin" size={20} />
                  </span>
                  <span className="rb-notif-main">
                    <b>{en ? "No saved addresses yet" : "Belum ada alamat tersimpan"}</b>
                    <span>
                      {en
                        ? "Save home or work so pickup and destination are one tap away."
                        : "Simpan alamat rumah atau kantor biar jemput dan tujuan tinggal sekali ketuk."}
                    </span>
                  </span>
                  <ServiceIcon name="chevron" size={18} />
                </Link>
              )}
              {!activeOrder && !(loggedIn && hasSavedPlaces === false) && (
                <p className="rb-notif-empty">
                  {en ? "No system notices yet." : "Belum ada pemberitahuan sistem."}
                </p>
              )}
              </>)}

              {/* Keamanan — riwayat masuk asli */}
              {(filter === "all" || filter === "security") && (<>
              <h3 className="rb-notif-group">{en ? "Security" : "Keamanan"}</h3>
              {!authKnown ? (
                <div className="rb-notif-skel" aria-hidden="true">
                  <span />
                  <span />
                </div>
              ) : !loggedIn ? (
                <Link className="rb-notif-card" href="/masuk" onClick={closeSheet}>
                  <span className="rb-notif-icon" aria-hidden="true">
                    <ServiceIcon name="shield" size={20} />
                  </span>
                  <span className="rb-notif-main">
                    <b>{en ? "Sign in for account notifications" : "Masuk untuk notifikasi akun"}</b>
                    <span>
                      {en
                        ? "Login alerts and account notices appear here after you sign in."
                        : "Peringatan login dan pemberitahuan akun tampil di sini sesudah kamu masuk."}
                    </span>
                  </span>
                  <ServiceIcon name="chevron" size={18} />
                </Link>
              ) : dataState === "loading" || dataState === "idle" ? (
                <div className="rb-notif-skel" role="status" aria-label={en ? "Loading notifications" : "Memuat notifikasi"}>
                  <span />
                  <span />
                </div>
              ) : dataState === "error" ? (
                <div className="rb-notif-error">
                  <p>{en ? "Login history could not be loaded." : "Riwayat masuk gagal dimuat."}</p>
                  <button type="button" className="rb-notif-retry" onClick={loadData}>
                    {en ? "Try again" : "Coba lagi"}
                  </button>
                </div>
              ) : recentSessions.length === 0 ? (
                <p className="rb-notif-empty">
                  {en ? "No sign-in history yet." : "Belum ada riwayat masuk."}
                </p>
              ) : (
                recentSessions.map((s) => {
                  const created = new Date(s.created_at).getTime();
                  const isNewLogin =
                    !s.is_current && !s.revoked && now - created < NEW_LOGIN_WINDOW_MS;
                  return (
                    <Link
                      key={s.id}
                      className="rb-notif-card"
                      href="/dashboard/keamanan"
                      onClick={closeSheet}
                    >
                      <span className="rb-notif-icon" aria-hidden="true">
                        <ServiceIcon name="shield" size={20} />
                      </span>
                      <span className="rb-notif-main">
                        <b>
                          {s.is_current
                            ? en
                              ? "Signed in on this device"
                              : "Masuk di perangkat ini"
                            : isNewLogin
                              ? en
                                ? "New sign-in detected"
                                : "Masuk baru terdeteksi"
                              : en
                                ? "Sign-in"
                                : "Masuk"}
                          {s.revoked ? (en ? " · ended" : " · berakhir") : ""}
                        </b>
                        <span>
                          {[s.device, formatWhen(s.created_at, lang)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <ServiceIcon name="chevron" size={18} />
                    </Link>
                  );
                })
              )}
              </>)}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
