"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { rupiah, orderNeedsPhotos, orderIsPassenger } from "../../lib/services-public";
import {
  apiFetch, getDriverSession, setDriverSession,
  statusLabel, formatDateTime, driverHeaders, DRIVER_DOC_TYPES,
} from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import dynamic from "next/dynamic";
import { chatDeleteLabel } from "../../lib/tinulung-chat-retention";
import { thumbUrl } from "../../lib/tinulung-thumb-url";
import SosButton from "../../components/SosButton";
import DriverOfferCard, { DriverSheet, WorkDetailBlock, driverShareFor, paymentChipLabel, primeOfferAlert } from "../../components/DriverOfferCard";
import { powerAction, isTripActiveStatus, clampFloatingBottom } from "../../lib/tinulung-driver-trip";
import { FakeOrderWarning, FakeOrderReportButton } from "../../components/FakeOrder";
import DriverGoodsPriceBox from "../../components/DriverGoodsPriceBox";
import DriverOnlineHeartbeat from "../../components/DriverOnlineHeartbeat";
import DriverBottomNav from "../../components/DriverBottomNav";
// Seksi tab selain Beranda + chat dimuat dinamis (performa
// 12 Des 2026): bundle awal dashboard hanya Beranda/peta/tawaran;
// chunk tab lain di-prefetch saat idle (lihat efek di komponen)
// supaya pindah tab tetap seketika tanpa membebani muat pertama.
const LazySkeleton = () => <div className="drv2-lazy-skeleton" aria-hidden="true" />;
const OrderChat = dynamic(() => import("../../components/OrderChat"), { ssr: false, loading: LazySkeleton });
const DriverPushSettings = dynamic(() => import("../../components/DriverPushSettings"), { ssr: false, loading: LazySkeleton });
const PayoutSection = dynamic(() => import("./PayoutSection"), { ssr: false, loading: LazySkeleton });
const WalletSection = dynamic(() => import("./WalletSection"), { ssr: false, loading: LazySkeleton });
const TopUpPanel = dynamic(
  () => import("./WalletSection").then((m) => m.TopUpPanel),
  { ssr: false, loading: LazySkeleton },
);
import TomTomMap from "../../components/TomTomMap";
import { readPosition } from "../../lib/tinulung-geolocation";
import {
  driverStatusLabelKey,
  isDriverAppealStatus,
  buildDriverAppealMailto,
} from "../../lib/tinulung-driver-status";
import {
  mergeHistoryByKey,
  offsetHistoryHasMore,
  pageHistoryHasMore,
  ledgerEntryLabelKey,
} from "../../lib/tinulung-driver-history";
import { resolveDriverSession } from "../../lib/tinulung-driver-session";
import { buildDriverSnapshot, readDriverSnapshot, writeDriverSnapshot } from "../../lib/tinulung-driver-snapshot";
import { prepareUploadFile, postMultipart } from "../../lib/tinulung-upload-client";
import { docRequiresExpiry, docExpiryState } from "../../lib/tinulung-doc-expiry";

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
    if (!file || uploading) return;
    setUploading(type);
    setUploadMsg("");
    // HEIC dikonversi + foto besar dikecilkan; timeout 60 detik.
    const prepared = await prepareUploadFile(file);
    if (!prepared.file) {
      setUploading(null);
      setUploadMsg(td("drv.dash.photoUploadFailGeneric", {
        error: prepared.error === "too_big"
          ? "Foto terlalu besar (maks 5 MB)."
          : "Foto harus JPG, PNG, atau WebP.",
      }));
      return;
    }
    const form = new FormData();
    form.append("photo_type", type);
    form.append("file", prepared.file);
    let res;
    let raw = null;
    try {
      ({ res, raw } = await postMultipart(`/api/tinulung/orders/${order.id}/photos`, form));
    } catch {
      setUploading(null);
      setUploadMsg(td("drv.dash.photoUploadFail"));
      return;
    }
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
            <img src={thumbUrl(photo.url, 240)} alt={td(titleKey)} className="ord-photo-thumb" loading="lazy" decoding="async" />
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

// ===== Tab Pendapatan gaya pratinjau (Paket B, 11 Des 2026) =====
// Hero gradasi biru (periode bulan berjalan WIB + total bulan ini),
// dua kartu statistik tumpang tindih (order selesai + rating —
// pengganti jam online yang tidak punya sumber data jujur), grafik
// batang series day/week/month dari GET /drivers/me/earnings,
// order terakhir berkelompok per tanggal WIB, lalu Tarik saldo
// (PayoutSection) dan riwayat trip lama. Semua angka dari API;
// keadaan kosong/nol ditampilkan apa adanya, tidak dikarang.
const WIB_TZ = "Asia/Jakarta";

