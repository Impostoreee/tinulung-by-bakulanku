"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { rupiah } from "../../lib/fares";
import { getSession, getOrders, writeJSON, getBalance, setBalance, addMutation } from "../../lib/dashboard";
import {
  apiFetch, normalizeStatus, statusLabel, isTripActive,
  formatDateTime, customerHeaders,
} from "../../lib/tinulung-api";
import DriverTracker from "../../components/DriverTracker";
import OrderChat from "../../components/OrderChat";
import OrderRating from "../../components/OrderRating";
import SosButton from "../../components/SosButton";
import SearchingCountdown from "../../components/SearchingCountdown";
import ServiceIcon from "../../components/ServiceIcon";
import { useLeaveGuard } from "../../lib/leave-guard";
import { useLanguage } from "../../components/LanguageProvider";

// Halaman Aktivitas (pola "Aktivitas" Gojek, biru Tinulung — 10 Des 2026):
// tab Riwayat / Dalam proses / Terjadwal / Draf, chip filter layanan +
// dropdown status (satu baris gulir; sembunyi bila tab aktif kosong),
// kartu aktivitas per order dengan tombol "Pesan lagi". Baris Transaksi
// Saldo dihapus 10 Des 2026 (tetap ada di /dashboard/dompet).
// Keadaan kosong Riwayat: ilustrasi hero-banner + "Pakai Tinulung,
// yuk!" + tombol Pesan sekarang (tombol dipertahankan sebagai jalan
// masuk memesan; tab lain tetap pesan kosong jujur masing-masing).
// Data order ASLI dari API yang sudah ada
// (GET /api/tinulung/rides/history), fallback data lokal lama seperti
// halaman Pesanan sebelumnya. Detail trip (peta rute + chat + SOS saat
// trip aktif; rating saat COMPLETED) dipertahankan dari halaman lama.
// CATATAN API: detail order tidak menyertakan nama/nomor HP driver —
// yang tampil hanya "Driver sudah ditugaskan". Nomor HP pelanggan di
// respons server sudah termasker.
// Batalkan: POST /api/tinulung/orders/[id]/cancel (refund Saldo penuh
// bila sudah dibayar Saldo; untuk pesanan lokal tetap logika lokal lama).
function normalizeOrder(o, source) {
  return {
    id: o.id,
    source,
    name: o.service_type || o.name || "",
    variant: o.variant || "",
    status: normalizeStatus(o.status),
    rawStatus: o.status,
    jemput: o.pickup_address || o.jemput || "",
    tujuan: o.destination_address || o.tujuan || "",
    stops: Array.isArray(o.stops) ? o.stops : [],
    jemputLat: o.pickup_lat ?? o.jemputLat ?? null,
    jemputLon: o.pickup_lng ?? o.pickup_lon ?? o.jemputLon ?? null,
    tujuanLat: o.destination_lat ?? o.tujuanLat ?? null,
    tujuanLon: o.destination_lng ?? o.destination_lon ?? o.tujuanLon ?? null,
    km: o.distance_km ?? o.km ?? null,
    total: o.total_fare ?? o.total ?? o.fare?.total ?? null,
    pay: o.payment_method || o.pay || "",
    catatan: o.note || o.catatan || "",
    at: o.created_at || o.at || null,
    // Order guest + terjadwal (012): nama/HP penumpang + waktu jemput.
    guestName: o.guest_name ?? null,
    guestPhone: o.guest_phone ?? null,
    scheduledAt: o.scheduled_at ?? null,
    driverAssigned: Boolean(o.driver_id),
    driverName: o.driver_name || null,
    driverVehicleBrand: o.driver_vehicle_brand || null,
    driverVehiclePlate: o.driver_vehicle_plate || null,
    version: o.version ?? null,
  };
}

// Ikon layanan per order (cerminan SERVICE_ICON di QuickOrder).
const SERVICE_ICON = {
  "T-Bike": "motor",
  "T-Car": "car",
  "T-Delivere": "box",
  "T-Mart": "home",
  "T-Shop": "tag",
  "T-Food": "food",
};

