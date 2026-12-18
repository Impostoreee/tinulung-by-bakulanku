"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ServiceIcon from "./ServiceIcon";
import { apiFetch, customerHeaders, statusLabel } from "../lib/tinulung-api";
import { getAccount, getSession, syncSessionFromServer } from "../lib/dashboard";
import { rupiah } from "../lib/services-public";

// Lonceng notifikasi Beranda (Andrea 18 Des 2026 18:51 WIB):
// isi lama (voucher statis, sistem, keamanan) DIHAPUS. Klik lonceng
// membuka panel dropdown melayang DARI ikon lonceng di kanan atas
// (bukan bottom sheet), kategori Transaksi / Promo / Info.
//
// Sumber data — semuanya asli, tidak ada notifikasi karangan:
// - Transaksi: gabungan kronologis riwayat order (GET
//   /rides/history), mutasi saldo ledger (GET /wallet/transactions:
//   top up, pembayaran, refund, penarikan terbayar, tukar poin, tip)
//   dan permintaan penarikan yang masih menunggu/ditolak (GET
//   /wallet/payouts; yang PAID sudah terwakili entri ledger).
// - Promo: HANYA pengumuman promo yang dibuat Andrea di Admin
//   (GET /announcements, migrasi 053). Voucher statis tidak tampil.
// - Info: pengumuman info admin (biaya layanan, maintenance,
//   update) + pemberitahuan login baru dari riwayat sesi asli
//   (GET /auth/sessions; sesi perangkat lain <= 7 hari).
// Badge: hanya titik (tanpa angka karangan) bila ada pengumuman
// atau login perangkat lain yang belum dilihat di perangkat ini
// (penanda terbaca lokal per akun). Membuka panel menandai terlihat.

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

function tsOf(value) {
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? 0 : t;
}

// Label mutasi saldo dari ref_type/entry_type ledger.
function ledgerLabel(entry, en) {
  const code = String(entry.ref_type || entry.entry_type || "").toUpperCase();
  const map = {
    TOPUP: en ? "Balance top-up" : "Top up saldo",
    REFUND: en ? "Balance refund" : "Refund saldo",
    PAYMENT: en ? "Order payment" : "Pembayaran order",
    PAYOUT: en ? "Balance withdrawal" : "Penarikan saldo",
    POINTS_REDEEM: en ? "Points exchanged" : "Tukar poin ke saldo",
    TIP: en ? "Driver tip" : "Tip driver",
    PROMO: en ? "Promo balance" : "Saldo bonus promo",
  };
  return map[code] || (en ? "Balance activity" : "Mutasi saldo");
}

function buildTransactions({ orders, ledger, payouts }, lang) {
  const en = lang === "en";
  const items = [];
  for (const o of orders || []) {
    items.push({
      key: `order:${o.id}`,
      ts: tsOf(o.created_at),
      icon: "receipt",
      title: o.service_type || (en ? "Order" : "Order"),
      desc: [statusLabel(o.status, lang), o.destination_address]
        .filter(Boolean)
        .join(" · "),
      amount: o.total_fare != null ? Number(o.total_fare) : null,
      signed: false,
      href: `/dashboard/aktivitas?order=${encodeURIComponent(o.id)}`,
    });
  }
  for (const e of ledger || []) {
    const pendingTopup =
      String(e.ref_type || "").toUpperCase() === "TOPUP" &&
      Number(e.amount) === 0 &&
      /PENDING/i.test(e.description || "");
    items.push({
      key: `ledger:${e.id}`,
      ts: tsOf(e.created_at),
      icon: "wallet",
      title: ledgerLabel(e, en),
      desc: pendingTopup
        ? en
          ? "Waiting for payment"
          : "Menunggu pembayaran"
        : "",
      amount: Number(e.amount) || 0,
      signed: true,
      href: "/dashboard/dompet",
    });
  }
  for (const p of payouts || []) {
    // PAID sudah tampil sebagai entri ledger PAYOUT; di sini hanya
    // permintaan yang belum jadi mutasi: menunggu / ditolak.
    if (p.status === "PAID") continue;
    const rejected = p.status === "REJECTED";
    items.push({
      key: `payout:${p.id}`,
      ts: tsOf(p.processed_at || p.created_at),
      icon: "wallet",
      title: en ? "Balance withdrawal" : "Penarikan saldo",
      desc: rejected
        ? [en ? "Rejected" : "Ditolak", p.admin_note].filter(Boolean).join(" · ")
        : en
          ? "Waiting to be processed"
          : "Menunggu diproses",
      amount: Number(p.amount) || 0,
      signed: false,
      href: "/dashboard/dompet",
    });
  }
  return items.sort((a, b) => b.ts - a.ts).slice(0, 30);
}