function wibDateKey(value) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: WIB_TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(value));
  const get = (t) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function wibTimeLabel(value) {
  if (!value) return "—";
  const t = new Intl.DateTimeFormat("id-ID", {
    timeZone: WIB_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(value));
  return `${t.replace(".", ":")} WIB`;
}

// Label sumbu grafik diturunkan dari period_start (YYYY-MM-DD WIB)
// supaya bahasa mengikuti UI; isinya sama dengan label server untuk
// Bahasa Indonesia (Sen/Sel/…, "8 Des", "Des 26").
function seriesBarLabel(bar, mode, lang) {
  const [y, m, d] = String(bar?.period_start || "").split("-").map(Number);
  if (!y || !m || !d) return bar?.label || "";
  const date = new Date(Date.UTC(y, m - 1, d));
  const locale = lang === "en" ? "en-US" : "id-ID";
  if (mode === "day")
    return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(date);
  const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(date);
  return mode === "week" ? `${d} ${month}` : `${month} ${String(y).slice(2)}`;
}

function ratingText(value, lang) {
  const s = Number(value).toFixed(1);
  return lang === "en" ? s : s.replace(".", ",");
}

// Tombol Muat lagi riwayat (poin 7): hanya dirender pemanggil bila
// meta server bilang masih ada data; gagal muat tampil jujur dan
// tombol tetap ada untuk coba lagi.
function HistoryLoadMore({ busy, error, td, onClick }) {
  return (
    <>
      <button
        type="button"
        className="drv2-btn-ghost drv2-btn-block"
        disabled={busy}
        onClick={onClick}
      >
        {busy ? td("drv.earn.loadingMore") : td("drv.earn.loadMore")}
      </button>
      {error && <p className="drv2-earn-empty" role="alert">{td("drv.earn.loadMoreFailed")}</p>}
    </>
  );
}

function EarningsPanel({ earnings, earningsError, trips, tripsMeta = null, onLoadMoreTrips = null, tripsLoadingMore = false, tripsLoadMoreError = false, td, lang, onBack, onNotify, onRefresh, focusTopUp = 0, driverStatus = null, hidden = false }) {
  const panelStyle = hidden ? { display: "none" } : undefined;
  // Sub-layar Pendapatan pola pratinjau final: "main" | "topup" |
  // "payout" — Top up Saldo dan Tarik saldo panel tersendiri
  // berpana kembali, bukan seksi inline.
  const [subView, setSubView] = useState("main");
  // Dari tombol Top up di kartu tawaran: langsung buka panel Top up.
  useEffect(() => {
    if (focusTopUp) setSubView("topup");
  }, [focusTopUp]);
  const [mode, setMode] = useState("week"); // "day" | "week" | "month"
  // Riwayat Pendapatan tidak mentok 20 (poin 7): daftar + meta
  // offset dari earnings; Muat lagi mengambil jendela berikutnya
  // dari server dan menggabung tanpa duplikat. Earnings baru dari
  // dashboard (muat ulang) mereset ke halaman pertama.
  const [history, setHistory] = useState(null);
  const [loadingMoreKind, setLoadingMoreKind] = useState("");
  const [loadMoreErrorKind, setLoadMoreErrorKind] = useState("");
  useEffect(() => {
    if (!earnings) return;
    setHistory({
      orders: Array.isArray(earnings.recent_orders) ? earnings.recent_orders : [],
      ordersMeta: earnings.recent_orders_pagination || null,
      entries: Array.isArray(earnings.entries) ? earnings.entries : [],
      entriesMeta: earnings.entries_pagination || null,
      bonusEntries: Array.isArray(earnings.bonus_entries) ? earnings.bonus_entries : [],
      bonusMeta: earnings.bonus_entries_pagination || null,
    });
    setLoadMoreErrorKind("");
  }, [earnings]);
  const historyOrders = history?.orders ?? (Array.isArray(earnings?.recent_orders) ? earnings.recent_orders : []);
  const historyEntries = history?.entries ?? (Array.isArray(earnings?.entries) ? earnings.entries : []);
  const historyBonusEntries = history?.bonusEntries ?? (Array.isArray(earnings?.bonus_entries) ? earnings.bonus_entries : []);
  async function loadMoreHistory(kind) {
    const meta =
      kind === "orders" ? history?.ordersMeta
      : kind === "entries" ? history?.entriesMeta
      : history?.bonusMeta;
    if (!offsetHistoryHasMore(meta) || loadingMoreKind) return;
    setLoadingMoreKind(kind);
    setLoadMoreErrorKind("");
    const r = await apiFetch(
      `/drivers/me/earnings?${kind}_offset=${meta.next_offset}&${kind}_limit=${meta.limit || 20}`,
      { headers: driverHeaders() },
    );
    setLoadingMoreKind("");
    if (!r.ok) {
      setLoadMoreErrorKind(kind);
      return;
    }
    setHistory((prev) => {
      if (!prev) return prev;
      if (kind === "orders")
        return { ...prev, orders: mergeHistoryByKey(prev.orders, r.data?.recent_orders, "order_id"), ordersMeta: r.data?.recent_orders_pagination || null };
      if (kind === "entries")
        return { ...prev, entries: mergeHistoryByKey(prev.entries, r.data?.entries, "id"), entriesMeta: r.data?.entries_pagination || null };
      return { ...prev, bonusEntries: mergeHistoryByKey(prev.bonusEntries, r.data?.bonus_entries, "id"), bonusMeta: r.data?.bonus_entries_pagination || null };
    });
  }
  const locale = lang === "en" ? "en-US" : "id-ID";
  const periodLabel = new Intl.DateTimeFormat(locale, {
    timeZone: WIB_TZ, month: "long", year: "numeric",
  }).format(new Date());
  const bars = Array.isArray(earnings?.series?.[mode]) ? earnings.series[mode] : [];
  const barsMax = bars.reduce((mx, b) => Math.max(mx, Number(b.total) || 0), 0);
  const barsTotal = bars.reduce((sum, b) => sum + (Number(b.total) || 0), 0);
  const ratingAvg = earnings?.rating_avg != null ? Number(earnings.rating_avg) : null;

  // Order terakhir berkelompok per tanggal WIB (urutan API: terbaru dulu).
  const todayKey = wibDateKey(new Date());
  const yesterdayKey = wibDateKey(Date.now() - 24 * 60 * 60 * 1000);
  const recentGroups = [];
  for (const o of historyOrders) {
    const key = o.completed_at ? wibDateKey(o.completed_at) : "";
    let group = recentGroups.find((g) => g.key === key);
    if (!group) {
      const dateLabel = o.completed_at
        ? new Intl.DateTimeFormat(locale, {
            timeZone: WIB_TZ, day: "numeric", month: "short", year: "numeric",
          }).format(new Date(o.completed_at))
        : "—";
      group = {
        key,
        head:
          key === todayKey
            ? `${td("drv.dash.today")} · ${dateLabel}`
            : key === yesterdayKey
              ? `${td("drv.earn.yesterday")} · ${dateLabel}`
              : dateLabel,
        orders: [],
      };
      recentGroups.push(group);
    }
    group.orders.push(o);
  }

  // Baris mutasi Saldo/Saldo bonus: label jenis (bukan deskripsi
  // ledger mentah) + tanggal WIB + nominal bertanda.
  const entryRow = (e) => {
    const amount = Number(e.amount) || 0;
    return (
      <div className="drv2-earn-order" key={e.id}>
        <span className="drv2-earn-order-main">
          <span className="drv2-earn-order-title">{td(ledgerEntryLabelKey(e))}</span>
          <span className="drv2-earn-order-sub">
            {e.created_at ? `${new Intl.DateTimeFormat(locale, { timeZone: WIB_TZ, day: "numeric", month: "short", year: "numeric" }).format(new Date(e.created_at))} · ${wibTimeLabel(e.created_at)}` : "—"}
          </span>
        </span>
        <span className={`drv2-earn-order-amount${amount < 0 ? " is-negative" : ""}`}>
          {amount < 0 ? `−${rupiah(-amount)}` : `+${rupiah(amount)}`}
        </span>
      </div>
    );
  };

  const segments = [
    ["day", td("drv.earn.segDay"), td("drv.earn.chartNoteDay")],
    ["week", td("drv.earn.segWeek"), td("drv.earn.chartNoteWeek")],
    ["month", td("drv.earn.segMonth"), td("drv.earn.chartNoteMonth")],
  ];

  if (subView === "topup")
    return (
      <div className="drv-earn drv2-earn-panel" style={panelStyle}>
        <TopUpPanel
          earnings={earnings}
          driverStatus={driverStatus}
          onBack={() => setSubView("main")}
          onNotify={onNotify}
          onChanged={onRefresh}
        />
      </div>
    );
  if (subView === "payout")
    return (
      <div className="drv-earn drv2-earn-panel" style={panelStyle}>
        <PayoutSection
          earnings={earnings}
          onBack={() => setSubView("main")}
          onNotify={onNotify}
        />
      </div>
    );

  return (
    <div className="drv-earn drv2-earn-panel" style={panelStyle}>
      <header className="drv2-earn-hero">
        <div className="drv2-earn-hero-top">
          <button type="button" className="drv2-earn-back" onClick={onBack} aria-label={td("drv.earn.back")}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <h2 className="drv2-earn-hero-title">{td("drv.home.tabEarnings")}</h2>
        </div>
        <span className="drv2-earn-period">{periodLabel}</span>
        <p className="drv2-earn-hero-total">
          {earnings ? rupiah(earnings.earned_this_month ?? 0) : "—"}
        </p>
        <p className="drv2-earn-hero-sub">{td("drv.earn.periodSub")}</p>
      </header>

      <div className="drv2-earn-body">
        {earnings ? (
          <>
            <div className="drv2-earn-stats">
              <div className="drv2-earn-stat">
                <span className="drv2-earn-stat-label">{td("drv.earn.statCompleted")}</span>
                <span className="drv2-earn-stat-value">{earnings.stats?.completed_count ?? 0}</span>
              </div>
              <div className="drv2-earn-stat">
                <span className="drv2-earn-stat-label">{td("drv.earn.statRating")}</span>
                {ratingAvg != null ? (
                  <span className="drv2-earn-stat-value">
                    {ratingText(ratingAvg, lang)}{" "}
                    <span className="drv2-earn-star" aria-hidden="true">★</span>
                  </span>
                ) : (
                  <span className="drv2-earn-stat-value drv2-earn-stat-none">{td("drv.earn.ratingNone")}</span>
                )}
              </div>
            </div>
            {(earnings.refunded ?? 0) > 0 && (
              <p className="drv2-earn-note">{td("drv.dash.refunded", { amount: rupiah(earnings.refunded) })}</p>
            )}

            <section className="drv2-earn-chart-card" aria-label={td("drv.earn.chartTitle")}>
              <h3 className="drv2-earn-h3">{td("drv.earn.chartTitle")}</h3>
              <div className="drv2-earn-seg" role="tablist" aria-label={td("drv.earn.chartTitle")}>
                {segments.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={mode === key}
                    className={"drv2-earn-seg-btn" + (mode === key ? " on" : "")}
                    onClick={() => setMode(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {barsTotal <= 0 && (
                <p className="drv2-earn-chart-empty">{td("drv.earn.chartEmpty")}</p>
              )}
              <div className="drv2-earn-bars">
                {bars.map((b, i) => {
                  const total = Number(b.total) || 0;
                  const pct = barsMax > 0 ? (total / barsMax) * 100 : 0;
                  return (
                    <div className="drv2-earn-bar-col" key={i} title={rupiah(total)}>
                      <div
                        className={"drv2-earn-bar" + (total > 0 && total === barsMax ? " top" : "")}
                        style={{ height: `max(4px, ${pct}%)` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="drv2-earn-axis">
                {bars.map((b, i) => (
                  <span className="drv2-earn-axis-label" key={i}>{seriesBarLabel(b, mode, lang)}</span>
                ))}
              </div>
              <p className="drv2-earn-chart-total">
                <span>{segments.find(([key]) => key === mode)?.[2]}</span>
                <strong>{td("drv.earn.chartTotal", { amount: rupiah(barsTotal) })}</strong>
              </p>
            </section>

            {/* Kartu dua kantong Saldo/Saldo bonus + tombol panel
                Top up/Tarik — urutan pratinjau final: setelah
                grafik, sebelum Order terakhir. */}
            <WalletSection
              earnings={earnings}
              onTopUp={() => setSubView("topup")}
              onPayout={() => setSubView("payout")}
            />

            <h3 className="drv2-earn-h3 drv2-earn-recent-title">{td("drv.earn.recentTitle")}</h3>
            {recentGroups.length === 0 && <p className="drv2-earn-empty">{td("drv.earn.noOrders")}</p>}
            {recentGroups.map((g) => (
              <div key={g.key || g.head}>
                <span className="drv2-earn-day-pill">{g.head}</span>
                {g.orders.map((o) => {
                  const service = [o.service_type, o.variant].filter(Boolean).join(" · ");
                  const route =
                    o.pickup_address && o.destination_address
                      ? `${o.pickup_address} → ${o.destination_address}`
                      : "";
                  return (
                    <div className="drv2-earn-order" key={o.order_id}>
                      <span className="drv2-earn-order-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="6" cy="19" r="2.4" />
                          <circle cx="18" cy="5" r="2.4" />
                          <path d="M6 16.6V9a3 3 0 0 1 3-3h6.6" strokeDasharray="3 3" />
                        </svg>
                      </span>
                      <span className="drv2-earn-order-main">
                        <span className="drv2-earn-order-title" title={route || service}>
                          {route || service || "—"}
                        </span>
                        <span className="drv2-earn-order-sub">
                          {wibTimeLabel(o.completed_at)}
                          {route && service ? ` · ${service}` : ""}
                          {Number(o.tip) > 0
                            ? ` · ${td("drv.earn.tipIncluded", { amount: rupiah(o.tip) })}`
                            : ""}
                        </span>
                      </span>
                      <span className="drv2-earn-order-amount">+{rupiah(o.driver_share ?? 0)}</span>
                    </div>
                  );
                })}
              </div>
            ))}
            {offsetHistoryHasMore(history?.ordersMeta) && (
              <HistoryLoadMore
                busy={loadingMoreKind === "orders"}
                error={loadMoreErrorKind === "orders"}
                td={td}
                onClick={() => loadMoreHistory("orders")}
              />
            )}

            <h3 className="drv2-earn-h3 drv2-earn-recent-title">{td("drv.earn.entriesTitle")}</h3>
            {historyEntries.length === 0 && <p className="drv2-earn-empty">{td("drv.earn.noEntries")}</p>}
            {historyEntries.map(entryRow)}
            {offsetHistoryHasMore(history?.entriesMeta) && (
              <HistoryLoadMore
                busy={loadingMoreKind === "entries"}
                error={loadMoreErrorKind === "entries"}
                td={td}
                onClick={() => loadMoreHistory("entries")}
              />
            )}

            {(historyBonusEntries.length > 0 || (history?.bonusMeta?.total ?? 0) > 0) && (
              <>
                <h3 className="drv2-earn-h3 drv2-earn-recent-title">{td("drv.earn.bonusEntriesTitle")}</h3>
                {historyBonusEntries.length === 0 && <p className="drv2-earn-empty">{td("drv.earn.noEntries")}</p>}
                {historyBonusEntries.map(entryRow)}
                {offsetHistoryHasMore(history?.bonusMeta) && (
                  <HistoryLoadMore
                    busy={loadingMoreKind === "bonus"}
                    error={loadMoreErrorKind === "bonus"}
                    td={td}
                    onClick={() => loadMoreHistory("bonus")}
                  />
                )}
              </>
            )}
          </>
        ) : (
          <>
            <p className="drv2-earn-empty drv2-earn-error">
              {!earningsError
                ? td("drv.earn.loading")
                : earningsError !== "unavailable"
                  ? td("drv.dash.earningsErr", { error: earningsError })
                  : td("drv.dash.earningsDown")}
            </p>
            {/* Kantong + panel Top up/Tarik tetap terjangkau walau
                ringkasan earnings gagal dimuat (angka "—"; panel
                Tarik memuat saldonya sendiri). */}
            <WalletSection
              earnings={earnings}
              onTopUp={() => setSubView("topup")}
              onPayout={() => setSubView("payout")}
            />
          </>
        )}

        <h3 className="drv2-earn-h3 drv2-earn-recent-title">{td("drv.dash.tripsTitle")}</h3>
        {trips.length === 0 && <p className="drv2-earn-empty">{td("drv.dash.noTrips")}</p>}
        {trips.map((t) => {
          const route =
            t.pickup_address && t.destination_address
              ? `${t.pickup_address} → ${t.destination_address}`
              : [t.service_type, t.variant].filter(Boolean).join(" · ");
          return (
            <div className="drv2-earn-order" key={t.id}>
              <span className="drv2-earn-order-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="6" cy="19" r="2.4" />
                  <circle cx="18" cy="5" r="2.4" />
                  <path d="M6 16.6V9a3 3 0 0 1 3-3h6.6" strokeDasharray="3 3" />
                </svg>
              </span>
              <span className="drv2-earn-order-main">
                <span className="drv2-earn-order-title" title={route}>{route || "—"}</span>
                <span className="drv2-earn-order-sub">
                  {formatDateTime(t.updated_at || t.created_at, lang)} · {statusLabel(t.status, lang)}
                </span>
              </span>
              {t.total_fare != null && (
                <span className="drv2-earn-order-amount drv2-earn-order-fare">{rupiah(t.total_fare)}</span>
              )}
            </div>
          );
        })}
        {pageHistoryHasMore(tripsMeta) && onLoadMoreTrips && (
          <HistoryLoadMore
            busy={tripsLoadingMore}
            error={tripsLoadMoreError}
            td={td}
            onClick={onLoadMoreTrips}
          />
        )}
      </div>
    </div>
  );
}

// ===== Tab Akun + Pesan gaya pratinjau (Paket C, 11 Des 2026) =====
// Kepala panel: panah kembali lingkaran 44px + judul 19px/800.
// Akun: hero gradasi + profil + 3 statistik tumpang tindih (rating,
// % selesai, % batal dari GET /drivers/me/earnings) + menu kartu.
// Ulasan terakhir TIDAK ditampilkan: belum ada endpoint/data ulasan
// driver yang bisa diambil (hanya agregat rating_avg/rating_count),
// dan mengarang ulasan dilarang. Pesan: daftar percakapan + pill
// sisa waktu sebelum chat terhapus (chat_delete_at dari server).
function PanelBack({ onClick, label, grad = false }) {
  return (
    <button
      type="button"
      className={`drv2-back${grad ? " drv2-back-grad" : ""}`}
      onClick={onClick}
      aria-label={label}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </button>
  );
}

function AccountMenuItem({ icon, title, sub, onClick, href }) {
  const inner = (
    <>
      <span className="drv2-menu-icon" aria-hidden="true">{icon}</span>
      <span className="drv2-menu-main">
        <span className="drv2-menu-title">{title}</span>
        {sub && <span className="drv2-menu-sub">{sub}</span>}
      </span>
      <span className="drv2-menu-chev" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m9 5 7 7-7 7" />
        </svg>
      </span>
    </>
  );
  return href ? (
    <Link href={href} className="drv2-menu-item">{inner}</Link>
  ) : (
    <button type="button" className="drv2-menu-item" onClick={onClick}>{inner}</button>
  );
}

const menuIconProps = {
  viewBox: "0 0 24 24", width: "22", height: "22", fill: "none",
  stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round",
};

// Pill "Terhapus dalam X jam Y menit" — berkurang mengikuti waktu
// nyata (tick 30 detik) selama kartu percakapan tampil.
function ChatDeletePill({ deleteAt, td }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deleteAt) return;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [deleteAt]);
  const label = chatDeleteLabel(deleteAt, td, now);
  if (!label) return null;
  return <span className="drv2-delete-pill">{label}</span>;
}

// Persentase statistik akun: null (belum ada data) tampil "—" jujur.
function pctText(value, lang) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const n = Number(value);
  const text = Number.isInteger(n) ? String(n) : n.toFixed(1);
  return `${lang === "en" ? text : text.replace(".", ",")}%`;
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
// Tab awal dari URL dibaca useSearchParams (tersedia di SSR):
// sebelumnya window.location hanya di klien, server merender
// Beranda/peta lalu hidrasi melompat ke Pesan — transisi
// Dokumen->Pesan tumpang tindih rusak (Andrea 19:24 WIB).
export default function DriverDashboard() {
  return (
    <Suspense fallback={<div className="drv2-page" aria-busy="true" />}>
      <DriverDashboardInner />
    </Suspense>
  );
}

function DriverDashboardInner() {
  const searchParams = useSearchParams();
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [driver, setDriver] = useState(null);
  const [profile, setProfile] = useState(null); // {name, vehicle_brand, vehicle_plate}
  // Pemulihan sesi (12 Des 2026): "checking" memulihkan dari server
  // (tanpa kedip form), "ready" masuk, "none" tidak ada sesi driver
  // (diarahkan /masuk), "unknown" server tak terjangkau + cache
  // kosong (coba lagi). Form ketik ID manual jalur lama DIHAPUS.
  const [sessionState, setSessionState] = useState("checking");
  const sessionCheckedRef = useRef(false);
  const [online, setOnline] = useState(false);
  // Snapshot Beranda terakhir (bug video 12 Des 2026): kembali dari
  // Dokumen = remount; tanpa ini online/avatar/chip/gps reset ke
  // kosong sampai loadAll selesai. Diisi dari localStorage begitu
  // sesi driver diketahui, ditimpa data server sesudahnya.
  const [lastEarnedToday, setLastEarnedToday] = useState(null);
  const snapshotAppliedRef = useRef(false);
  const [locating, setLocating] = useState(false); // mencari GPS (power/target)
  // Cermin sinkron locating: ketukan kedua sebelum render ulang tetap
  // terbaca, dan tombol power/target TIDAK disabled saat locating —
  // ketukan menampilkan bubble "Masih mencari lokasi…" alih-alih
  // diam (12 Des 2026: power bisa mati diam-diam tanpa bubble).
  const locatingRef = useRef(false);
  const setLocatingBoth = useCallback((value) => {
    locatingRef.current = value;
    setLocating(value);
  }, []);
  const [gps, setGps] = useState(null); // {lat, lng, bearing, updated_at, freshness}
  // Bubble toast driver (pratinjau 11 Des 2026): SATU posisi tetap —
  // kecil, terpusat di antara tombol bulan dan target, sejajar baris
  // tombol itu, mengikuti sheet tawaran/trip, hilang sendiri.
  const [bubble, setBubble] = useState(null); // {text, sticky} — SATU elemen, diganti isinya
  // Peringatan kehadiran GPS (klaster C poin 4): "stale" | "failing" |
  // "auto_offline" | null — dari DriverOnlineHeartbeat. Banner menetap
  // (bukan bubble 3 detik) supaya status online tidak berbohong.
  const [presenceWarning, setPresenceWarning] = useState(null);
  const bubbleTimerRef = useRef(null);
  const bubbleRef = useRef(null);
  // Satu bubble pada satu waktu (bug video 12 Des 2026: "Kamu
  // ONLINE" menimpa "Mencari lokasi…" teks dobel). Elemennya stabil
  // (tanpa key remount) dan isinya DIGANTI, bukan ditumpuk.
  // Putaran 3: bubble "mencari lokasi" TIDAK sticky tanpa batas —
  // jalur target yang sukses dulu tidak pernah menggantinya sehingga
  // menempel selamanya dan ikut tampil di semua tab. Sekarang bubble
  // locating (homeOnly) hanya tampil di Beranda, dibersihkan begitu
  // lokasi didapat/gagal, dan kedaluwarsa sendiri maks 35 detik
  // (di atas timeout GPS terpanjang 10+20 detik) apa pun yang terjadi.
  // Bubble hasil hilang sendiri 3 detik. Heartbeat latar tidak
  // pernah memanggil ini — hanya ketuk power/target + peristiwa.
  const clearBubble = useCallback(() => {
    if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = null;
    bubbleRef.current = null;
    setBubble(null);
  }, []);
  const showBubble = useCallback((text, { sticky = false, homeOnly = false } = {}) => {
    if (!text) return;
    if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
    const next = { text, sticky, homeOnly };
    const apply = () => {
      bubbleRef.current = next;
      setBubble(next);
      bubbleTimerRef.current = setTimeout(() => {
        if (bubbleRef.current === next) clearBubble();
      }, sticky ? 35000 : 3000);
    };
    // Bubble hasil mengganti bubble sticky ("Mencari lokasi..." ->
    // "Kamu ONLINE"): kosongkan dulu satu frame supaya Safari
    // tidak meninggalkan bayangan teks lama saat lebar berubah
    // (teks dobel sesaat, video putaran 4).
    if (!sticky && bubbleRef.current?.sticky) {
      bubbleRef.current = null;
      setBubble(null);
      requestAnimationFrame(apply);
      return;
    }
    apply();
  }, [clearBubble]);
  // Tinggi sheet yang terlihat (px) — TERPISAH per sheet (temuan
  // audit 8): sheet trip dan sheet tawaran bisa tampil bersamaan
  // (ringkasan selesai + tawaran baru); satu state bersama membuat
  // laporan tinggi yang satu menimpa yang lain (termasuk laporan 0
  // saat sheet tawaran lepas) dan tombol melayang mengikuti sheet
  // yang salah. Tombol bulan/target/SOS + bubble mengikuti yang
  // TERTINGGI.
  const [tripSheetVisible, setTripSheetVisible] = useState(0);
  const [offerSheetVisible, setOfferSheetVisible] = useState(0);
  const sheetVisible = Math.max(tripSheetVisible, offerSheetVisible);
  // Tinggi viewport visual (Safari toolbar/keyboard) untuk menjepit
  // tombol melayang supaya tidak keluar layar atas.
  const [visualHeight, setVisualHeight] = useState(0);
  useEffect(() => {
    const apply = () =>
      setVisualHeight(window.visualViewport?.height || window.innerHeight || 0);
    apply();
    window.visualViewport?.addEventListener("resize", apply);
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", apply);
    return () => {
      window.visualViewport?.removeEventListener("resize", apply);
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", apply);
    };
  }, []);
  const [sosOpen, setSosOpen] = useState(false);
  const [sheetFullKey, setSheetFullKey] = useState(0);
  // Ringkasan selesai: snapshot order saat transisi COMPLETED berhasil
  // (order aktif hilang dari daftar setelah selesai).
  const [completedOrder, setCompletedOrder] = useState(null);
  const [activeOrder, setActiveOrder] = useState(null);
  // Batal order oleh driver sebelum jemput (klaster A poin 11-UI):
  // modal alasan wajib, hanya status ASSIGNED/ARRIVED.
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelNote, setCancelNote] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState("");
  // Minta driver menelepon (ITEM 1): info telepon penumpang untuk trip
  // aktif — {customer_name, customer_phone, is_guest, call_requested,
  // call_requested_at} | null. Nomor LENGKAP (bukan masker) karena
  // endpoint /request-call hanya menjawab driver order itu selama trip
  // aktif; respons order biasa tetap termasker.
  const [callInfo, setCallInfo] = useState(null);
  const [trips, setTrips] = useState([]);
  // Meta halaman riwayat trip COMPLETED (GET /rides/history
  // ?status=COMPLETED) — tombol Muat lagi hanya bila page <
  // total_pages (poin 7, tidak mentok 20).
  const [tripsMeta, setTripsMeta] = useState(null);
  const [tripsLoadingMore, setTripsLoadingMore] = useState(false);
  const [tripsLoadMoreError, setTripsLoadMoreError] = useState(false);
  const tripsLoadingMoreRef = useRef(false);
  const [earnings, setEarnings] = useState(null); // dari GET /drivers/me/earnings (ledger)
  const [earningsError, setEarningsError] = useState("");
  const [loading, setLoading] = useState(false);
  const [apiDown, setApiDown] = useState(false);
  const [tab, setTab] = useState(() => {
    const t = searchParams.get("tab");
    return ["pendapatan", "pesan", "akun"].includes(t) ? t : "beranda";
  }); // "beranda" (peta) | "pendapatan" | "pesan" | "akun"
  // Panel tab yang pernah dibuka TETAP terpasang (display toggle),
  // tidak remount tiap pindah tab: remount panel di atas kanvas
  // WebGL peta membuat Safari menampilkan panel tembus di atas
  // peta sesaat + teks dobel saat gulir (video putaran 4).
  const [visitedTabs, setVisitedTabs] = useState(() => new Set([tab, "pendapatan", "akun", "pesan"]));
  useEffect(() => {
    setVisitedTabs((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  }, [tab]);
  const [topUpFocus, setTopUpFocus] = useState(0); // nonce gulir ke top up Pendapatan
  const [mapDark, setMapDark] = useState(false);
  // Tab Pesan: daftar percakapan driver–penumpang (GET /drivers/me/chats)
  // + percakapan yang sedang dibuka (OrderChat untuk order itu).
  const [chats, setChats] = useState([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatsLoaded, setChatsLoaded] = useState(false);
  const chatsLoadedRef = useRef(false);
  const [chatsError, setChatsError] = useState("");
  const [openChatOrderId, setOpenChatOrderId] = useState(null);
  const openChat = chats.find((c) => c.order_id === openChatOrderId) || null;
  const totalUnread = chats.reduce((n, c) => n + (c.unread_count || 0), 0);
  // Halaman Akun (ketuk avatar): "menu" | "edit" | "settings" | "status" | "invite" | "checkapp" | "qr" | "agreement" | "help".
  const [accountView, setAccountView] = useState("menu");
  const accountPanelRef = useRef(null);
  // Subhalaman Akun (Bantuan/Perjanjian/dst.) selalu dibuka dari atas —
  // wadah gulir yang sama dipakai menu, posisinya dulu terbawa.
  useEffect(() => {
    if (accountPanelRef.current) accountPanelRef.current.scrollTop = 0;
  }, [accountView, tab]);
  const [facePhotoUrl, setFacePhotoUrl] = useState(null); // FOTO_WAJAH APPROVED terbaru (download_url)
  const [docsLatest, setDocsLatest] = useState({}); // type -> dokumen terbaru (Status akun)
  const [driverStatus, setDriverStatus] = useState("");
  // Kode QR saya — dibuat dari ID driver saat tampilan "qr" dibuka
  // (isi QR: TINULUNG-DRIVER:<id>). Tidak ada halaman verifikasi publik.
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrError, setQrError] = useState("");
  // ID tampil TL-xxxx (migrasi 049); UUID internal tidak ditampilkan.
  const driverCode = profile?.driver_code || driver?.driver_code || "—";
  const qrValue = driverCode !== "—" ? `TINULUNG-DRIVER:${driverCode}` : "";
  useEffect(() => {
    if (accountView !== "qr") return;
    if (!qrValue) {
      // Kode TL belum terbaca: jangan "memuat" selamanya.
      setQrError(td("drv.account.qrFail"));
      return;
    }
    let cancelled = false;
    setQrDataUrl("");
    setQrError("");
    // qrcode dimuat dinamis hanya saat tampilan QR dibuka —
    // pustakanya tidak ikut bundle awal dashboard.
    import("qrcode")
      .then((m) => m.default.toDataURL(qrValue, { errorCorrectionLevel: "M", margin: 1, width: 240 }))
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
  // Bukti nomor lama (audit 10): kode ke nomor lama ATAU kata sandi akun.
  const [editPhoneOldCode, setEditPhoneOldCode] = useState("");
  const [editPhoneOldSent, setEditPhoneOldSent] = useState(false);
  const [editPhonePassword, setEditPhonePassword] = useState("");
  const [editOldPw, setEditOldPw] = useState("");
  const [editNewPw, setEditNewPw] = useState("");
  const [editNewPwConfirm, setEditNewPwConfirm] = useState("");
  const [editPwCode, setEditPwCode] = useState("");
  const [editPwSent, setEditPwSent] = useState(false);
  const [editPwMsg, setEditPwMsg] = useState("");
  const [editPwBusy, setEditPwBusy] = useState(false);
  const [inviteMsg, setInviteMsg] = useState("");
  // Tombol target: pusatkan peta ke titik lokasi. WAJIB dideklarasikan
  // sebelum useMemo focusPoint di bawah — memakainya sebelum deklarasi
  // (TDZ) membuat seluruh dashboard crash di error boundary (12 Des
  // 18:27 WIB, log Vercel: Cannot access 'cm' before initialization).
  const [focusNonce, setFocusNonce] = useState(0);
  // Posisi driver untuk pin di peta (useMemo supaya objeknya stabil —
  // TomTomMap menggambar ulang marker tiap objek pickup berubah).
  const driverPos = useMemo(
    () => (gps ? { lat: gps.lat, lon: gps.lng, label: td("drv.home.myLocation") } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gps?.lat, gps?.lng],
  );
  const accuracyCircle = useMemo(
    () => (gps && Number.isFinite(gps.accuracy) && gps.accuracy > 0
      ? { lat: gps.lat, lon: gps.lng, radiusM: gps.accuracy }
      : null),
    [gps?.lat, gps?.lng, gps?.accuracy],
  );
  const focusPoint = useMemo(
    () => (focusNonce && gps ? { lat: gps.lat, lon: gps.lng, nonce: focusNonce } : null),
    [focusNonce, gps?.lat, gps?.lng],
  );
  // Avatar = inisial nama driver (foto wajah belum tersedia di data
  // dashboard; huruf awal selalu ada).
  const avatarInitial = ((profile?.name || driver?.name || "D").trim().charAt(0) || "D").toUpperCase();
  const sendingRef = useRef(false);
  // Cermin online untuk loop lokasi trip: loop bergantung trip aktif
  // (temuan audit 4), status online dibaca dari ref supaya loop tidak
  // restart tiap toggle dan tidak mengaku online saat driver offline.
  const onlineRef = useRef(false);
  onlineRef.current = online;
  // Order yang baru diterima dari respons accept (temuan audit 5):
  // {id, at} — loadAll yang balapan/gagal sesaat tidak boleh
  // menghapus sheet trip yang sudah tampil dari respons accept.
  const acceptedRef = useRef(null);
  const prevPosRef = useRef(null); // posisi GPS sebelumnya (untuk bearing)

  // Trip berjalan = order ASSIGNED/ARRIVED/IN_TRIP, TANPA syarat
  // ONLINE (temuan audit 4): driver bisa ter-OFFLINE di tengah trip;
  // trip tetap berjalan, loop lokasi tetap jalan, dan power bisa
  // menyalakan ONLINE lagi — yang dilarang hanya Go Offline.
  const hasTrip = Boolean(activeOrder && isTripActiveStatus(activeOrder.status));

  // Muat halaman riwayat trip berikutnya (poin 7).
  const loadMoreTrips = useCallback(async () => {
    if (tripsLoadingMoreRef.current || !pageHistoryHasMore(tripsMeta)) return;
    tripsLoadingMoreRef.current = true;
    setTripsLoadingMore(true);
    setTripsLoadMoreError(false);
    const nextPage = Number(tripsMeta.page) + 1;
    const r = await apiFetch(
      `/rides/history?status=COMPLETED&page=${nextPage}&limit=${tripsMeta.limit || 20}`,
      { headers: driverHeaders() },
    );
    tripsLoadingMoreRef.current = false;
    setTripsLoadingMore(false);
    if (!r.ok) {
      setTripsLoadMoreError(true);
      return;
    }
    const list = Array.isArray(r.data) ? r.data : r.data?.rides || [];
    setTrips((prev) => mergeHistoryByKey(prev, list, "id"));
    setTripsMeta(r.data?.pagination || null);
  }, [tripsMeta]);

  // Sesi dashboard TIDAK bergantung hanya pada cache localStorage
  // (bug refresh 12 Des 2026: cache kosong -> form ID manual padahal
  // cookie sesi ada). Cache ada -> tampil seketika; lalu sesi server
  // (GET /auth/me) dicocokkan di latar dan cache dipulihkan/diganti.
  // Cache kosong -> tunggu server sebelum memutuskan; benar-benar
  // tidak ada sesi driver -> /masuk, bukan form ID manual.
  useEffect(() => {
    if (sessionCheckedRef.current) return;
    sessionCheckedRef.current = true;
    const cache = getDriverSession();
    if (cache?.id) {
      setDriver(cache);
      setSessionState("ready");
    }
    (async () => {
      const r = await apiFetch("/auth/me").catch(() => null);
      const resolved = resolveDriverSession({
        cache,
        serverUser: r?.ok ? r.data?.user ?? null : null,
        serverStatus: r ? r.status : 0,
      });
      if (resolved.writeCache) setDriverSession(resolved.writeCache);
      if (resolved.clearCache) setDriverSession(null);
      if (resolved.state === "ready") {
        setDriver(resolved.driver);
        setSessionState("ready");
      } else if (resolved.state === "none") {
        setDriver(null);
        setSessionState("none");
        window.location.replace("/masuk");
      } else {
        setSessionState("unknown");
      }
    })();
  }, []);

  const loadAll = useCallback(async (id) => {
    setLoading(true);
    const headers = driverHeaders();
    // Semua endpoint ditembak paralel, tapi status online + lokasi
    // diterapkan begitu responsnya tiba — TIDAK menunggu earnings/
    // dokumen yang lambat (bug video 12 Des 2026: kembali dari
    // Dokumen terlihat OFFLINE + chip "—" sampai semuanya selesai).
    const meP = apiFetch(`/drivers?id=${encodeURIComponent(id)}`, { headers });
    const locP = apiFetch(`/drivers/${id}/location`, { headers });
    const ridesP = apiFetch("/rides/history", { headers });
    const earnP = apiFetch("/drivers/me/earnings", { headers });
    const docsP = apiFetch(`/drivers/${id}/documents`, { headers });
    // Riwayat trip khusus COMPLETED berpaginasi (poin 7): halaman
    // pertama di sini, berikutnya lewat tombol Muat lagi — tidak
    // lagi terpotong campuran status di 20 baris pertama.
    const completedP = apiFetch("/rides/history?status=COMPLETED&page=1&limit=20", { headers });
    const [me, loc] = await Promise.all([meP, locP]);
    setLoading(false);
    if (me.ok) {
      const d = me.data?.driver || me.data || {};
      if (typeof d.is_online === "boolean") setOnline(d.is_online);
      // Profil lengkap dipakai kartu Akun (nama, ID, rating, kendaraan,
      // status) dan sheet Beranda (merk + plat).
      setProfile({
        name: d.name || null,
        driver_code: d.driver_code || null,
        status_reason: d.status_reason || null,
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
    const [rides, earn, docs, completedRides] = await Promise.all([ridesP, earnP, docsP, completedP]);
    if (me.ok || loc.ok || rides.ok || earn.ok) setApiDown(false);
    else setApiDown(true);
    if (rides.ok) {
      const list = Array.isArray(rides.data) ? rides.data : rides.data?.rides || [];
      const active = list.find((o) => ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"].includes((o.status || "").toUpperCase()));
      if (active) {
        setActiveOrder(active);
      } else {
        // Daftar tanpa order aktif TIDAK menghapus order yang baru
        // saja diterima (<2 menit): respons loadAll bisa balapan
        // dengan accept. Polling trip 5 detik yang memutuskan
        // pembatalan/selesai secara jujur.
        setActiveOrder((prev) => {
          const acc = acceptedRef.current;
          if (
            prev && acc && prev.id === acc.id &&
            Date.now() - acc.at < 120000 && isTripActiveStatus(prev.status)
          ) return prev;
          return null;
        });
      }
      if (!completedRides.ok) {
        // Cadangan jujur: yang sudah termuat saja, tanpa tombol
        // Muat lagi (meta tidak diketahui).
        setTrips(list.filter((o) => (o.status || "").toUpperCase() === "COMPLETED"));
        setTripsMeta(null);
      }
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
    if (completedRides.ok) {
      const list = Array.isArray(completedRides.data)
        ? completedRides.data
        : completedRides.data?.rides || [];
      setTrips(list);
      setTripsMeta(completedRides.data?.pagination || null);
      setTripsLoadMoreError(false);
    }
    // Pendapatan dari ledger DRIVER_PAYABLE (bukan kolom saldo).
    if (earn.ok) {
      setEarnings(earn.data || null);
      if (earn.data?.earned_today != null) setLastEarnedToday(Number(earn.data.earned_today));
      setEarningsError("");
    } else {
      // Pertahankan angka lama saat muat ulang gagal — chip
      // "Hari ini" tidak berkedip jadi "—".
      setEarnings((prev) => prev);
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
      // Tulis snapshot Dokumen yang sama dengan halaman /dokumen:
      // kunjungan pertama ke Dokumen sesudah dashboard tampil
      // seketika dari data ini, bukan skeleton ±3 detik menunggu
      // endpoint yang sama dimuat ulang.
      try {
        window.localStorage.setItem("tinulung-driver-docs-v1", JSON.stringify({
          driver_id: String(id), latest,
          driver_status: docs.data?.driver_status || "",
          driver_code: docs.data?.driver_code || "",
          driver_name: docs.data?.driver_name || "", saved_at: Date.now(),
        }));
      } catch {}
      setDocsLatest(latest);
      setDriverStatus(docs.data?.driver_status || "");
      // Alasan admin REJECTED/SUSPENDED juga dari respons dokumen
      // (cadangan bila profil gagal termuat).
      if (docs.data?.driver_status_reason) {
        setProfile((prev) => (prev ? { ...prev, status_reason: docs.data.driver_status_reason } : prev));
      }
      // Hangatkan cache thumbnail Dokumen selagi di dashboard
      // (versi kecil ?thumb=144, bukan foto penuh — performa
      // 12 Des 2026): kunjungan Dokumen berikutnya seketika.
      Object.values(latest).forEach((d) => {
        if (d?.download_url && String(d.mime_type || "").startsWith("image/")) {
          const im = new Image(); im.src = thumbUrl(d.download_url, 144);
        }
      });
      const face = latest.FOTO_WAJAH;
      const nextFace =
        face?.status === "APPROVED" ? face.download_url : null;
      // Avatar stabil: pramuat gambar baru dulu, ganti hanya bila
      // URL berubah — tidak berkedip inisial/kosong antar muat ulang.
      setFacePhotoUrl((prev) => {
        if (prev === nextFace) return prev;
        if (!nextFace) return null;
        const img = new Image();
        img.onload = () => setFacePhotoUrl(nextFace);
        img.onerror = () => {};
        img.src = thumbUrl(nextFace, 160);
        return prev;
      });
    }
    // Pemanggil accept memakai ini untuk polling pemulihan bila
    // daftar trip gagal dimuat sesaat sesudah accept.
    return rides.ok;
  }, []);

  useEffect(() => {
    if (!driver?.id) return;
    if (!snapshotAppliedRef.current) {
      snapshotAppliedRef.current = true;
      const snap = readDriverSnapshot(driver.id);
      if (snap) {
        if (snap.online) setOnline(true);
        if (snap.gps) {
          setGps(snap.gps);
          prevPosRef.current = { lat: snap.gps.lat, lng: snap.gps.lng };
          noGpsBubbleRef.current = true; // gps ada: jangan bubble "lokasi belum tersedia"
        }
        if (snap.earned_today != null) setLastEarnedToday(snap.earned_today);
        if (snap.face_photo_url) setFacePhotoUrl(snap.face_photo_url);
        if (snap.name) setProfile((prev) => prev || { name: snap.name });
        if (snap.earnings) setEarnings(snap.earnings);
        if (snap.trips?.length) setTrips(snap.trips);
        if (snap.chats) { setChats(snap.chats); chatsLoadedRef.current = true; setChatsLoaded(true); }
      }
    }
    loadAll(driver.id);
  }, [driver, loadAll]);

  // Simpan snapshot tiap keadaan Beranda berubah (online/gps/chip/
  // avatar/nama) supaya kunjungan berikutnya terhidrasi seketika.
  useEffect(() => {
    if (!driver?.id || !snapshotAppliedRef.current) return;
    writeDriverSnapshot(buildDriverSnapshot({
      driverId: driver.id,
      online,
      gps,
      earnedToday: earnings?.earned_today ?? lastEarnedToday,
      facePhotoUrl,
      name: profile?.name || driver?.name || null,
      earnings,
      trips,
      chats,
    }));
  }, [driver?.id, online, gps, earnings, trips, chats, lastEarnedToday, facePhotoUrl, profile?.name, driver?.name]);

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
    if (!chatsLoadedRef.current) setChatsLoading(true);
    setChatsError("");
    const r = await apiFetch("/drivers/me/chats", { headers: driverHeaders() });
    setChatsLoading(false);
    chatsLoadedRef.current = true;
    setChatsLoaded(true);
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
  // Bubble untuk keadaan yang dulu tampil di sheet bawah: layanan
  // tidak terjangkau + GPS belum tersedia (sekali per sesi halaman).
  const noGpsBubbleRef = useRef(false);
  useEffect(() => {
    if (apiDown) showBubble(td("drv.dash.apiDown"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiDown]);
  useEffect(() => {
    if (driver?.id && !loading && !gps && !noGpsBubbleRef.current) {
      noGpsBubbleRef.current = true;
      showBubble(td("drv.home.noGpsMap"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driver?.id, loading, gps]);

  useEffect(() => { if (driver?.id) loadChats(); }, [driver?.id, loadChats]);
  useEffect(() => { if (tab === "pesan" && driver?.id) loadChats(); }, [tab, driver?.id, loadChats]);
  // Saldo tidak basi (audit 12 Des 2026): membuka Pendapatan dan
  // kembali ke tab yang terlihat memuat ulang data server — angka
  // snapshot/muat awal tidak ditampilkan berjam-jam seolah terkini.
  const lastLoadAllRef = useRef(0);
  useEffect(() => {
    if (tab !== "pendapatan" || !driver?.id) return;
    if (Date.now() - lastLoadAllRef.current < 15000) return;
    lastLoadAllRef.current = Date.now();
    loadAll(driver.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, driver?.id]);
  useEffect(() => {
    if (!driver?.id) return undefined;
    const onVisible = () => {
      if (document.hidden) return;
      if (Date.now() - lastLoadAllRef.current < 30000) return;
      lastLoadAllRef.current = Date.now();
      loadAll(driver.id);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driver?.id]);

  // Bunyi tawaran (klaster A poin 5): AudioContext hanya boleh jalan
  // setelah interaksi pertama driver — siapkan pada ketukan pertama
  // di dashboard (toggle ONLINE juga memanggil primeOfferAlert).
  useEffect(() => {
    const prime = () => primeOfferAlert();
    window.addEventListener("pointerdown", prime, { once: true });
    return () => window.removeEventListener("pointerdown", prime);
  }, []);

  // Prefetch chunk tab lain saat browser idle (performa 12 Des
  // 2026): muat pertama fokus Beranda/peta/tawaran, pindah tab
  // sesudahnya seketika. Dilewati bila hemat data aktif.
  useEffect(() => {
    if (navigator.connection?.saveData) return undefined;
    const load = () => {
      import("./WalletSection").catch(() => {});
      import("./PayoutSection").catch(() => {});
      import("../../components/OrderChat").catch(() => {});
      import("../../components/DriverPushSettings").catch(() => {});
    };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(load, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(load, 2500);
    return () => window.clearTimeout(id);
  }, []);

  // Polling status trip aktif di SEMUA tab (klaster A poin 6): tiap
  // 5 detik GET /orders/[id] (endpoint existing yang sama dengan
  // loadAll) selama order SEARCHING/ASSIGNED/ARRIVED/IN_TRIP, jeda
  // saat tab tersembunyi dan langsung lanjut saat kembali terlihat.
  // Pembatalan penumpang langsung tercermin: sheet hilang + bubble
  // jujur, tanpa menunggu driver kembali ke Beranda/muat ulang.
  const activeOrderId = activeOrder?.id || null;
  const activeOrderStatus = String(activeOrder?.status || "").toUpperCase();
  useEffect(() => {
    if (!driver?.id || !activeOrderId) return;
    if (!["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"].includes(activeOrderStatus)) return;
    let cancelled = false;
    let inFlight = false;
    async function pollTrip() {
      if (cancelled || inFlight) return;
      if (typeof document !== "undefined" && document.hidden) return;
      inFlight = true;
      const r = await apiFetch(`/orders/${activeOrderId}`, { headers: driverHeaders() });
      inFlight = false;
      if (cancelled || !r.ok) return;
      const full = r.data?.order || r.data || {};
      const nextStatus = String(full.status || "").toUpperCase();
      if (!nextStatus) return;
      if (nextStatus === "CANCELLED") {
        setActiveOrder(null);
        setCallInfo(null);
        setCancelOpen(false);
        showBubble(td("drv.trip.passengerCancelled"));
        loadAll(driver.id);
        return;
      }
      if (nextStatus === "COMPLETED") {
        setActiveOrder(null);
        setCallInfo(null);
        showBubble(td("drv.trip.completedTitle"));
        loadAll(driver.id);
        return;
      }
      // Respons identik (selain updated_at) tidak me-render ulang
      // seluruh dashboard tiap 5 detik selama trip.
      setActiveOrder((prev) => {
        if (!prev || prev.id !== activeOrderId) return prev;
        const merged = { ...prev, ...full };
        const strip = (o) => { const { updated_at, ...rest } = o; return JSON.stringify(rest); };
        return strip(merged) === strip(prev) ? prev : merged;
      });
      if (nextStatus !== activeOrderStatus) {
        showBubble(td("drv.dash.statusChanged", { status: statusLabel(nextStatus, lang) }));
      }
    }
    const timer = setInterval(pollTrip, 5000);
    const onVisible = () => { if (!document.hidden) pollTrip(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driver?.id, activeOrderId, activeOrderStatus]);

  // Kirim lokasi otomatis tiap 10 detik selama trip aktif — ini yang
  // menggerakkan pin live di halaman pelanggan: server meneruskan tiap
  // update sebagai event realtime `location:update` (WebSocket bila ada,
  // polling bila tidak). Tanpa ini, posisi driver hanya terkirim saat
  // tombol ONLINE / "Perbarui lokasi saya" ditekan manual. Butuh izin
  // lokasi browser + dashboard tetap terbuka. Satu pengiriman dalam satu
  // waktu (guard sendingRef) supaya tidak menumpuk.
  useEffect(() => {
    // Bergantung trip aktif, bukan ONLINE (temuan audit 4): driver
    // yang ter-OFFLINE di tengah trip tetap mengirim lokasi ke
    // pelanggan; is_online mengikuti status sebenarnya (ref) —
    // loop tidak menyalakan ONLINE diam-diam, itu tugas tombol power.
    if (!hasTrip || !driver?.id) return;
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
          onlineRef.current,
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
  }, [hasTrip, driver?.id]);

  // Posisi saja (interval trip): null bila gagal.
  async function readGeolocation() {
    const { pos } = await readPosition();
    return pos || null;
  }

  // Pesan jujur per sebab gagal GPS (12 Des 2026): izin ditolak
  // per-situs tidak memunculkan prompt lagi, jadi petunjuknya harus
  // membuka pengaturan situs; timeout/unavailable biasanya GPS
  // dingin (mode pesawat/dalam ruangan).
  function geoErrorBubble(error) {
    if (error === "denied") return td("drv.dash.gpsDenied");
    if (error === "timeout") return td("drv.dash.gpsTimeout");
    if (error === "unsupported") return td("drv.dash.gpsUnsupported");
    return td("drv.dash.gpsUnavailable");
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

  async function postLocation(lat, lng, isOnline, bearing = null, accuracy = null) {
    // Timeout khusus POST lokasi: fetch menggantung (jaringan/mode
    // pesawat) tidak boleh mengunci tombol power — abort 15 detik,
    // error "timeout" dilaporkan jujur ke pemanggil.
    const r = await apiFetch(`/drivers/${driver.id}/location`, {
      method: "POST",
      headers: driverHeaders(),
      body: { lat, lng, bearing, is_online: isOnline },
      timeoutMs: 15000,
    });
    if (r.ok) {
      const d = r.data || {};
      if (lat != null && lng != null) setGps({
        lat,
        lng,
        bearing: d.last_bearing != null ? Number(d.last_bearing) : bearing,
        updated_at: d.last_location_at || new Date().toISOString(),
        freshness: d.freshness || null,
        accuracy: Number.isFinite(accuracy) ? accuracy : null,
      });
      else if (d.last_lat != null) setGps((prev) => prev || { lat: Number(d.last_lat), lng: Number(d.last_lng), updated_at: d.last_location_at });
      // Server sumber kebenaran: ONLINE ditahan untuk akun belum
      // APPROVED (online_blocked) — UI tidak mengaku ONLINE.
      setOnline(d.is_online === true);
      if (d.driver_status) setDriverStatus(d.driver_status);
    }
    return r;
  }

  async function refreshGps() {
    if (locatingRef.current) {
      showBubble(td("drv.dash.gpsStillLocating"), { sticky: true, homeOnly: true });
      return;
    }
    // Posisi sudah diketahui (putaran 6, video Andrea 18:44 WIB):
    // tombol target memusatkan peta SEKETIKA dan GPS segar dibaca
    // SENYAP di latar — bubble "Mencari lokasi..." tidak muncul
    // lagi sesudah ONLINE berhasil/berulang tiap pembaruan lokasi.
    // Bubble mencari hanya bila belum ada posisi sama sekali.
    const known = Boolean(gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lng));
    if (known) setFocusNonce(Date.now()); // pusatkan ke titik yang sudah diketahui
    setLocatingBoth(true);
    if (!known) showBubble(td("drv.dash.gpsLocating"), { sticky: true, homeOnly: true });
    try {
      const { pos, error } = await readPosition();
      if (!pos) { if (!known) showBubble(geoErrorBubble(error)); return; }
      const r = await postLocation(pos.coords.latitude, pos.coords.longitude, online, bearingFromFix(pos), pos.coords.accuracy);
      if (!r.ok) { if (!known) showBubble(td("drv.dash.gpsNotSent")); }
      else { clearBubble(); setFocusNonce(Date.now()); } // lokasi didapat: pusatkan ke titik biru
    } catch {
      if (!known) showBubble(td("drv.dash.gpsNotSent"));
    } finally {
      const b = bubbleRef.current;
      if (b?.sticky && (b.text === td("drv.dash.gpsLocating") || b.text === td("drv.dash.gpsStillLocating"))) clearBubble();
      setLocatingBoth(false);
    }
  }

  async function toggleOnline() {
    primeOfferAlert();
    if (!driver?.id) return;
    // Selama trip hanya OFFLINE dilarang (temuan audit 4): online +
    // trip -> bubble jujur; OFFLINE + trip -> ketukan ini menyalakan
    // ONLINE lagi (jalur go-online biasa di bawah).
    if (powerAction({ online, hasTrip }) === "blocked-offline") {
      showBubble(td("drv.home.finishTripFirst"));
      return;
    }
    if (locatingRef.current) {
      showBubble(td("drv.dash.gpsStillLocating"), { sticky: true, homeOnly: true });
      return;
    }
    const next = !online;
    // Banner auto-offline tidak menempel: begitu driver menekan
    // power untuk ONLINE lagi banner hilang (video putaran 5);
    // kegagalan percobaan dijelaskan bubble sebab, bukan banner lama.
    if (next) setPresenceWarning((prev) => (prev === "auto_offline" ? null : prev));
    // Akun belum disetujui tidak bisa ONLINE (server menegakkan
    // juga): jelaskan sebabnya + arahkan, bukan bubble ONLINE palsu.
    const knownStatus = driverStatus || profile?.status || "";
    if (next && knownStatus && knownStatus !== "APPROVED") {
      showBubble(td(
        knownStatus === "REJECTED"
          ? "drv.dash.onlineBlockedRejected"
          : knownStatus === "SUSPENDED"
            ? "drv.dash.onlineBlockedSuspended"
            : "drv.dash.onlineBlocked",
      ), { sticky: true, homeOnly: true });
      return;
    }
    // getCurrentPosition dipanggil langsung dalam gestur ketuk ini
    // (syarat Safari iOS memunculkan prompt izin lokasi).
    setLocatingBoth(true);
    // Posisi cache terakhir <=5 menit cukup untuk ONLINE seketika
    // (video putaran 4: "Mencari lokasi..." ±12 detik di mode
    // pesawat); GPS segar menyusul di latar lewat heartbeat.
    // Tanpa cache wajar tetap baca GPS dan jujur bila gagal.
    const cachedAge = gps?.updated_at ? Date.now() - new Date(gps.updated_at).getTime() : Infinity;
    // OFFLINE tidak butuh GPS segar: pakai posisi terakhir apa pun
    // umurnya, atau tanpa koordinat sama sekali (server menerima).
    const useCached = gps && Number.isFinite(gps.lat) && (!next || (cachedAge >= 0 && cachedAge <= 5 * 60 * 1000));
    if (!useCached) showBubble(td("drv.dash.gpsLocating"), { sticky: true, homeOnly: true });
    try {
      let lat = null, lng = null, bearing = null, accuracy = gps?.accuracy ?? null;
      if (!next && !useCached) {
        // Tanpa posisi diketahui pun OFFLINE jalan (koordinat kosong).
      } else if (useCached) {
        lat = gps.lat; lng = gps.lng; bearing = gps.bearing ?? null;
      } else {
        const { pos, error } = await readPosition();
        if (!pos) {
          showBubble(geoErrorBubble(error));
          return;
        }
        lat = pos.coords.latitude; lng = pos.coords.longitude; bearing = bearingFromFix(pos); accuracy = pos.coords.accuracy;
      }
      let r = await postLocation(lat, lng, next, bearing, accuracy);
      // Server sibuk sesaat (503 DB penuh/500): coba sekali lagi
      // otomatis sesudah jeda pendek — sekali tekan tetap berhasil.
      if (!r.ok && (r.status === 503 || r.status >= 500)) {
        await new Promise((res) => setTimeout(res, 1500));
        r = await postLocation(lat, lng, next, bearing, accuracy);
      }
      if (!r.ok) {
        showBubble(r.error === "timeout" || r.error === "unavailable"
          ? td("drv.dash.onlineNetFail")
          : td("drv.dash.onlineFailGeneric"));
        return;
      }
      if (next && r.data?.online_blocked) {
        setOnline(false);
        showBubble(td("drv.dash.onlineBlocked"), { sticky: true, homeOnly: true });
        return;
      }
      setOnline(next);
      setPresenceWarning(null);
      showBubble(next ? td("drv.dash.onlineOn") : td("drv.dash.onlineOff"));
      // Kamera memusat ke titik biru dengan zoom jalanan begitu
      // ONLINE: titik tidak tertinggal di pojok/terpotong tepi
      // (video putaran 5).
      if (next) setFocusNonce(Date.now());
    } catch {
      // Tidak ada percobaan diam gagal: pengecualian tak terduga
      // tetap dijelaskan bubble jujur.
      showBubble(td("drv.dash.onlineNetFail"));
    } finally {
      const b = bubbleRef.current;
      if (b?.sticky && (b.text === td("drv.dash.gpsLocating") || b.text === td("drv.dash.gpsStillLocating"))) clearBubble();
      setLocatingBoth(false);
    }
  }

  // Jawaban tawaran (temuan audit 5): ACCEPT memakai order dari
  // respons accept sebagai keadaan awal dashboard — sheet trip
  // tampil SEKETIKA dan tetap tampil walau loadAll gagal sesaat
  // (dulu onRespond hanya loadAll; gagal = tidak ada sheet padahal
  // order sudah ASSIGNED ke driver ini). Sesudah itu loadAll +
  // polling pemulihan terbatas (tiap 5 detik, maks 6x) sampai daftar
  // trip server terbaca; polling trip 5 detik yang sudah ada
  // menyegarkan detail order aktifnya.
  const recoverTimerRef = useRef(null);
  function handleOfferRespond(data) {
    const result = String(data?.result || "").toUpperCase();
    const order = data?.order || null;
    if (!driver?.id) return;
    if (result === "ACCEPTED" && order?.id) {
      acceptedRef.current = { id: order.id, at: Date.now() };
      setCompletedOrder(null);
      setActiveOrder({ ...order, status: order.status || "ASSIGNED" });
      setOnline(true); // accept hanya lolos saat ONLINE di server
      setPresenceWarning(null);
      setTab("beranda");
      let tries = 0;
      const recover = async () => {
        const okRides = await loadAll(driver.id);
        tries += 1;
        if (!okRides && tries < 6) {
          recoverTimerRef.current = setTimeout(recover, 5000);
        }
      };
      recover();
      return;
    }
    loadAll(driver.id);
  }
  useEffect(() => () => {
    if (recoverTimerRef.current) clearTimeout(recoverTimerRef.current);
  }, []);

  const stageBusyRef = useRef(false);
  const [stageBusy, setStageBusy] = useState(false);
  async function updateOrderStatus(nextStatus) {
    // Kunci klik-ganda tahap trip (audit 12 Des 2026): ketuk dua
    // kali dulu mengirim dua PATCH — yang kedua error membingungkan
    // atau, sesudah status berubah, melompat tahap berikutnya.
    if (!activeOrder?.id || stageBusyRef.current) return;
    stageBusyRef.current = true;
    setStageBusy(true);
    const r = await apiFetch(`/orders/${activeOrder.id}`, {
      method: "PATCH",
      headers: driverHeaders(),
      body: { to_status: nextStatus, version: activeOrder.version },
    });
    stageBusyRef.current = false;
    setStageBusy(false);
    if (r.ok) {
      if (nextStatus === "ARRIVED") {
        // Bubble saja di sisi driver; chat otomatis ke penumpang
        // dikerjakan paket server.
        showBubble(td("drv.trip.arrivedBubble"));
      } else if (nextStatus === "COMPLETED") {
        // Respons complete mungkin membawa cash_commission (potongan
        // Tunai dari Saldo bonus/Saldo) — simpan untuk ringkasan.
        const cashCommission =
          r.data?.cash_commission || r.data?.order?.cash_commission || null;
        setCompletedOrder({
          ...activeOrder,
          status: "COMPLETED",
          cash_commission: cashCommission,
        });
      } else {
        showBubble(td("drv.dash.statusChanged", { status: statusLabel(nextStatus, lang) }));
      }
      loadAll(driver.id);
    } else {
      showBubble(r.error === "unavailable" ? td("drv.dash.statusFail") : td("drv.dash.statusFailGeneric", { error: r.error }));
    }
  }

  // Batal order oleh driver sebelum jemput (ASSIGNED/ARRIVED, bukan
  // IN_TRIP) — kontrak klaster server: POST /orders/[id]/driver-cancel
  // body { reason } -> sukses { ok:true, ... }, error { error, message }.
  // Alasan wajib: pilihan alasan (+ catatan; wajib bila Lainnya)
  // dikirim sebagai satu teks reason yang terbaca.
  async function driverCancelOrder() {
    if (!activeOrder?.id || cancelBusy || !cancelReason) return;
    const note = cancelNote.trim();
    if (cancelReason === "OTHER" && !note) return;
    const reasonLabel = td(`drv.trip.cancelReason.${cancelReason}`);
    const reason = note ? `${reasonLabel} — ${note}` : reasonLabel;
    setCancelBusy(true);
    setCancelError("");
    const r = await apiFetch(`/orders/${activeOrder.id}/driver-cancel`, {
      method: "POST",
      headers: driverHeaders(),
      body: { reason },
    });
    setCancelBusy(false);
    if (r.ok) {
      setCancelOpen(false);
      setCancelReason("");
      setCancelNote("");
      setActiveOrder(null);
      setCallInfo(null);
      showBubble(td("drv.trip.cancelDone"));
      loadAll(driver.id);
    } else if (r.error === "unavailable" || r.status === 404) {
      setCancelError(td("drv.trip.cancelUnavailable"));
    } else {
      setCancelError(
        td("drv.trip.cancelFailed", { error: r.data?.message || r.error }),
      );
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
    setEditPhoneOldCode("");
    setEditPhoneOldSent(false);
    setEditPhonePassword("");
    setEditOldPw("");
    setEditNewPw("");
    setEditNewPwConfirm("");
    setEditPwCode("");
    setEditPwSent(false);
    setEditPwMsg("");
    setAccountView("edit");
  }
  // Pesan jujur sesudah ganti nomor/email/kata sandi (audit 10):
  // sesi lain dicabut server; notifikasi kontak lama bisa gagal.
  function oldContactNote(data) {
    return data?.old_contact_notified
      ? ` ${td("drv.account.oldContactNotified")}`
      : ` ${td("drv.account.oldContactNotifyFailed")}`;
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
      setEditEmailMsg(td("drv.account.emailSaved") + oldContactNote(r.data));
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
  async function requestEditPhoneOldCode() {
    if (!driver?.id || editPhoneBusy) return;
    setEditPhoneBusy(true);
    setEditPhoneMsg("");
    const r = await apiFetch("/drivers/me/phone-otp", {
      method: "POST",
      headers: driverHeaders(),
      body: { target: "old" },
    });
    setEditPhoneBusy(false);
    if (r.ok) {
      setEditPhoneOldSent(true);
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
        phone_old_otp_code: editPhoneOldCode.replace(/\D/g, "") || undefined,
        current_password: editPhonePassword || undefined,
      },
    });
    setEditPhoneBusy(false);
    if (r.ok) {
      const d = r.data?.driver || {};
      const newPhone = d.phone ?? editPhone.trim();
      setProfile((p) => ({ ...(p || {}), phone: newPhone }));
      const s = getDriverSession();
      if (s) setDriverSession({ ...s, phone: newPhone });
      setEditPhoneMsg(td("drv.account.phoneSaved") + oldContactNote(r.data));
      setEditPhoneSent(false);
      setEditPhoneCode("");
      setEditPhoneOldCode("");
      setEditPhoneOldSent(false);
      setEditPhonePassword("");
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
      setEditPwMsg(td("drv.account.passwordSaved") + oldContactNote(r.data));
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
      id: driverCode !== "—" ? driverCode : "—",
      name: profile?.name || driver?.name || "—",
    });
    return `mailto:cs@tinulung.web.id?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  async function logoutDriver() {
    if (typeof window !== "undefined" && !window.confirm(td("drv.account.logoutConfirm"))) return;
    // Jujur bila logout gagal (audit 12 Des 2026): dulu cache lokal
    // dibersihkan apa pun hasilnya — sesi cookie masih hidup dan
    // driver "masuk sendiri" lagi tanpa penjelasan.
    let okLogout = false;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const res = await fetch("/api/tinulung/auth/logout", {
          method: "POST", credentials: "include", signal: ctrl.signal,
        });
        okLogout = res.ok;
      } finally { clearTimeout(timer); }
    } catch { okLogout = false; }
    if (!okLogout) {
      showBubble(td("drv.account.logoutFail"));
      return;
    }
    setDriverSession(null);
    try { window.localStorage.removeItem("tinulung-driver-home-v1"); } catch {}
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

  if (!driver?.id) {
    return (
      <div className="drv2-page" style={{ padding: "1.5rem 1.25rem", maxWidth: 560, margin: "0 auto" }}>
        <h1>{td("drv.dash.title")}</h1>
        {sessionState === "unknown" ? (
          <>
            <p className="lead" role="alert">{td("drv.dash.sessionUnknown")}</p>
            <p>
              <button type="button" className="btn" onClick={() => window.location.reload()}>
                {td("drv.dash.sessionRetry")}
              </button>
            </p>
            <p><Link href="/masuk">{td("drv.docs.signIn")}</Link></p>
          </>
        ) : (
          <p className="lead" role="status">
            {sessionState === "none" ? td("drv.dash.sessionNone") : td("drv.docs.sessionLoading")}
          </p>
        )}
        <p>{td("drv.dash.notRegistered")} <Link href="/daftar">{td("drv.dash.registerHere")}</Link></p>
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

  // Sheet trip: order aktif, atau ringkasan order yang baru selesai.
  const sheetOrder = completedOrder || activeOrder;
  const sheetStatus = String(sheetOrder?.status || "").toUpperCase();
  const sheetShare = sheetOrder ? driverShareFor(sheetOrder) : null;
  const sheetPayLabel = sheetOrder ? paymentChipLabel(sheetOrder.payment_method, td) : null;
  const sheetMinutesRaw = sheetOrder?.duration_min ?? sheetOrder?.eta_minutes;
  const sheetMinutes =
    sheetMinutesRaw != null && Number(sheetMinutesRaw) > 0 ? Math.round(Number(sheetMinutesRaw)) : null;
  const stageTitle =
    sheetStatus === "ASSIGNED" ? td("drv.trip.toPickup")
    : sheetStatus === "ARRIVED" ? td("drv.trip.arrivedTitle")
    : sheetStatus === "IN_TRIP" ? td("drv.trip.onTrip")
    : sheetStatus === "COMPLETED" ? td("drv.trip.completedTitle")
    : td("drv.trip.searchingTitle");
  // Navigasi eksternal: ke jemput sebelum berangkat, ke tujuan saat
  // mengantar. Koordinat dipakai bila ada, alamat bila tidak.
  const navTarget =
    sheetStatus === "IN_TRIP"
      ? { lat: sheetOrder?.destination_lat, lng: sheetOrder?.destination_lng, addr: sheetOrder?.destination_address }
      : { lat: sheetOrder?.pickup_lat, lng: sheetOrder?.pickup_lng, addr: sheetOrder?.pickup_address };
  const navHref = sheetOrder
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
        navTarget.lat != null && navTarget.lng != null
          ? `${navTarget.lat},${navTarget.lng}`
          : navTarget.addr || "",
      )}`
    : null;

  return (
    <div className="drv-home">
      {/* Heartbeat lokasi saat ONLINE (klaster C poin 4): tick 10
          detik selaras jendela dispatch 45 detik; melaporkan lokasi
          basi / heartbeat gagal / auto-offline server ke banner di
          bawah. Return null, tanpa UI sendiri. */}
      <DriverOnlineHeartbeat
        driverId={driver?.id}
        expectedOnline={online || hasTrip}
        onLocation={(loc) => setGps((prev) => ({ ...(prev || {}), ...loc, accuracy: loc.accuracy ?? prev?.accuracy ?? null }))}
        onStatus={(state) => {
          if (state === "auto_offline") {
            // Server menandai offline (GPS berhenti >150 detik):
            // UI mengaku offline, driver bisa ONLINE lagi manual.
            setOnline(false);
            setPresenceWarning("auto_offline");
          } else if (state === "ok") {
            setPresenceWarning(null);
          } else {
            setPresenceWarning(state);
          }
        }}
      />
      {presenceWarning && !(presenceWarning === "auto_offline" && online) && (
        <div className="drv2-presence-warning" role="alert">
          {presenceWarning === "stale"
            ? td("drv.dash.gpsStaleWarning")
            : presenceWarning === "failing"
              ? td("drv.dash.heartbeatFailingWarning")
              : td("drv.dash.autoOfflineWarning")}
        </div>
      )}
      <div className="drv-stage">
        <div className={"drv-map" + (tab !== "beranda" ? " is-hidden" : "")} aria-hidden={tab !== "beranda" || undefined}>
          <TomTomMap selfLocation={driverPos} accuracyCircle={accuracyCircle} focusPoint={focusPoint} height="100%" dark={mapDark} oneFingerPan centerOnce hideControls initialZoom={15} />
          <div className="drv2-top">
            <button type="button" className="drv2-avatar-btn" onClick={openAccount} aria-label={td("drv.account.title")}>
              <span className="drv2-avatar">
                {facePhotoUrl ? <img src={thumbUrl(facePhotoUrl, 160)} alt={profile?.name || td("drv.account.title")} decoding="async" /> : avatarInitial}
              </span>
            </button>
            <button type="button" className="drv2-earn-chip" onClick={() => setTab("pendapatan")}>
              {earnings || lastEarnedToday != null ? (
                <>
                  <span className="drv2-earn-label">{td("drv.dash.today")}</span>
                  <span className="drv2-earn-amount">{rupiah(earnings?.earned_today ?? lastEarnedToday ?? 0)}</span>
                </>
              ) : (
                <span className="drv2-earn-label">{td("drv.home.todayUnknown")}</span>
              )}
            </button>
            <button
              type="button"
              className={"drv2-power" + (online ? " on" : "") + (locating ? " locating" : "")}
              onClick={toggleOnline}
              aria-busy={locating}
              aria-label={online ? td("drv.home.online") : td("drv.home.offline")}
              aria-pressed={online}
            >
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M12 3v8" />
                <path d="M6.3 6.5a8 8 0 1 0 11.4 0" />
              </svg>
              <span className="drv2-power-dot" aria-hidden="true" />
            </button>
          </div>

          {/* Tombol melayang mengikuti sheet tawaran/trip: bulan kiri
              bawah; kanan bawah kolom SOS segitiga di atas target. */}
          <button
            type="button"
            className={"drv2-round drv2-moon" + (mapDark ? " active" : "")}
            style={{ bottom: clampFloatingBottom({ desired: sheetVisible + 12, containerHeight: visualHeight - 68, ownHeight: 48 }) }}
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
          <div className="drv2-right-col" style={{ bottom: clampFloatingBottom({ desired: sheetVisible + 12, containerHeight: visualHeight - 68, ownHeight: 108 }) }}>
            <button
              type="button"
              className="drv2-sos-tri"
              onClick={() => setSosOpen(true)}
              aria-label={td("drv.home.sosBtn")}
              title={td("drv.home.sosBtn")}
            >
              <svg viewBox="0 0 56 50" width="54" height="50" aria-hidden="true">
                <path d="M28 4 52 46H4Z" fill="#e5484d" stroke="#fff" strokeWidth="2.6" strokeLinejoin="round" />
                <text x="28" y="40" textAnchor="middle" fill="#fff" fontSize="13.5" fontWeight="800" letterSpacing="0.04em">SOS</text>
              </svg>
            </button>
            <button type="button" className="drv2-round" onClick={refreshGps} aria-label={td("drv.home.recenter")}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="6.5" />
                <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
                <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
              </svg>
            </button>
          </div>

          {sheetOrder && (
            <DriverSheet
              peekHeight={sheetStatus === "COMPLETED" ? 252 : 214}
              onVisibleHeight={setTripSheetVisible}
              ariaLabel={td("drv.trip.sheetLabel")}
              forceFullKey={sheetFullKey}
              head={sheetStatus === "COMPLETED" ? (
                <div className="drv2-done-head">
                  <span className="drv2-done-ic" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 12.5 10 18 19.5 6.5" /></svg>
                  </span>
                  <h2 className="drv2-stage-title">{stageTitle}</h2>
                  <p className="drv2-done-gain">{sheetShare != null ? `+${rupiah(sheetShare)}` : "—"}</p>
                </div>
              ) : (
                <>
                  <div className="drv2-customer-row">
                    <span className="drv2-customer-avatar" aria-hidden="true">
                      {(((sheetOrder.guest_name || sheetOrder.customer_name || "P")).trim().charAt(0) || "P").toUpperCase()}
                    </span>
                    <span className="drv2-customer-main">
                      <span className="drv2-customer-name">
                        {sheetOrder.guest_name || sheetOrder.customer_name || td("drv.chat.unknownPassenger")}
                      </span>
                      <span className="drv2-customer-sub">
                        {sheetPayLabel ? td("drv.trip.passengerPay", { pay: sheetPayLabel }) : td("drv.chat.unknownPassenger")}
                      </span>
                    </span>
                    {["ASSIGNED", "ARRIVED", "IN_TRIP"].includes(sheetStatus) && (
                      <button
                        type="button"
                        className="drv2-chat-pill"
                        onClick={() => {
                          setSheetFullKey((k) => k + 1);
                          setTimeout(() => {
                            document.getElementById("drv-trip-chat")?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }, 360);
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H4l2.2-2.9A8 8 0 1 1 21 12Z" /></svg>
                        {td("drv.trip.chat")}
                      </button>
                    )}
                  </div>
                  <h2 className="drv2-stage-title">{stageTitle}</h2>
                </>
              )}
              foot={(
                <div className="drv2-actions">
                  {sheetStatus !== "COMPLETED" && navHref && (
                    <a className="drv2-btn-navy" href={navHref} target="_blank" rel="noreferrer">
                      {td("drv.trip.navigation")}
                    </a>
                  )}
                  {sheetStatus === "ASSIGNED" && (
                    <button type="button" className="drv2-btn-primary" disabled={stageBusy} onClick={() => updateOrderStatus("ARRIVED")}>
                      {stageBusy ? td("drv.dash.stageBusy") : td("drv.trip.arrivedBtn")}
                    </button>
                  )}
                  {sheetStatus === "ARRIVED" && (
                    <button
                      type="button"
                      className="drv2-btn-primary"
                      disabled={startLocked || stageBusy}
                      onClick={() => updateOrderStatus("IN_TRIP")}
                    >
                      {stageBusy ? td("drv.dash.stageBusy") : orderIsPassenger(sheetOrder.service_type) ? td("drv.dash.withPassenger") : td("drv.trip.startBtn")}
                    </button>
                  )}
                  {sheetStatus === "IN_TRIP" && (
                    <button
                      type="button"
                      className="drv2-btn-primary"
                      disabled={completeLocked || stageBusy}
                      onClick={() => updateOrderStatus("COMPLETED")}
                    >
                      {stageBusy ? td("drv.dash.stageBusy") : td("drv.dash.completeTrip")}
                    </button>
                  )}
                  {sheetStatus === "COMPLETED" && (
                    <button type="button" className="drv2-btn-primary" onClick={() => setCompletedOrder(null)}>
                      {td("drv.trip.backHome")}
                    </button>
                  )}
                </div>
              )}
            >
              {sheetStatus === "COMPLETED" && (() => {
                // Potongan pada ringkasan selesai: Tunai diambil
                // dari Saldo bonus dulu baru Saldo
                // (cash_commission dari respons complete);
                // Saldo/QRIS sudah termasuk pembayaran pelanggan.
                const cc = sheetOrder.cash_commission;
                const pay = String(sheetOrder.payment_method || "").trim().toLowerCase();
                let text = null;
                if (cc && Number(cc.amount) > 0) {
                  const fromBonus = Number(cc.from_bonus) || 0;
                  const fromWallet = Number(cc.from_wallet) || 0;
                  text =
                    fromBonus > 0 && fromWallet > 0
                      ? td("drv.trip.cashCommissionBoth", {
                          amount: rupiah(cc.amount),
                          bonus: rupiah(fromBonus),
                          wallet: rupiah(fromWallet),
                        })
                      : fromBonus > 0
                        ? td("drv.trip.cashCommissionBonus", { amount: rupiah(cc.amount) })
                        : fromWallet > 0
                          ? td("drv.trip.cashCommissionWallet", { amount: rupiah(cc.amount) })
                          : td("drv.trip.cashCommissionGeneric", { amount: rupiah(cc.amount) });
                } else if (pay === "saldo" || pay === "balance" || pay === "wallet" || pay === "qris") {
                  text = td("drv.trip.prepaidCommission");
                }
                return text ? <p className="drv2-note drv2-commission-note drv2-done-note">{text}</p> : null;
              })()}
              {startLocked && <p className="drv2-note">{td("drv.dash.photoNeedPickup")}</p>}
              {completeLocked && <p className="drv2-note">{td("drv.dash.photoNeedDelivery")}</p>}

              <div className="drv2-route">
                <div className="drv2-route-row">
                  <span className="drv2-dot-pickup" aria-hidden="true" />
                  <div>
                    <span className="drv2-route-label">{td("drv.offer.pickup")}</span>
                    <span className="drv2-route-addr">{sheetOrder.pickup_address || "—"}</span>
                  </div>
                </div>
                {Array.isArray(sheetOrder.stops) &&
                  sheetOrder.stops.map((st, i) => (
                    <div className="drv2-route-row" key={i}>
                      <span className="drv2-dot-stop" aria-hidden="true" />
                      <div>
                        <span className="drv2-route-label">{td("drv.offer.stop", { n: i + 1 })}</span>
                        <span className="drv2-route-addr">{st.address || "—"}</span>
                      </div>
                    </div>
                  ))}
                <div className="drv2-route-row">
                  <span className="drv2-pin-dest" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
                      <path d="M12 22s7.5-6.1 7.5-12A7.5 7.5 0 1 0 4.5 10C4.5 15.9 12 22 12 22Zm0-9.5a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6Z" />
                    </svg>
                  </span>
                  <div>
                    <span className="drv2-route-label">{td("drv.offer.destination")}</span>
                    <span className="drv2-route-addr">{sheetOrder.destination_address || "—"}</span>
                  </div>
                </div>
              </div>

              <div className="drv2-chips">
                {(sheetOrder.service_type || sheetOrder.variant) && (
                  <span className="drv2-chip">{[sheetOrder.service_type, sheetOrder.variant].filter(Boolean).join(" · ")}</span>
                )}
                {sheetOrder.distance_km != null && (
                  <span className="drv2-chip">
                    {td("drv.offer.distanceKm", {
                      km: lang === "en" ? String(sheetOrder.distance_km) : String(sheetOrder.distance_km).replace(".", ","),
                    })}
                  </span>
                )}
                {sheetMinutes != null && <span className="drv2-chip">{td("drv.offer.minutes", { n: sheetMinutes })}</span>}
                {sheetPayLabel && <span className="drv2-chip drv2-chip-pay">{sheetPayLabel}</span>}
              </div>

              {/* Detail pekerjaan lengkap semua layanan (temuan
                  audit 6): item/catatan/toko/berat/guest. Talangan
                  T-Food Tunai ditampilkan kotak uang di bawah. */}
              {sheetStatus !== "COMPLETED" && (
                <WorkDetailBlock order={sheetOrder} td={td} lang={lang} showCashAdvance={false} />
              )}

              <div className="drv2-fare-rows">
                <p>
                  <span>{td("drv.trip.totalFare")}</span>
                  <strong>{sheetOrder.total_fare != null ? rupiah(sheetOrder.total_fare) : "—"}</strong>
                </p>
                {sheetStatus !== "COMPLETED" && sheetShare != null && (
                  <p>
                    <span>{td("drv.trip.yourShare")}</span>
                    <strong>{rupiah(sheetShare)}</strong>
                  </p>
                )}
              </div>

              {["ASSIGNED", "ARRIVED"].includes(sheetStatus) && (
                <button
                  type="button"
                  className="drv2-cancel-btn"
                  onClick={() => { setCancelError(""); setCancelOpen(true); }}
                >
                  {td("drv.trip.cancelBtn")}
                </button>
              )}

              {/* Uang order T-Food Tunai (Batch D T Merchant): talangan
                  bersih ke warung + tunai diterima dari pelanggan. */}
              {(() => {
                const pay = String(sheetOrder.payment_method || "").trim().toLowerCase();
                const isCash = pay === "tunai" || pay === "cash";
                const foodTotal = Number(
                  sheetOrder.merchant_food_total ??
                  sheetOrder.food_total ??
                  sheetOrder.food_order?.total,
                );
                const isFood =
                  String(sheetOrder.service_type || "").toLowerCase().includes("food") ||
                  sheetOrder.food_order != null ||
                  foodTotal > 0;
                if (!isCash || !isFood || !(foodTotal > 0)) return null;
                const pct = Number(sheetOrder.merchant_commission_percent);
                const net = sheetOrder.merchant_net_amount != null
                  ? Number(sheetOrder.merchant_net_amount)
                  : foodTotal - Math.round((foodTotal * (Number.isFinite(pct) ? pct : 10)) / 100);
                const totalFare = Number(sheetOrder.total_fare);
                const deduction =
                  sheetShare != null && Number.isFinite(totalFare)
                    ? totalFare - net - sheetShare
                    : null;
                return (
                  <div className="drv2-food-cash">
                    <p className="drv2-food-title">{td("drv.dash.foodCashTitle")}</p>
                    <p><strong>{td("drv.dash.foodAdvance", { amount: rupiah(net) })}</strong></p>
                    {Number.isFinite(totalFare) && (
                      <p><strong>{td("drv.dash.foodCollect", { amount: rupiah(totalFare) })}</strong></p>
                    )}
                    {deduction != null && deduction >= 0 && (
                      <p>{td("drv.dash.foodDeduction", { amount: rupiah(deduction) })}</p>
                    )}
                    <p className="drv2-note">{td("drv.dash.foodCashNote")}</p>
                  </div>
                );
              })()}

              {/* Telepon penumpang: nomor lengkap hanya selama trip
                  aktif dari endpoint /request-call. */}
              {callActive && callInfo?.customer_phone && (
                <div className="drv2-call-box">
                  <p className="drv2-food-title">{td("drv.call.title")}</p>
                  {callInfo.call_requested && (
                    <p className="drv2-call-requested">{td("drv.call.requested")}</p>
                  )}
                  <p>{callInfo.customer_name || td("drv.chat.unknownPassenger")}</p>
                  <a className="drv2-btn-primary drv2-btn-block" href={`tel:${callInfo.customer_phone}`}>
                    {td("drv.call.btn")} {callInfo.customer_phone}
                  </a>
                  <p className="drv2-note">{td("drv.call.hint")}</p>
                </div>
              )}

              {activeOrder && activeNeedsPhotos && sheetStatus !== "COMPLETED" && (
                <OrderPhotoBox order={activeOrder} onUploaded={() => loadAll(driver.id)} td={td} />
              )}
              {activeOrder && (activeOrder.service_type === "T-Mart" || activeOrder.service_type === "T-Shop") && sheetStatus !== "COMPLETED" && (
                <DriverGoodsPriceBox order={activeOrder} onSaved={() => loadAll(driver.id)} />
              )}
              {["ASSIGNED", "ARRIVED", "IN_TRIP", "CANCELLED"].includes(sheetStatus) && (
                <>
                  <FakeOrderWarning cash={["tunai", "cash"].includes(String(sheetOrder.payment_method || "").toLowerCase())} />
                  <FakeOrderReportButton orderId={sheetOrder.id} />
                </>
              )}
              {["ASSIGNED", "ARRIVED", "IN_TRIP"].includes(sheetStatus) && (
                <div id="drv-trip-chat" className="drv2-trip-chat">
                  <OrderChat orderId={sheetOrder.id} role="driver" />
                </div>
              )}
            </DriverSheet>
          )}

          {/* SOS: ketuk segitiga membuka alur SOS lama (konfirmasi dulu
              di SosButton, lalu POST /api/tinulung/sos) — tidak
              langsung mengirim. */}
          {sosOpen && (
            <div className="drv2-sos-overlay" role="dialog" aria-modal="true" aria-label={td("drv.home.sosBtn")}>
              <div className="drv2-sos-card">
                <span className="drv2-sos-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="29" height="29" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 18v-6a5 5 0 0 1 10 0v6" /><path d="M3 21h18" /><path d="M12 2v1.6M4.8 4.8l1.1 1.1M19.2 4.8l-1.1 1.1" /></svg>
                </span>
                <h2 className="drv2-sos-title">{td("drv.sos.title")}</h2>
                <p className="drv2-sos-desc">{td("drv.sos.desc")}</p>
                <SosButton
                  orderId={hasTrip ? activeOrder.id : null}
                  role="driver"
                  lat={gps?.lat ?? null}
                  lon={gps?.lng ?? null}
                />
                <button type="button" className="drv2-btn-ghost drv2-btn-block" onClick={() => setSosOpen(false)}>
                  {td("drv.sos.close")}
                </button>
              </div>
            </div>
          )}
        </div>
      {visitedTabs.has("pendapatan") && (
        <EarningsPanel
          hidden={tab !== "pendapatan"}
          earnings={earnings}
          earningsError={earningsError}
          trips={trips}
          tripsMeta={tripsMeta}
          onLoadMoreTrips={loadMoreTrips}
          tripsLoadingMore={tripsLoadingMore}
          tripsLoadMoreError={tripsLoadMoreError}
          td={td}
          lang={lang}
          onBack={() => setTab("beranda")}
          onNotify={showBubble}
          onRefresh={() => driver?.id && loadAll(driver.id)}
          focusTopUp={topUpFocus}
          driverStatus={driverStatus || profile?.status || null}
        />
      )}
      {visitedTabs.has("akun") && (
        <div className="drv-earn drv2-panel" ref={accountPanelRef} style={tab !== "akun" ? { display: "none" } : undefined}>
          {accountView === "menu" ? (
            <>
              <header className="drv2-acc-hero">
                <div className="drv2-panel-head">
                  <PanelBack grad onClick={accountBack} label={td("drv.account.back")} />
                  <h2 className="drv2-panel-title">{td("drv.account.title")}</h2>
                </div>
                <div className="drv2-acc-profile">
                  <span className="drv2-acc-avatar">
                    {facePhotoUrl ? <img src={thumbUrl(facePhotoUrl, 160)} alt={profile?.name || td("drv.account.title")} decoding="async" /> : avatarInitial}
                  </span>
                  <div className="drv2-acc-meta">
                    <p className="drv2-acc-name">{profile?.name || driver?.name || "—"}</p>
                    <p className="drv2-acc-id">{td("drv.account.driverId", { id: driverCode })}</p>
                    <span className="drv2-acc-rating-pill">
                      {(earnings?.rating_count ?? profile?.rating_count ?? 0) > 0 &&
                      (earnings?.rating_avg ?? profile?.rating_avg) != null
                        ? `★ ${ratingText(earnings?.rating_avg ?? profile?.rating_avg, lang)} · ${td("drv.account.reviewsPassenger", { n: earnings?.rating_count ?? profile?.rating_count })}`
                        : td("drv.account.noRating")}
                    </span>
                  </div>
                </div>
              </header>
              <div className="drv2-panel-body">
                <div className="drv2-acc-stats">
                  <div className="drv2-acc-stat">
                    <span className="drv2-acc-stat-label">{td("drv.earn.statRating")}</span>
                    {(earnings?.rating_avg ?? profile?.rating_avg) != null ? (
                      <span className="drv2-acc-stat-value">
                        {ratingText(earnings?.rating_avg ?? profile?.rating_avg, lang)}{" "}
                        <span className="drv2-earn-star" aria-hidden="true">★</span>
                      </span>
                    ) : (
                      <span className="drv2-acc-stat-value drv2-acc-stat-none">{td("drv.earn.ratingNone")}</span>
                    )}
                  </div>
                  <div className="drv2-acc-stat">
                    <span className="drv2-acc-stat-label">{td("drv.account.statCompletedPct")}</span>
                    <span className="drv2-acc-stat-value">{pctText(earnings?.stats?.completion_pct, lang)}</span>
                  </div>
                  <div className="drv2-acc-stat">
                    <span className="drv2-acc-stat-label">{td("drv.account.statCancelledPct")}</span>
                    <span className="drv2-acc-stat-value">{pctText(earnings?.stats?.cancellation_pct, lang)}</span>
                  </div>
                </div>
                {facePhotoUrl && (
                  <div className="drv2-acc-verified">
                    <p className="drv2-acc-verified-title">{td("drv.account.photoVerifiedTitle")}</p>
                    <p>{td("drv.account.photoVerifiedNote")}</p>
                  </div>
                )}
                <div className="drv2-acc-menu">
                  <AccountMenuItem
                    title={td("drv.account.editProfile")}
                    sub={td("drv.account.editSub")}
                    onClick={startEdit}
                    icon={(
                      <svg {...menuIconProps}>
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    )}
                  />
                  <AccountMenuItem
                    title={td("drv.account.settings")}
                    sub={td("drv.account.settingsSub")}
                    onClick={() => setAccountView("settings")}
                    icon={(
                      <svg {...menuIconProps}>
                        <circle cx="12" cy="12" r="3" />
                        <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.24.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.65 0-1.27.4-1.51 1Z" />
                      </svg>
                    )}
                  />
                  <AccountMenuItem
                    title={td("drv.account.accountStatus")}
                    sub={td("drv.account.statusSub")}
                    onClick={() => setAccountView("status")}
                    icon={(
                      <svg {...menuIconProps}>
                        <path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z" />
                        <path d="m9 11.5 2 2 4-4" />
                      </svg>
                    )}
                  />
                  <AccountMenuItem
                    title={td("drv.account.documents")}
                    sub={td("drv.account.documentsSub")}
                    href="/dokumen"
                    icon={(
                      <svg {...menuIconProps}>
                        <path d="M6 2.5h8L19 8v13.5H6Z" />
                        <path d="M13.5 2.5V8H19" />
                        <path d="M9 12.5h6M9 16h6" />
                      </svg>
                    )}
                  />
                  <AccountMenuItem
                    title={td("drv.account.myQr")}
                    sub={td("drv.account.qrSub")}
                    onClick={() => setAccountView("qr")}
                    icon={(
                      <svg {...menuIconProps}>
                        <rect x="3" y="3" width="7" height="7" rx="1" />
                        <rect x="14" y="3" width="7" height="7" rx="1" />
                        <rect x="3" y="14" width="7" height="7" rx="1" />
                        <path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M21 21v.01M18 18h.01" />
                      </svg>
                    )}
                  />
                  <AccountMenuItem
                    title={td("drv.account.agreement")}
                    sub={td("drv.account.agreementSub")}
                    onClick={() => setAccountView("agreement")}
                    icon={(
                      <svg {...menuIconProps}>
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                        <path d="M14 2v6h6" />
                        <path d="M9 13h6M9 17h6" />
                      </svg>
                    )}
                  />
                  <AccountMenuItem
                    title={td("drv.account.help")}
                    sub={td("drv.account.helpSub")}
                    onClick={() => { setHelpOpen(-1); setAccountView("help"); }}
                    icon={(
                      <svg {...menuIconProps}>
                        <circle cx="12" cy="12" r="10" />
                        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                        <path d="M12 17h.01" />
                      </svg>
                    )}
                  />
                  <AccountMenuItem
                    title={td("drv.account.invite")}
                    sub={td("drv.account.inviteSub")}
                    onClick={() => { setInviteMsg(""); setAccountView("invite"); }}
                    icon={(
                      <svg {...menuIconProps}>
                        <path d="M17 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                        <circle cx="9.5" cy="7" r="4" />
                        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                        <path d="M15.5 3.13a4 4 0 0 1 0 7.75" />
                      </svg>
                    )}
                  />
                  <AccountMenuItem
                    title={td("drv.account.checkApp")}
                    sub={td("drv.account.checkAppSub")}
                    onClick={() => setAccountView("checkapp")}
                    icon={(
                      <svg {...menuIconProps}>
                        <path d="M23 4v6h-6" />
                        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                      </svg>
                    )}
                  />
                  <button type="button" className="drv2-logout" onClick={logoutDriver}>
                    {td("drv.account.logout")}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="drv2-subpanel">
              <div className="drv2-panel-head">
                <PanelBack onClick={accountBack} label={td("drv.account.backToAccount")} />
                <h2 className="drv2-panel-title">
                  {accountView === "edit" ? td("drv.account.editTitle")
                    : accountView === "settings" ? td("drv.account.settingsTitle")
                    : accountView === "status" ? td("drv.account.statusTitle")
                    : accountView === "invite" ? td("drv.account.inviteTitle")
                    : accountView === "checkapp" ? td("drv.account.checkTitle")
                    : accountView === "qr" ? td("drv.account.qrTitle")
                    : accountView === "agreement" ? td("drv.account.agreementTitle")
                    : td("drv.account.helpTitle")}
                </h2>
              </div>
              <div className="drv2-subpanel-body">
          {accountView === "edit" ? (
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
                  <button className="btn" type="submit" disabled={editEmailBusy || !editEmailSent || !editEmail.trim() || editEmail.trim().toLowerCase() === String(profile?.email || "").toLowerCase()}>{editEmailBusy ? td("drv.account.saving") : td("drv.account.emailSave")}</button>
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
                <div className="field"><label>{td("drv.account.phoneOldCodeLabel")}</label><input value={editPhoneOldCode} onChange={(e) => setEditPhoneOldCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" /><small style={{ color: "#5b6b8c" }}>{td("drv.account.phoneOldCodeHint")}</small></div>
                <div className="field"><label>{td("drv.account.phonePasswordLabel")}</label><input type="password" value={editPhonePassword} onChange={(e) => setEditPhonePassword(e.target.value)} autoComplete="current-password" /></div>
                <p style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-ghost" onClick={requestEditPhoneCode} disabled={editPhoneBusy}>{editPhoneBusy ? td("drv.account.sending") : td("drv.account.phoneSendCode")}</button>
                  <button type="button" className="btn btn-ghost" onClick={requestEditPhoneOldCode} disabled={editPhoneBusy}>{editPhoneBusy ? td("drv.account.sending") : td("drv.account.phoneOldSendCode")}</button>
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
            </>
          ) : accountView === "status" ? (
            <>
              <div className="drv-account-row"><span>{td("drv.account.driverIdLabel")}</span><span>{driverCode}</span></div>
              <div className="drv-account-row"><span>{td("drv.account.regStatus")}</span><span>{td(driverStatusLabelKey(driverStatus || profile?.status))}</span></div>
              <div className="drv-account-row"><span>{td("drv.account.rating")}</span><span>{profile?.rating_count > 0 && profile?.rating_avg != null ? `★ ${Number(profile.rating_avg).toFixed(1)} · ${td("drv.account.reviews", { n: profile.rating_count })}` : td("drv.account.noRating")}</span></div>
              <div className="drv-account-row"><span>{td("drv.account.vehicle")}</span><span>{[profile?.vehicle_brand, profile?.vehicle_plate].filter(Boolean).join(" · ") || "—"}</span></div>
              <div className="drv-account-row"><span>{td("drv.account.vehicleClass")}</span><span>{profile?.vehicle_type === "MOBIL"
                ? (profile?.vehicle_category === "xl" ? td("drv.account.carXl") : td("drv.account.carStandard"))
                : profile?.vehicle_type === "MOTOR"
                  ? (profile?.vehicle_category === "comfort" ? td("drv.account.comfort") : td("drv.account.standard"))
                  : td("drv.account.classStandard")}</span></div>
              {(driverStatus || profile?.status) === "APPROVED" && <p className="sheet-hint">{td("drv.docs.progressApproved")}</p>}
              {(driverStatus || profile?.status) === "REJECTED" && <p className="sheet-hint">{td("drv.account.statusRejectedNote")}</p>}
              {(driverStatus || profile?.status) === "SUSPENDED" && <p className="sheet-hint">{td("drv.account.statusSuspendedNote")}</p>}
              {(driverStatus || profile?.status) === "PENDING" && <p className="sheet-hint">{td("drv.account.statusPendingNote")}</p>}
              {isDriverAppealStatus(driverStatus || profile?.status) && (
                <>
                  {profile?.status_reason && (
                    <p className="sheet-hint">{td("drv.status.reason", { reason: profile.status_reason })}</p>
                  )}
                  <p className="sheet-hint">{td("drv.status.appealNote")}</p>
                  <p style={{ margin: "0 0 12px" }}>
                    <a
                      className="btn"
                      href={buildDriverAppealMailto({
                        subject: td("drv.status.appealSubject", { id: driverCode }),
                        body: td("drv.status.appealBody", {
                          id: driverCode,
                          name: profile?.name || driver?.name || "—",
                          status: td(driverStatusLabelKey(driverStatus || profile?.status)),
                        }),
                      })}
                    >
                      {td("drv.status.appealButton")}
                    </a>
                  </p>
                </>
              )}
              <p className="drv-account-section">{td("drv.account.docsTitle")}</p>
              {DRIVER_DOC_TYPES.map((t) => {
                const doc = docsLatest[t.id];
                const status = doc?.status;
                const label = lang === "en" && t.label_en ? t.label_en : t.label;
                return (
                  <div className="drv-account-row" key={t.id}>
                    <span>{label}</span>
                    <span className={`drv2-doc-chip ${status === "APPROVED" ? "ok" : status === "PENDING" ? "warn" : status ? "bad" : "blue"}`}>
                      {status ? td(["PENDING", "APPROVED", "REJECTED", "EXPIRED"].includes(String(status).toUpperCase()) ? `drv.docs.status.${String(status).toLowerCase()}` : "drv.docs.status.unknown") : td("drv.account.notUploaded")}
                    </span>
                  </div>
                );
              })}
              {DRIVER_DOC_TYPES.filter((t) => docRequiresExpiry(t.id)).map((t) => {
                const doc = docsLatest[t.id];
                if (!doc) return null;
                const label = lang === "en" && t.label_en ? t.label_en : t.label;
                const ex = docExpiryState(doc);
                const fmt = (d) => d ? new Date(`${d}T00:00:00+07:00`).toLocaleDateString(lang === "en" ? "en-US" : "id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }) : "—";
                if (ex.state === "expired") return <p className="sheet-hint" role="alert" key={`ex-${t.id}`}>{td("drv.docs.expiredOn", { type: label, date: fmt(ex.expiresAt) })}</p>;
                if (ex.state === "expiring") return <p className="sheet-hint" role="status" key={`ex-${t.id}`}>{td("drv.docs.expiringSoon", { type: label, days: ex.daysLeft, date: fmt(ex.expiresAt) })}</p>;
                if (ex.state === "missing") return <p className="sheet-hint" role="status" key={`ex-${t.id}`}>{td("drv.docs.expiryMissing", { type: label, date: fmt(ex.graceUntil) })}</p>;
                if (ex.state === "missing_expired") return <p className="sheet-hint" role="alert" key={`ex-${t.id}`}>{td("drv.docs.expiryMissingNoGrace", { type: label })}</p>;
                return null;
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
                  <p className="drv-account-id">{td("drv.account.driverId", { id: driverCode })}</p>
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
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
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
            </div>
          )}
        </div>
      )}
      {visitedTabs.has("pesan") && (
        <div className="drv-earn drv2-panel drv2-msg-panel" style={tab !== "pesan" ? { display: "none" } : undefined}>
          {openChat ? (
            <>
              <div className="drv2-panel-head drv2-chat-open-head">
                <PanelBack
                  onClick={() => { setOpenChatOrderId(null); loadChats(); }}
                  label={td("drv.chat.back")}
                />
                <h2 className="drv2-panel-title">
                  {openChat.customer_name || td("drv.chat.unknownPassenger")}
                  {openChat.service_type ? ` · ${openChat.service_type}` : ""}
                </h2>
              </div>
              {["COMPLETED", "CANCELLED"].includes(String(openChat.status || "").toUpperCase()) &&
                !openChat.chat_delete_at && (
                  <p className="drv2-chat-open-sub">{td("drv.chat.closedHistory")}</p>
                )}
              <OrderChat orderId={openChat.order_id} role="driver" />
            </>
          ) : (
            <>
              <div className="drv2-panel-head drv2-msg-head">
                <PanelBack onClick={() => setTab("beranda")} label={td("drv.earn.back")} />
                <h2 className="drv2-panel-title">{td("drv.chat.title")}</h2>
              </div>
              <p className="drv2-msg-intro">{td("drv.chat.intro")}</p>
              {chatsLoading && !chatsLoaded && <p className="drv2-msg-note">{td("drv.chat.loading")}</p>}
              {chatsError && (
                <>
                  <p className="drv2-msg-note">{chatsError}</p>
                  <button type="button" className="drv2-retry-btn" onClick={loadChats}>
                    {td("drv.chat.retry")}
                  </button>
                </>
              )}
              {chatsLoaded && !chatsLoading && !chatsError && chats.length === 0 && (
                <>
                  <p className="drv2-msg-note">{td("drv.chat.empty")}</p>
                  <p className="drv2-msg-intro">{td("drv.chat.emptyHint")}</p>
                </>
              )}
              <div className="drv2-chat-list">
                {chats.map((c) => (
                  <button key={c.order_id} type="button" className="drv2-chat-row" onClick={() => setOpenChatOrderId(c.order_id)}>
                    <span className="drv2-chat-avatar" aria-hidden="true">
                      {((c.customer_name || "P").trim().charAt(0) || "P").toUpperCase()}
                    </span>
                    <span className="drv2-chat-main">
                      <span className="drv2-chat-top">
                        <span className="drv2-chat-name">{c.customer_name || td("drv.chat.unknownPassenger")}</span>
                        <span className="drv2-chat-time">{formatDateTime(c.last_at, lang)}</span>
                      </span>
                      <span className="drv2-chat-sub">
                        {c.service_type || ""}{c.variant ? ` · ${c.variant}` : ""} — {statusLabel(c.status, lang)}
                      </span>
                      <span className="drv2-chat-preview">
                        {c.last_attachment_type === "image"
                          ? td("drv.chat.photoPreview")
                          : c.last_attachment_type === "file"
                            ? `${td("drv.chat.filePreview")}${c.last_attachment_name ? ` ${c.last_attachment_name}` : ""}`
                            : (c.last_message || "")}
                      </span>
                      <ChatDeletePill deleteAt={c.chat_delete_at} td={td} />
                    </span>
                    {c.unread_count > 0 && (
                      <span className="drv2-chat-unread">{c.unread_count > 99 ? "99+" : c.unread_count}</span>
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      </div>
      {/* Tawaran order GLOBAL semua tab (klaster A poin 6): polling
          jalan di Beranda/Pendapatan/Pesan/Akun; di tab selain
          Beranda tampil banner yang diketuk membuka Beranda.
          suppressed hanya saat trip aktif — ringkasan selesai tidak
          menekan tawaran baru (sheet tawaran di atas ringkasan). */}
      <div className="drv2-offer-global">
        <DriverOfferCard
          onRespond={handleOfferRespond}
          onBubble={showBubble}
          onVisibleHeight={setOfferSheetVisible}
          onTopUp={() => {
            setTab("pendapatan");
            setTopUpFocus((n) => n + 1);
          }}
          suppressed={hasTrip}
          active={online && !hasTrip}
          bannerOnly={tab !== "beranda"}
          onOpenOffer={() => setTab("beranda")}
        />
      </div>
      {cancelOpen && ["ASSIGNED", "ARRIVED"].includes(activeOrderStatus) && (
        <div className="fake-modal-backdrop" role="dialog" aria-modal="true" aria-label={td("drv.trip.cancelTitle")}>
          <div className="fake-modal">
            <h3>{td("drv.trip.cancelTitle")}</h3>
            <p>{td("drv.trip.cancelText")}</p>
            {["PASSENGER_UNREACHABLE", "VEHICLE_ISSUE", "PERSONAL_EMERGENCY", "PICKUP_TOO_FAR", "OTHER"].map((code) => (
              <button
                key={code}
                type="button"
                className={"fake-reason" + (cancelReason === code ? " is-on" : "")}
                onClick={() => setCancelReason(code)}
              >
                {td(`drv.trip.cancelReason.${code}`)}
              </button>
            ))}
            <textarea
              className="fake-note"
              rows={3}
              maxLength={500}
              placeholder={td("drv.trip.cancelNotePlaceholder")}
              value={cancelNote}
              onChange={(e) => setCancelNote(e.target.value)}
            />
            {cancelError && <p className="fake-error">{cancelError}</p>}
            <div className="fake-actions">
              <button type="button" className="fake-cancel" onClick={() => setCancelOpen(false)} disabled={cancelBusy}>
                {td("drv.trip.cancelBack")}
              </button>
              <button
                type="button"
                className="drv2-cancel-submit"
                onClick={driverCancelOrder}
                disabled={!cancelReason || cancelBusy || (cancelReason === "OTHER" && !cancelNote.trim())}
              >
                {cancelBusy ? td("drv.trip.cancelSending") : td("drv.trip.cancelConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
      {bubble && (!bubble.homeOnly || tab === "beranda") && (
        <div
          className="drv2-bubble"
          role="status"
          style={{ bottom: `calc(var(--drv2-nav-h) + ${tab === "beranda" ? clampFloatingBottom({ desired: sheetVisible + 12, containerHeight: visualHeight - 68, ownHeight: 44 }) : 12}px)` }}
        >
          <span>{bubble.text}</span>
        </div>
      )}
      <DriverBottomNav td={td} active={tab} onTab={setTab} unread={totalUnread} />
    </div>
  );
}