// Pemetaan status order ke tab (pola Gojek).
const TAB_STATUSES = {
  history: ["COMPLETED", "CANCELLED"],
  active: ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"],
  scheduled: ["SCHEDULED"],
  draft: [],
};
const TABS = [
  { id: "history", label: "dash.act.tab.history" },
  { id: "active", label: "dash.act.tab.active" },
  { id: "scheduled", label: "dash.act.tab.scheduled" },
  { id: "draft", label: "dash.act.tab.draft" },
];
// Pilihan dropdown Status per tab (label dari statusLabel API).
const TAB_STATUS_OPTIONS = {
  history: ["COMPLETED", "CANCELLED"],
  active: ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"],
  scheduled: ["SCHEDULED"],
  draft: [],
};
const SERVICE_FILTERS = ["Semua", "T-Bike", "T-Car", "T-Delivere", "T-Mart", "T-Shop"]; // "Semua" diterjemahkan di komponen via t("dash.act.filter.all")

// Label status di kartu: COMPLETED memakai "Perjalanan selesai"
// (pola Gojek), sisanya memakai label API (statusLabel).
function activityStatusLabel(status, t, lang) {
  if (status === "COMPLETED") return t("dash.act.status.completed");
  return statusLabel(status, lang);
}

// Tanggal kartu ala Gojek: "23 Sep, 13:43" (tanpa tahun).
function formatActivityDate(iso, lang) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    const date = d.toLocaleDateString(lang === "en" ? "en-US" : "id-ID", { day: "numeric", month: "short" });
    const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    return `${date}, ${time}`;
  } catch {
    return String(iso);
  }
}

// service_type/variant order -> id layanan wizard (cerminan server
// resolveServiceKey di app/lib/tinulung-fare.js — file itu memakai
// driver DB sehingga tidak bisa diimpor komponen klien; peta ini
// memakai string varian yang sama persis dengan server).
const VARIANT_TO_KEY = {
  "Ojek Motor": "motor",
  Motor: "motor",
  "Motor Comfort": "bike_comfort",
  Comfort: "bike_comfort",
  "Mobil Hemat": "hemat",
  Hemat: "hemat",
  "Mobil XL": "xl",
  XL: "xl",
  "Delivery Motor": "dmotor",
  "Delivery Mobil": "dmobil",
  "Delivery Hemat": "dhemat",
  "Belanja harian": "tmart",
  "Personal shopper": "tshop",
};
function resolveServiceKeyClient(serviceType, variant) {
  const st = String(serviceType ?? "").trim();
  const v = String(variant ?? "").trim();
  if (VARIANT_TO_KEY[v]) return VARIANT_TO_KEY[v];
  if (st === "T-Bike") return v.toLowerCase().includes("comfort") ? "bike_comfort" : "motor";
  if (st === "T-Car") return v.toLowerCase().includes("xl") ? "xl" : "hemat";
  if (st === "T-Delivere") {
    const lv = v.toLowerCase();
    if (lv.includes("hemat")) return "dhemat";
    return lv.includes("mobil") ? "dmobil" : "dmotor";
  }
  if (st === "T-Mart") return "tmart";
  if (st === "T-Shop") return "tshop";
  return null; // T-Food / tidak dikenal -> tanpa "Pesan lagi"
}
// Id layanan -> kelompok ubin wizard (?service= di /pesan-cepat).
const GROUP_OF_KEY = {
  motor: "motor",
  bike_comfort: "motor",
  hemat: "hemat",
  xl: "hemat",
  dmotor: "dmotor",
  dmobil: "dmotor",
  dhemat: "dmotor",
  tmart: "tmart",
  tshop: "tshop",
};

// "Pesan lagi": /pesan-cepat dengan layanan + rute yang SAMA terisi
// otomatis (prefill lewat query param — lihat pesan-cepat/page.jsx).
// Hanya bila layanan bisa dipetakan DAN kedua titik punya koordinat;
// bila tidak, tombol tidak tampil (bukan tautan rusak).
function reorderHref(o) {
  const key = resolveServiceKeyClient(o.name, o.variant);
  if (!key) return null;
  if (o.jemputLat == null || o.jemputLon == null || o.tujuanLat == null || o.tujuanLon == null) return null;
  if (!o.jemput || !o.tujuan) return null;
  const q = new URLSearchParams({
    service: GROUP_OF_KEY[key],
    svc: key,
    pickup: o.jemput,
    pickup_lat: String(o.jemputLat),
    pickup_lng: String(o.jemputLon),
    dest: o.tujuan,
    dest_lat: String(o.tujuanLat),
    dest_lng: String(o.tujuanLon),
  });
  return `/pesan-cepat?${q.toString()}`;
}