export default function NotificationBell({ lang = "id" }) {
  const en = lang === "en";
  const [open, setOpen] = useState(false);
  // Chip kategori sejajar (Andrea 18 Des 2026): Transaksi/Promo/Info.
  const [filter, setFilter] = useState("transaksi");
  const [authKnown, setAuthKnown] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [hasUnseen, setHasUnseen] = useState(false);
  // idle | loading | ok | error (semua kategori dimuat sekali buka)
  const [dataState, setDataState] = useState("idle");
  const [transactions, setTransactions] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [sessions, setSessions] = useState([]);
  const wrapRef = useRef(null);
  const bellRef = useRef(null);
  const closeRef = useRef(null);

  const loadData = useCallback(async () => {
    setDataState("loading");
    const headers = customerHeaders();
    const [ordersRes, ledgerRes, payoutsRes, annRes, sessRes] =
      await Promise.all([
        apiFetch("/rides/history?page=1&limit=15", { headers }).catch(() => null),
        apiFetch("/wallet/transactions?limit=15", { headers }).catch(() => null),
        apiFetch("/wallet/payouts?limit=10", { headers }).catch(() => null),
        apiFetch("/announcements", { headers }).catch(() => null),
        apiFetch("/auth/sessions", { headers }).catch(() => null),
      ]);
    const orders = Array.isArray(ordersRes?.data?.rides) ? ordersRes.data.rides : null;
    const ledger = Array.isArray(ledgerRes?.data?.transactions)
      ? ledgerRes.data.transactions
      : null;
    const payouts = Array.isArray(payoutsRes?.data?.payouts)
      ? payoutsRes.data.payouts
      : null;
    const anns = Array.isArray(annRes?.data?.announcements)
      ? annRes.data.announcements
      : null;
    const sess = Array.isArray(sessRes?.data?.sessions) ? sessRes.data.sessions : null;
    if (orders || ledger || payouts) {
      setTransactions(
        buildTransactions(
          { orders: orders || [], ledger: ledger || [], payouts: payouts || [] },
          lang,
        ),
      );
    }
    if (anns) setAnnouncements(anns);
    if (sess) setSessions(sess);
    const anyOk = Boolean(orders || ledger || payouts || anns || sess);
    setDataState(anyOk ? "ok" : "error");
    return { anns, sess };
  }, [lang]);

  // Titik penanda belum-dilihat: pengumuman admin baru atau login
  // perangkat lain sesudah penanda terbaca lokal (2 panggilan
  // ringan saat Beranda tampil, hanya bila masuk).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!getSession()) await syncSessionFromServer().catch(() => null);
      if (cancelled) return;
      const isIn = Boolean(getSession());
      setLoggedIn(isIn);
      setAuthKnown(true);
      if (!isIn) return;
      const headers = customerHeaders();
      const [annRes, sessRes] = await Promise.all([
        apiFetch("/announcements", { headers }).catch(() => null),
        apiFetch("/auth/sessions", { headers }).catch(() => null),
      ]);
      if (cancelled) return;
      const seen = readSeen();
      const anns = Array.isArray(annRes?.data?.announcements)
        ? annRes.data.announcements
        : [];
      const sess = Array.isArray(sessRes?.data?.sessions)
        ? sessRes.data.sessions
        : [];
      const fresh =
        anns.some((a) => tsOf(a.created_at) > seen) ||
        sess.some(
          (s) =>
            !s.is_current &&
            !s.revoked &&
            tsOf(s.created_at) > seen &&
            Date.now() - tsOf(s.created_at) < NEW_LOGIN_WINDOW_MS,
        );
      setHasUnseen(fresh);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const closePanel = useCallback(() => {
    setOpen(false);
  }, []);

  const togglePanel = useCallback(() => {
    if (open) {
      closePanel();
      return;
    }
    setOpen(true);
    setFilter("transaksi");
    if (loggedIn) {
      loadData().then(({ anns, sess }) => {
        // Membuka panel = terlihat di perangkat ini; titik padam.
        const newest = Math.max(
          0,
          ...(anns || []).map((a) => tsOf(a.created_at)),
          ...(sess || []).map((s) => tsOf(s.created_at)),
        );
        if (newest) writeSeen(newest);
        setHasUnseen(false);
      });
    }
  }, [open, loggedIn, loadData, closePanel]);

  // Tutup klik di luar panel / Escape (dropdown, tanpa backdrop).
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) closePanel();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        closePanel();
        bellRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, closePanel]);

  const promos = announcements.filter((a) => a.category === "PROMO");
  const infos = announcements.filter((a) => a.category === "INFO");
  const now = Date.now();
  const newLogins = sessions.filter(
    (s) => !s.is_current && !s.revoked && now - tsOf(s.created_at) < NEW_LOGIN_WINDOW_MS,
  );

  const amountLabel = (item) => {
    if (item.amount == null) return "";
    if (!item.signed) return rupiah(item.amount);
    if (item.amount > 0) return `+${rupiah(item.amount)}`;
    if (item.amount < 0) return `-${rupiah(Math.abs(item.amount))}`;
    return rupiah(0);
  };

  const skeleton = (
    <div className="rb-notif-skel" role="status" aria-label={en ? "Loading notifications" : "Memuat notifikasi"}>
      <span />
      <span />
      <span />
    </div>
  );
  const errorBox = (
    <div className="rb-notif-error">
      <p>{en ? "Notifications could not be loaded." : "Notifikasi gagal dimuat."}</p>
      <button type="button" className="rb-notif-retry" onClick={loadData}>
        {en ? "Try again" : "Coba lagi"}
      </button>
    </div>
  );
  const empty = (text) => <p className="rb-notif-empty">{text}</p>;

  return (
    <span className="rb-notif-wrap" ref={wrapRef}>
      <button
        ref={bellRef}
        type="button"
        className="rb-home-bell"
        aria-label={en ? "Notifications" : "Notifikasi"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={togglePanel}
      >
        <ServiceIcon name="bell" size={22} />
        {hasUnseen && <span className="rb-home-bell-dot" aria-hidden="true" />}
      </button>

      {open && (
        <div
          className="rb-notif-panel"
          role="dialog"
          aria-label={en ? "Notifications" : "Notifikasi"}
        >
          <span className="rb-notif-tail" aria-hidden="true" />
          <div className="rb-notif-head">
            <h2>{en ? "Notifications" : "Notifikasi"}</h2>
            <button
              ref={closeRef}
              type="button"
              className="rb-notif-close"
              aria-label={en ? "Close notifications" : "Tutup notifikasi"}
              onClick={() => {
                closePanel();
                bellRef.current?.focus();
              }}
            >
              <ServiceIcon name="x" size={20} />
            </button>
          </div>

          <div
            className="rb-notif-chips"
            role="tablist"
            aria-label={en ? "Notification categories" : "Kategori notifikasi"}
          >
            {[
              ["transaksi", en ? "Transactions" : "Transaksi"],
              ["promo", "Promo"],
              ["info", "Info"],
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
            {!authKnown ? (
              skeleton
            ) : !loggedIn ? (
              <Link className="rb-notif-card" href="/masuk" onClick={closePanel}>
                <span className="rb-notif-icon" aria-hidden="true">
                  <ServiceIcon name="bell" size={20} />
                </span>
                <span className="rb-notif-main">
                  <b>{en ? "Sign in for notifications" : "Masuk untuk melihat notifikasi"}</b>
                  <span>
                    {en
                      ? "Transactions, promos and info for your account appear here after you sign in."
                      : "Transaksi, promo, dan info akunmu tampil di sini sesudah kamu masuk."}
                  </span>
                </span>
                <ServiceIcon name="chevron" size={18} />
              </Link>
            ) : dataState === "loading" || dataState === "idle" ? (
              skeleton
            ) : dataState === "error" ? (
              errorBox
            ) : filter === "transaksi" ? (
              transactions.length === 0 ? (
                empty(en ? "No transactions yet." : "Belum ada transaksi.")
              ) : (
                transactions.map((item) => (
                  <Link key={item.key} className="rb-notif-card" href={item.href} onClick={closePanel}>
                    <span className="rb-notif-icon" aria-hidden="true">
                      <ServiceIcon name={item.icon} size={20} />
                    </span>
                    <span className="rb-notif-main">
                      <b>{item.title}</b>
                      <span>
                        {[item.desc, formatWhen(item.ts, lang)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {item.amount != null && (
                      <span className="rb-notif-amount">{amountLabel(item)}</span>
                    )}
                  </Link>
                ))
              )
            ) : filter === "promo" ? (
              promos.length === 0 ? (
                empty(en ? "No promos right now." : "Belum ada promo saat ini.")
              ) : (
                promos.map((a) => (
                  <div key={a.id} className="rb-notif-card">
                    <span className="rb-notif-icon" aria-hidden="true">
                      <ServiceIcon name="percent" size={20} />
                    </span>
                    <span className="rb-notif-main">
                      <b>{a.title}</b>
                      <span>
                        {[a.service_label, a.body].filter(Boolean).join(" · ")}
                      </span>
                      <span className="rb-notif-when">{formatWhen(a.created_at, lang)}</span>
                    </span>
                  </div>
                ))
              )
            ) : infos.length === 0 && newLogins.length === 0 ? (
              empty(en ? "No info yet." : "Belum ada info.")
            ) : (
              <>
                {infos.map((a) => (
                  <div key={a.id} className="rb-notif-card">
                    <span className="rb-notif-icon" aria-hidden="true">
                      <ServiceIcon name="bell" size={20} />
                    </span>
                    <span className="rb-notif-main">
                      <b>{a.title}</b>
                      <span>
                        {[a.service_label, a.body].filter(Boolean).join(" · ")}
                      </span>
                      <span className="rb-notif-when">{formatWhen(a.created_at, lang)}</span>
                    </span>
                  </div>
                ))}
                {newLogins.map((s) => (
                  <Link
                    key={s.id}
                    className="rb-notif-card"
                    href="/dashboard/keamanan"
                    onClick={closePanel}
                  >
                    <span className="rb-notif-icon" aria-hidden="true">
                      <ServiceIcon name="shield" size={20} />
                    </span>
                    <span className="rb-notif-main">
                      <b>{en ? "New sign-in" : "Login baru"}</b>
                      <span>
                        {[
                          s.device,
                          en
                            ? "Your account just signed in on another device."
                            : "Akunmu baru saja masuk di perangkat lain.",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <span className="rb-notif-when">{formatWhen(s.created_at, lang)}</span>
                    </span>
                    <ServiceIcon name="chevron" size={18} />
                  </Link>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