const EMPTY_TEXT = {
  history: "dash.act.empty.history",
  active: "dash.act.empty.active",
  scheduled: "dash.act.empty.scheduled",
  draft: "dash.act.empty.draft",
};

export default function DashboardAktivitas() {
  const { lang, t } = useLanguage();
  const router = useRouter();
  const [orders, setOrders] = useState([]);
  const [fromApi, setFromApi] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [openId, setOpenId] = useState(null);
  const [ratedIds, setRatedIds] = useState(new Set());
  const [tab, setTab] = useState("history");
  const [serviceFilter, setServiceFilter] = useState("Semua");
  const [statusFilter, setStatusFilter] = useState("all");

  // Pengaman keluar halaman saat detail order yang dibuka masih
  // SEARCHING (masih dicarikan driver) — pola Ayo-Jek: jangan sampai
  // pelanggan pergi tanpa sadar saat pemesanan berjalan.
  const openOrder = orders.find((o) => o.id === openId) || null;
  useLeaveGuard(
    Boolean(openOrder && openOrder.status === "SEARCHING"),
    t("dash.act.leaveGuard"),
  );

  useEffect(() => {
    if (!getSession()) { router.replace("/dashboard/masuk"); return; }
    let cancelled = false;
    apiFetch("/rides/history", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setLoading(false);
      if (r.ok) {
        const list = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
        setOrders(list.map((o) => normalizeOrder(o, "api")));
        setFromApi(true);
        return;
      }
      // Fallback: data lokal lama.
      setOrders(getOrders().map((o) => normalizeOrder(o, "local")));
      setFromApi(false);
    });
    return () => { cancelled = true; };
  }, [router]);

  // Ganti tab: filter status kembali ke "Semua status".
  function changeTab(id) {
    setTab(id);
    setStatusFilter("all");
  }

  // Chip filter hanya tampil bila tab aktif punya pesanan (sebelum
  // filter layanan/status) — tab kosong (mis. Riwayat tanpa pesanan
  // selesai/batal) menampilkan keadaan kosong saja, tanpa chip.
  const tabOrders = useMemo(() => {
    const wanted = TAB_STATUSES[tab] || [];
    return orders.filter((o) => wanted.includes(o.status));
  }, [orders, tab]);

  const visibleOrders = useMemo(() => {
    const wanted = TAB_STATUSES[tab] || [];
    return orders.filter((o) => {
      if (!wanted.includes(o.status)) return false;
      if (serviceFilter !== "Semua" && o.name !== serviceFilter) return false;
      if (statusFilter !== "all" && o.status !== statusFilter) return false;
      return true;
    });
  }, [orders, tab, serviceFilter, statusFilter]);

  // Saat detail order COMPLETED dibuka, cek apakah sudah dirating
  // (GET /ratings?order_id=) supaya form tidak muncul dua kali.
  async function checkRated(o) {
    if (o.source !== "api" || o.status !== "COMPLETED" || ratedIds.has(o.id)) return;
    const r = await apiFetch(`/ratings?order_id=${encodeURIComponent(o.id)}`, { headers: customerHeaders() });
    if (r.ok) {
      const list = r.data?.ratings || [];
      if (list.some((x) => (x.reviewer_role || "").toUpperCase() === "CUSTOMER")) {
        setRatedIds((s) => new Set(s).add(o.id));
      }
    }
  }

  function toggleOpen(o) {
    const next = openId === o.id ? null : o.id;
    setOpenId(next);
    if (next) checkRated(o);
  }

  async function cancel(o) {
    if (o.source === "api") {
      const r = await apiFetch(`/orders/${o.id}/cancel`, {
        method: "POST",
        headers: customerHeaders(),
        body: {},
      });
      if (r.ok) {
        setMsg(r.data?.refund_note || t("dash.act.cancel.ok"));
        setOrders((list) => list.map((x) => (x.id === o.id ? { ...x, status: "CANCELLED" } : x)));
      } else {
        setMsg(r.error === "unavailable"
          ? t("dash.act.cancel.unavailable")
          : t("dash.act.cancel.failed").replace("{error}", r.error));
      }
      return;
    }
    // Pesanan lokal: logika lama (refund Saldo ke dompet perangkat).
    const list = getOrders();
    const orig = list.find((x) => x.id === o.id);
    if (!orig || orig.status !== "Menunggu driver") return;
    if (orig.pay === "Saldo") {
      setBalance(getBalance() + orig.total);
      addMutation({ kind: "refund", label: `Refund ${orig.name} · ${orig.variant}`, amount: orig.total, pay: "Saldo" });
    }
    const next = list.map((x) => (x.id === o.id ? { ...x, status: "Dibatalkan" } : x));
    writeJSON("tinulung-orders", next);
    setOrders(next.map((x) => normalizeOrder(x, "local")));
    setMsg(orig.pay === "Saldo" ? t("dash.act.cancel.refund").replace("{amount}", rupiah(orig.total)) : t("dash.act.cancel.ok"));
  }

  function markRated(id) {
    setRatedIds((s) => new Set(s).add(id));
  }

  return (
    <div className="act-page">
      <div className="act-head">
        <Link href="/beranda" className="act-back" aria-label={t("dash.common.backToHome")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="act-title">{t("dash.act.title")}</h1>
        <Link href="/tanya-jawab" className="act-help">
          <ServiceIcon name="help" size={18} /> {t("dash.common.help")}
        </Link>
      </div>

      <div className="act-tabs" role="tablist" aria-label={t("dash.act.filter.category")}>
        {TABS.map((tb) => (
          <button
            key={tb.id}
            type="button"
            role="tab"
            aria-selected={tab === tb.id}
            className={tab === tb.id ? "active" : ""}
            onClick={() => changeTab(tb.id)}
          >
            {t(tb.label)}
          </button>
        ))}
      </div>

      {tabOrders.length > 0 && (
        <div className="act-filters">
          {SERVICE_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              className={`act-chip${serviceFilter === s ? " active" : ""}`}
              aria-pressed={serviceFilter === s}
              onClick={() => setServiceFilter(s)}
            >
              {s === "Semua" ? t("dash.act.filter.all") : s}
            </button>
          ))}
          <select
            className="act-status"
            aria-label={t("dash.act.filter.statusLabel")}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">{t("dash.act.filter.status")}</option>
            {TAB_STATUS_OPTIONS[tab].map((s) => (
              <option key={s} value={s}>{statusLabel(s, lang)}</option>
            ))}
          </select>
        </div>
      )}

      {msg && <p>{msg}</p>}
      {loading && <p>{t("dash.act.loading")}</p>}
      {!loading && visibleOrders.length === 0 && tab === "history" && tabOrders.length === 0 ? (
        <div className="act-empty-hero">
          <Image src="/hero-banner.jpg" alt={t("dash.act.emptyHero.alt")} width={800} height={450} className="act-empty-img" />
          <p className="act-empty-title">{t("dash.act.emptyHero.title")}</p>
          <p className="act-empty-sub">{t("dash.act.emptyHero.sub")}</p>
          <Link className="btn" href="/pesan-cepat">{t("dash.act.orderNow")}</Link>
        </div>
      ) : !loading && visibleOrders.length === 0 ? (
        <>
          <p className="act-empty">{t(EMPTY_TEXT[tab])}</p>
          {tab !== "draft" && (
            <Link className="btn" href="/pesan-cepat">{t("dash.act.orderNow")}</Link>
          )}
        </>
      ) : null}
      {!loading && orders.length > 0 && !fromApi && (
        <p className="sheet-hint">{t("dash.act.localHistory")}</p>
      )}
      {visibleOrders.map((o) => {
        const open = openId === o.id;
        const active = isTripActive(o.status);
        const completed = o.status === "COMPLETED";
        const isRated = ratedIds.has(o.id);
        const showRating = completed && !isRated;
        const cancellable = o.status === "SCHEDULED" || o.status === "SEARCHING" || o.status === "ASSIGNED" || o.status === "ARRIVED" || o.rawStatus === "Menunggu driver";
        const pickup = o.jemputLat != null && o.jemputLon != null ? { lat: o.jemputLat, lon: o.jemputLon, label: o.jemput } : null;
        const dest = o.tujuanLat != null && o.tujuanLon != null ? { lat: o.tujuanLat, lon: o.tujuanLon, label: o.tujuan } : null;
        const againHref = reorderHref(o);
        return (
          <div className="card act-card" key={o.id}>
            <p className="act-card-date">{formatActivityDate(o.at, lang)}</p>
            <div className="act-card-main">
              <span className="act-card-icon" aria-hidden="true">
                <ServiceIcon name={SERVICE_ICON[o.name] || "pin"} size={28} />
              </span>
              <div className="act-card-body">
                <p className="act-card-dest">{o.tujuan || o.name}</p>
                {o.jemput && o.tujuan && (
                  <p className="act-card-route">{o.jemput} → {o.tujuan}</p>
                )}
                {o.stops && o.stops.length > 0 && (
                  <p className="act-card-route">
                    {o.stops.map((st, i) => `${t("order.stopLabel").replace("{n}", String(i + 1))}: ${st.address || "—"}`).join(" · ")}
                  </p>
                )}
                <p className="act-card-route">{o.name}{o.variant ? ` · ${o.variant}` : ""}</p>
                <p className="act-card-status">
                  {completed ? (
                    <span className="act-check"><ServiceIcon name="check" size={18} /></span>
                  ) : (
                    <span className={`act-dot${o.status === "CANCELLED" ? " act-dot-grey" : ""}`} aria-hidden="true" />
                  )}
                  {activityStatusLabel(o.status, t, lang)}
                </p>
              </div>
              <div className="act-card-side">
                <span className="act-card-price">{o.total != null ? rupiah(o.total) : "—"}</span>
                {againHref && (
                  <Link className="btn" href={againHref}>{t("dash.act.bookAgain")}</Link>
                )}
              </div>
            </div>
            <div className="act-card-actions">
              <button type="button" className="btn btn-ghost" onClick={() => toggleOpen(o)}>
                {open ? t("dash.act.closeDetail") : t("dash.act.viewDetail")}
              </button>
              {cancellable && (
                <button type="button" className="btn btn-ghost" onClick={() => cancel(o)}>{t("dash.act.cancelOrder")}</button>
              )}
            </div>
            {open && (
              <div className="act-detail" style={{ marginTop: "1rem", borderTop: "1px solid var(--line)", paddingTop: "1rem" }}>
                <p>{t("dash.act.detail.ordered")}{formatDateTime(o.at, lang)}</p>
                {o.status === "SCHEDULED" && o.scheduledAt && (
                  <p>{t("dash.act.detail.scheduled")}{formatDateTime(o.scheduledAt, lang)}</p>
                )}
                {o.guestName && (
                  <p>{t("dash.act.detail.for")}{o.guestName}{o.guestPhone ? ` · ${o.guestPhone}` : ""}</p>
                )}
                {o.km != null && (
                  <p>{t("dash.act.detail.distance").replace("{km}", String(o.km).replace(".", ",")).replace("{pay}", o.pay || "—")}</p>
                )}
                {o.catatan && <p>{t("dash.act.detail.note")}{o.catatan}</p>}
                {o.status === "SEARCHING" && <SearchingCountdown createdAt={o.at} />}
                {o.driverAssigned && (
                  <p>
                    {t("dash.act.detail.driver")}
                    {o.driverName || o.driverVehiclePlate
                      ? `${o.driverName || t("dash.act.detail.driverName")}${o.driverVehicleBrand ? ` · ${o.driverVehicleBrand}` : ""}${o.driverVehiclePlate ? ` · ${t("dash.act.detail.plate").replace("{plate}", o.driverVehiclePlate)}` : ""}`
                      : t("dash.act.detail.driverAssigned")}
                  </p>
                )}
                {active && (
                  <>
                    <DriverTracker orderId={o.source === "api" ? o.id : null} pickup={pickup} dest={dest} />
                    <div style={{ marginTop: "1rem" }}>
                      <OrderChat orderId={o.source === "api" ? o.id : null} role="customer" />
                    </div>
                    <div style={{ marginTop: "1rem" }}>
                      <SosButton orderId={o.source === "api" ? o.id : null} role="customer" />
                    </div>
                  </>
                )}
                {!active && o.source === "local" && o.rawStatus === "Menunggu driver" && (
                  <p className="sheet-hint">{t("dash.act.detail.waitingLocal")}</p>
                )}
                {showRating && (
                  <OrderRating orderId={o.id} onRated={() => markRated(o.id)} />
                )}
                {completed && isRated && (
                  <p style={{ marginTop: "0.75rem" }}>{t("dash.act.detail.rated")}</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
