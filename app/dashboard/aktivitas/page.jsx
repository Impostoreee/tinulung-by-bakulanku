"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { rupiah } from "../../lib/services-public";
import { getSession, getOrders, writeJSON, getBalance, setBalance, addMutation } from "../../lib/dashboard";
import {
  apiFetch, normalizeStatus, statusLabel, isTripActive,
  merchantStageLabel, merchantStatusOf, isMerchantStage,
  formatDateTime, customerHeaders,
} from "../../lib/tinulung-api";
import DriverTracker from "../../components/DriverTracker";
import OrderChat from "../../components/OrderChat";
import PostTripSummary from "../../components/PostTripSummary";
import SosButton from "../../components/SosButton";
import SearchingCountdown from "../../components/SearchingCountdown";
import ServiceIcon, { PastelServiceIcon } from "../../components/ServiceIcon";
import { useLeaveGuard } from "../../lib/leave-guard";
import { useLanguage } from "../../components/LanguageProvider";

// Halaman Aktivitas (rebuild monokrom Andrea 18 Des 2026):
// tab Dalam proses / Riwayat / Terjadwal (dibuka di Dalam proses),
// chip filter layanan + dropdown status (satu baris gulir; sembunyi
// bila tab aktif kosong), baris order polos + tombol "Pesan lagi".
// Baris Transaksi Saldo dihapus 10 Des 2026 (tetap ada di
// /dashboard/dompet). Keadaan kosong Riwayat: ikon garis + "Pakai
// Tinulung, yuk!" + tombol Pesan sekarang (tanpa hero-banner;
// tab lain tetap pesan kosong jujur masing-masing).
// Data order ASLI dari API yang sudah ada
// (GET /api/tinulung/rides/history), fallback data lokal lama seperti
// halaman Pesanan sebelumnya. Detail trip (peta rute + chat + SOS saat
// trip aktif; rating saat COMPLETED) dipertahankan dari halaman lama.
// CATATAN API: riwayat + detail order menyertakan identitas driver
// untuk pelanggan (nama, jenis/merk kendaraan, plat, rating, foto wajah
// yang sudah APPROVED) — tampil di kartu driver detail trip (Andrea
// 11 Des 09:53 WIB). Nomor HP driver TIDAK disertakan; nomor HP pelanggan
// di respons server sudah termasker.
// Batalkan: POST /api/tinulung/orders/[id]/cancel (refund Saldo penuh
// bila sudah dibayar Saldo; untuk pesanan lokal tetap logika lokal lama).
// Alamat pendek untuk kartu alamat di atas peta trip (bagian pertama
// sebelum koma) — supaya muat satu baris seperti contoh Gojek.
function shortAddress(addr) {
  if (!addr) return null;
  const first = String(addr).split(",")[0].trim();
  return first || null;
}

function normalizeOrder(o, source) {
  return {
    id: o.id,
    source,
    name: o.service_type || o.name || "",
    variant: o.variant || "",
    status: normalizeStatus(o.status),
    rawStatus: o.status,
    // Alasan batal dari server (mis. 'NO_DRIVER' = tidak ada driver
    // yang tersedia) — ikut terbawa supaya kartu riwayat bisa
    // menampilkan alasan jujurnya, bukan sekadar "Dibatalkan".
    cancelReason: o.cancel_reason ?? o.cancelReason ?? null,
    jemput: o.pickup_address || o.jemput || "",
    tujuan: o.destination_address || o.tujuan || "",
    stops: Array.isArray(o.stops) ? o.stops : [],
    jemputLat: o.pickup_lat ?? o.jemputLat ?? null,
    jemputLon: o.pickup_lng ?? o.pickup_lon ?? o.jemputLon ?? null,
    tujuanLat: o.destination_lat ?? o.tujuanLat ?? null,
    tujuanLon: o.destination_lng ?? o.destination_lon ?? o.tujuanLon ?? null,
    km: o.distance_km ?? o.km ?? null,
    // Durasi rute dari server (menit) — satu-satunya dasar estimasi
    // waktu di baris order aktif; riwayat tidak membawa lokasi driver.
    durationMin: o.duration_min ?? o.durationMin ?? null,
    total: o.total_fare ?? o.total ?? o.fare?.total ?? null,
    // Biaya jasa aplikasi + tarif perjalanan (rincian biaya layar
    // selesai-trip; total_fare sudah termasuk biaya jasa).
    appFee: o.app_fee ?? null,
    rideFare: o.ride_fare ?? null,
    // Total harga makanan T-Food (0/null untuk non-food) — dasar poin
    // dan rincian biaya selesai-trip (ITEM 13, 11 Des 2026).
    foodTotal: o.food_total ?? null,
    // Promo warung (Batch F Fase 2): total sebelum diskon + diskon
    // warung untuk baris "Diskon warung" di rincian selesai-trip.
    foodTotalBeforeDiscount: o.food_total_before_discount ?? null,
    merchantDiscount: o.merchant_discount_amount ?? 0,
    // Diskon voucher (0 bila tanpa voucher) + tarif sebelum diskon.
    discount: o.discount_amount ?? o.fare?.promo?.discount_amount ?? 0,
    fareBeforeDiscount: o.fare_before_discount ?? o.fare?.promo?.total_before_discount ?? null,
    pay: o.payment_method || o.pay || "",
    // Belanja T-Mart/T-Shop (ITEM 6, 11 Des 2026): perkiraan harga
    // barang (kolom) + harga sebenarnya (fare_snapshot via serializeOrder).
    storeName: o.store_name ?? null,
    shoppingList: o.shopping_list ?? null,
    goodsEstimate: o.goods_estimate ?? null,
    goodsActual: o.goods_actual ?? null,
    catatan: o.note || o.catatan || "",
    at: o.created_at || o.at || null,
    // Order guest + terjadwal (012): nama/HP penumpang + waktu jemput.
    guestName: o.guest_name ?? null,
    guestPhone: o.guest_phone ?? null,
    scheduledAt: o.scheduled_at ?? null,
    driverAssigned: Boolean(o.driver_id),
    driverName: o.driver_name || null,
    driverVehicleType: o.driver_vehicle_type || null,
    driverVehicleBrand: o.driver_vehicle_brand || null,
    driverVehiclePlate: o.driver_vehicle_plate || null,
    driverRatingAvg: o.driver_rating_avg != null ? Number(o.driver_rating_avg) : null,
    driverRatingCount: o.driver_rating_count != null ? Number(o.driver_rating_count) : null,
    driverPhotoUrl: o.driver_photo_url || null,
    version: o.version ?? null,
    // Tahap merchant T-Food (Batch C): order food tetap SEARCHING
    // selama tahap merchant; driver baru dicari setelah READY.
    // Polling riwayat di bawah mengganti order dengan salinan segar,
    // jadi perubahan merchant_status ikut tertangkap tanpa reload.
    merchantStatus: o.merchant_status ?? null,
    merchantPrepMinutes: o.merchant_prep_minutes ?? null,
    merchantRespondDeadline: o.merchant_respond_deadline ?? null,
    merchantRejectReason: o.merchant_reject_reason ?? null,
    foodOrder: o.food_order ?? null,
    // Ulasan warung (Batch F Fase 3): id + nama warung order T-Food.
    merchantId: o.merchant_id ?? null,
    merchantName: o.food_order?.merchant_nama ?? null,
  };
}

// Ubin ikon pastel per order (penyelarasan Figma 11 Des 2026,
// Kelompok D): ikon + tone yang sama persis dengan grid Beranda
// (BerandaHome SERVICE_GRID) — T-Bike motor/blue, T-Car car/sky,
// T-Delivere box/violet, T-Food food/peach, T-Mart store/teal,
// T-Shop bag/pink. Varian truk T-Delivere (Pickup/Van/Engkel/CDD/
// Fuso, nilai variant asli katalog publik) memakai ikon
// truck seperti kartu layanan wizard; "Small Box" tetap box.
// Layanan tidak dikenal: pin/gray (pola "Lainnya" Beranda).
const SERVICE_TILE = {
  "T-Bike": { name: "motor", tone: "blue" },
  "T-Car": { name: "car", tone: "sky" },
  "T-Delivere": { name: "box", tone: "violet" },
  "T-Food": { name: "food", tone: "peach" },
  "T-Mart": { name: "store", tone: "teal" },
  "T-Shop": { name: "bag", tone: "pink" },
};
const TRUCK_VARIANTS = ["Pickup", "Van", "Engkel (CDE)", "CDD", "Fuso"];
function serviceTile(o) {
  const base = SERVICE_TILE[o.name];
  if (!base) return { name: "pin", tone: "gray" };
  if (o.name === "T-Delivere" && TRUCK_VARIANTS.includes(o.variant)) {
    return { name: "truck", tone: "violet" };
  }
  return base;
}

// Kartu driver yang ditugaskan (Andrea 11 Des 09:53 + 09:59 WIB, pola
// layar trip Gojek — identitas tetap biru Tinulung, bukan hijau Gojek):
// foto wajah + nama + rating + jenis/merk kendaraan + plat, supaya
// pelanggan bisa mengenali driver di titik jemput. Foto hanya tampil
// bila dokumen FOTO_WAJAH sudah APPROVED (URL dibatasi sesi di server);
// bila belum ada, tampil avatar inisial. Rating tampil apa adanya —
// belum ada ulasan = "Belum ada rating", bukan angka karangan.
// asSheet: tata letak lembar bawah seperti contoh (plat besar di atas,
// foto kotak kanan, nama + rating di bawah garis) — dipakai saat trip
// aktif, tepat di bawah peta + banner ETA. Tanpa asSheet: kartu biasa
// (foto kiri) untuk riwayat / trip selesai.
const VEHICLE_TYPE_LABEL = {
  MOTOR: "motor",
  MOBIL: "car",
  PICKUP: "truck",
  VAN: "truck",
  BOX: "truck",
  ENGKEL: "truck",
  CDD: "truck",
  FUSO: "truck",
};

function DriverCard({ o, t, asSheet = false, onChat = null, onRequestCall = null, callState = "idle" }) {
  const name = o.driverName || t("dash.act.detail.driverName");
  const typeKey = (o.driverVehicleType || "").toUpperCase();
  const typeLabel =
    typeKey === "MOTOR"
      ? t("dash.act.detail.vehicleMotor")
      : typeKey === "MOBIL"
        ? t("dash.act.detail.vehicleCar")
        : typeKey || "";
  const pillLabel = o.variant === "bike_comfort" ? "Comfort" : typeLabel;
  const vehicleLine = [typeLabel, o.driverVehicleBrand].filter(Boolean).join(" · ");
  const ratingText =
    o.driverRatingAvg != null
      ? `${String(o.driverRatingAvg).replace(".", ",")} ★${o.driverRatingCount > 0 ? ` · ${t("dash.act.detail.reviews").replace("{count}", String(o.driverRatingCount))}` : ""}`
      : t("dash.act.detail.noRating");
  const photoSize = 56;
  const photo = o.driverPhotoUrl ? (
    <Image
      src={o.driverPhotoUrl}
      alt={name}
      width={photoSize}
      height={photoSize}
      style={{ width: photoSize, height: photoSize, borderRadius: asSheet ? 12 : "50%", objectFit: "cover", flexShrink: 0 }}
      unoptimized
    />
  ) : (
    <span
      aria-hidden="true"
      style={{
        width: photoSize,
        height: photoSize,
        borderRadius: asSheet ? 12 : "50%",
        background: "var(--rb-cta, #111111)",
        color: "var(--rb-on-cta, #ffffff)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "1.15rem",
        fontWeight: 700,
        letterSpacing: "-0.01em",
        flexShrink: 0,
      }}
    >
      {name.trim().charAt(0).toUpperCase() || "D"}
    </span>
  );
  if (asSheet) {
    return (
      <div
        style={{
          marginTop: "0.75rem",
          padding: "0.55rem 1rem 1rem",
          boxShadow: "var(--ui-shadow)",
          borderRadius: "16px",
          background: "var(--card)",
        }}
      >
        <div className="ui-handle" aria-hidden="true" style={{ marginBottom: "0.5rem" }} />
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            {o.driverVehiclePlate && (
              <div style={{ fontWeight: 800, fontSize: "0.95rem", letterSpacing: "0.02em" }}>
                {o.driverVehiclePlate}
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.2rem", fontSize: "0.875rem", fontWeight: 600, letterSpacing: "-0.01em", lineHeight: 1.3 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{vehicleLine || typeLabel}</span>
              {pillLabel && (
                <span className="ui-ribbon ui-ribbon--soft" style={{ flexShrink: 0 }}>
                  {pillLabel}
                </span>
              )}
            </div>
          </div>
          {photo}
        </div>
        <div style={{ height: 1, background: "var(--line)", margin: "0.6rem 0" }} />
        <div style={{ fontSize: "0.875rem", fontWeight: 600, letterSpacing: "-0.01em", lineHeight: 1.3, display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {name}
            <span style={{ color: "var(--muted)", marginLeft: "0.5rem" }}>
              ★ {ratingText}
            </span>
          </span>
          {/* Minta driver menelepon (ITEM 1): pelanggan TIDAK melihat
              nomor driver — tombol ini hanya mengirim permintaan ke
              driver; nomor pelangganlah yang dibuka ke driver. */}
          {onRequestCall && (
            <button
              type="button"
              onClick={onRequestCall}
              disabled={callState === "sending" || callState === "sent"}
              aria-label={t("dash.call.request")}
              title={t("dash.call.request")}
              className="btn"
              style={{ marginLeft: "auto", flexShrink: 0, padding: "0.35rem 0.8rem", fontSize: "0.85rem", opacity: callState === "idle" ? undefined : 0.6 }}
            >
              {callState === "sending" ? t("dash.call.sending") : callState === "sent" ? t("dash.call.requested") : t("dash.call.btn")}
            </button>
          )}
          {onChat && (
            <button
              type="button"
              onClick={onChat}
              aria-label={t("dash.act.detail.chatDriver")}
              title={t("dash.act.detail.chatDriver")}
              style={{ marginLeft: onRequestCall ? 0 : "auto", width: 44, height: 44, borderRadius: "50%", border: "none", background: "var(--rb-cta, #111111)", color: "var(--rb-on-cta, #ffffff)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div
      style={{
        display: "flex",
        gap: "0.75rem",
        alignItems: "center",
        marginTop: "0.75rem",
        padding: "1rem",
        boxShadow: "var(--ui-shadow)",
        borderRadius: "16px",
        background: "var(--card)",
      }}
    >
      {photo}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: "0.9375rem", letterSpacing: "-0.01em", lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {name}
        </div>
        <div style={{ fontSize: "0.8125rem", fontWeight: 500, lineHeight: 1.35, color: "var(--muted)", marginTop: "0.15rem" }}>
          {ratingText}
        </div>
        {vehicleLine && (
          <div style={{ fontSize: "0.8125rem", fontWeight: 500, lineHeight: 1.35, marginTop: "0.15rem", display: "flex", alignItems: "center", gap: "0.35rem" }}>
            <ServiceIcon name={VEHICLE_TYPE_LABEL[typeKey] || "motor"} size={16} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{vehicleLine}</span>
          </div>
        )}
        {o.driverVehiclePlate && (
          <div style={{ marginTop: "0.35rem" }}>
            <span
              style={{
                display: "inline-block",
                fontSize: "0.75rem",
                fontWeight: 700,
                letterSpacing: "0.04em",
                padding: "0.2rem 0.5rem",
                borderRadius: "6px",
                background: "var(--surface-muted)",
              }}
            >
              {o.driverVehiclePlate}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// Pemetaan status order ke tab (pola Gojek).
const TAB_STATUSES = {
  history: ["COMPLETED", "CANCELLED"],
  active: ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"],
  scheduled: ["SCHEDULED"],
};
// Urutan rebuild monokrom (Andrea 18 Des 2026): Berlangsung dulu,
// lalu Riwayat, Terjadwal — halaman dibuka di Berlangsung.
const TABS = [
  { id: "active", label: "dash.act.tab.active" },
  { id: "history", label: "dash.act.tab.history" },
  { id: "scheduled", label: "dash.act.tab.scheduled" },
];
// Pilihan dropdown Status per tab (label dari statusLabel API).
const TAB_STATUS_OPTIONS = {
  history: ["COMPLETED", "CANCELLED"],
  active: ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"],
  scheduled: ["SCHEDULED"],
};
const SERVICE_FILTERS = ["Semua", "T-Bike", "T-Car", "T-Delivere", "T-Food", "T-Mart", "T-Shop"]; // "Semua" diterjemahkan di komponen via t("dash.act.filter.all")

// Label status di kartu: COMPLETED memakai "Perjalanan selesai"
// (pola Gojek), sisanya memakai label API (statusLabel).
// Batch C: order food yang masih SEARCHING/SCHEDULED menampilkan
// tahap merchant ("Menunggu warung menerima" / "Warung menyiapkan
// ±X menit" / "Siap — mencari driver") menggantikan "Mencari
// driver"; order CANCELLED karena ditolak/kedaluwarsa merchant
// menampilkan alasan sopannya.
// Layanan antar (bukan penumpang): pelaku di jalan adalah kurir,
// jadi label statusnya tidak boleh berbunyi "driver/perjalanan".
const DELIVERY_SERVICES = ["T-Delivere", "T-Food", "T-Mart", "T-Shop"];
const DELIVERY_STATUS_LABEL = {
  SEARCHING: { id: "Mencari kurir", en: "Finding a courier" },
  ASSIGNED: { id: "Kurir ditemukan", en: "Courier found" },
  ARRIVED: { id: "Kurir sudah tiba", en: "Courier has arrived" },
  IN_TRIP: { id: "Dalam pengantaran", en: "On its way to you" },
  COMPLETED: { id: "Selesai", en: "Completed" },
};

function activityStatusLabel(o, t, lang) {
  const status = typeof o === "string" ? o : o?.status;
  const service = o && typeof o === "object" ? o.name : null;
  const isDelivery = DELIVERY_SERVICES.includes(service);
  // Selesai: penumpang "Perjalanan selesai", antar cukup "Selesai"
  // — tidak pernah label perjalanan/driver yang masih berjalan.
  if (status === "COMPLETED") {
    return isDelivery ? statusLabel(status, lang) : t("dash.act.status.completed");
  }
  if (o && typeof o === "object") {
    // Batal karena tidak ada driver: pita status kartu menampilkan
    // alasannya langsung, pola yang sama dengan REJECTED/EXPIRED
    // merchant di bawah.
    if (status === "CANCELLED" && o.cancelReason === "NO_DRIVER") {
      return t("dash.act.noDriver.title");
    }
    const ms = merchantStatusOf(o);
    if (
      ms &&
      ((status === "SEARCHING" || status === "SCHEDULED") ||
        (status === "CANCELLED" && (ms === "REJECTED" || ms === "EXPIRED")))
    ) {
      // READY T-Food: yang dicari kurir, bukan "driver".
      if (ms === "READY" && status !== "CANCELLED") {
        return lang === "en" ? "Ready — finding a courier" : "Siap — mencari kurir";
      }
      const label = merchantStageLabel(o, lang);
      if (label) return label;
    }
  }
  if (isDelivery && DELIVERY_STATUS_LABEL[status]) {
    return DELIVERY_STATUS_LABEL[status][lang === "en" ? "en" : "id"];
  }
  return statusLabel(status, lang);
}

// Estimasi waktu order AKTIF dari durasi rute server (duration_min):
// "±25 menit" / "±1 jam 20 menit". Bukan sisa-waktu karangan —
// sisa tiba dari lokasi driver live ada di peta detail (DriverTracker).
// Null bila durasi tidak ada/tidak masuk akal; pemanggil hanya
// menampilkan untuk status aktif sehingga hilang saat selesai/batal.
function activeEtaLabel(o, lang) {
  const min = Number(o?.durationMin);
  if (!Number.isFinite(min) || min <= 0) return null;
  const total = Math.round(min);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const dur = h > 0
    ? (lang === "en" ? `${h} hr${m ? ` ${m} min` : ""}` : `${h} jam${m ? ` ${m} menit` : ""}`)
    : (lang === "en" ? `${total} min` : `${total} menit`);
  return lang === "en" ? `Trip estimate ±${dur}` : `Estimasi perjalanan ±${dur}`;
}

// Ringkasan item makanan "2× Nasi Ayam, 1× Es Teh" dari
// food_order.items (bentuk item: { nama, qty } — nama/qty dibaca
// defensif). Kosong bila tidak ada item yang bisa dibaca.
function foodItemsSummary(foodOrder) {
  const items = Array.isArray(foodOrder?.items) ? foodOrder.items : [];
  return items
    .map((it) => {
      const nama = it?.nama || it?.name || "";
      if (!nama) return null;
      const qty = Number(it?.qty ?? it?.quantity ?? 1);
      return `${Number.isFinite(qty) && qty > 0 ? Math.round(qty) : 1}× ${nama}`;
    })
    .filter(Boolean)
    .join(", ");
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

// "Pesan lagi": /pesan-cepat dengan layanan + rute + STOP yang SAMA
// terisi otomatis (prefill lewat query param — lihat
// pesan-cepat/page.jsx). Hanya bila layanan bisa dipetakan DAN kedua
// titik punya koordinat; bila tidak, tombol tidak tampil (bukan tautan
// rusak). Stop lama ikut sebagai ?stop_0=&stop_0_lat=&stop_0_lng= ...
// (maks 5, hanya yang alamat + koordinatnya lengkap).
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
  const stops = Array.isArray(o.stops) ? o.stops : [];
  let n = 0;
  for (const st of stops) {
    if (n >= 5) break;
    const label = typeof st?.address === "string" ? st.address.trim() : "";
    const lat = Number(st?.lat);
    const lng = Number(st?.lng);
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    q.set(`stop_${n}`, label);
    q.set(`stop_${n}_lat`, String(lat));
    q.set(`stop_${n}_lng`, String(lng));
    n += 1;
  }
  return `/pesan-cepat?${q.toString()}`;
}

// Paging riwayat (ITEM 14, 11 Des 2026): 20 order per halaman lewat
// ?page=&limit= di GET /rides/history (respons menyertakan pagination
// { page, limit, total, total_pages }); habis saat page >= total_pages.
// Urutan server terbaru dulu + tiebreaker id, dan penggabungan di
// klien selalu membuang id yang sudah ada — tidak ada duplikat antar
// halaman maupun sesudah polling menyegarkan halaman pertama.
const PAGE_SIZE = 20;

function pageHasMore(data, list, page) {
  const p = data?.pagination;
  if (p && Number.isFinite(Number(p.total_pages))) return page < Number(p.total_pages);
  return list.length >= PAGE_SIZE;
}

function appendUnique(prev, incoming) {
  const seen = new Set(prev.map((o) => o.id));
  return [...prev, ...incoming.filter((o) => !seen.has(o.id))];
}

const EMPTY_TEXT = {
  history: "dash.act.empty.history",
  active: "dash.act.empty.active",
  scheduled: "dash.act.empty.scheduled",
};

export default function DashboardAktivitas() {
  const { lang, t } = useLanguage();
  const router = useRouter();
  const [orders, setOrders] = useState([]);
  const [fromApi, setFromApi] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  // Minta driver menelepon (ITEM 1): orderId -> "sending" | "sent".
  const [callReq, setCallReq] = useState({});
  // Konfirmasi batalkan order (temuan 29): tombol Batalkan hanya
  // membuka dialog ini — pembatalan baru jalan setelah ketukan
  // kedua yang jelas, termasuk saat driver sudah tiba (ARRIVED).
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  // Bagi lokasi perjalanan (ITEM 7): orderId -> { shared, url, expires_at, busy, copied }.
  // url hanya ada sesaat setelah tautan dibuat (token mentah tidak
  // tersimpan di server, jadi GET status tidak bisa mengembalikannya).
  const [shareMap, setShareMap] = useState({});
  const [openId, setOpenId] = useState(null);
  const [ratedIds, setRatedIds] = useState(new Set());
  // Detail rating yang sudah dikirim pelanggan (bintang + tip) — dipakai
  // layar selesai-trip untuk menampilkan rincian biaya beserta tip.
  const [ratedDetails, setRatedDetails] = useState({});
  // Ulasan warung per order T-Food (Batch F Fase 3): orderId -> ulasan.
  const [merchantReviews, setMerchantReviews] = useState({});
  // Sekali jalan: setelah kembali dari bayar tip QRIS (?tip=TIP-...),
  // buka otomatis detail order yang tip-nya baru dibayar (11 Des 2026).
  const [tipAutoOpened, setTipAutoOpened] = useState(false);
  // Deep-link dari inbox Chat (?order=<id>, ITEM 2 chat inbox 11 Des
  // 2026): buka otomatis detail order itu dan gulir ke chatnya.
  const [orderAutoOpened, setOrderAutoOpened] = useState(false);
  // Paging (ITEM 14): halaman terakhir yang termuat + masih ada
  // halaman berikutnya. Ref dipakai logika async (muat lagi, polling,
  // deep-link) supaya tidak membaca state basi; state hasMore hanya
  // untuk render tombol.
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const pageRef = useRef(0);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const ordersRef = useRef([]);
  const deepLinkStartedRef = useRef(false);
  useEffect(() => { ordersRef.current = orders; }, [orders]);

  function applyPaging(page, more) {
    pageRef.current = page;
    hasMoreRef.current = more;
    setHasMore(more);
  }

  // Muat halaman berikutnya dan tempel di bawah (tanpa duplikat).
  // Mengembalikan daftar halaman itu, atau null bila gagal / habis /
  // sedang memuat — deep-link memakainya untuk mencari order tujuan.
  async function loadMoreOrders() {
    if (loadingMoreRef.current || !hasMoreRef.current) return null;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(false);
    const next = pageRef.current + 1;
    const r = await apiFetch(`/rides/history?page=${next}&limit=${PAGE_SIZE}`, {
      headers: customerHeaders(),
    });
    loadingMoreRef.current = false;
    setLoadingMore(false);
    if (!r.ok) {
      setLoadMoreError(true);
      return null;
    }
    const raw = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
    const list = raw.map((o) => normalizeOrder(o, "api"));
    applyPaging(next, pageHasMore(r.data, list, next));
    setOrders((prev) => appendUnique(prev, list));
    return list;
  }

  useEffect(() => {
    if (tipAutoOpened || orders.length === 0) return;
    let tipParam = "";
    try {
      tipParam = new URLSearchParams(window.location.search).get("tip") || "";
    } catch {
      tipParam = "";
    }
    if (!tipParam.startsWith("TIP-")) return;
    setTipAutoOpened(true);
    (async () => {
      let targetId = null;
      // 1) Cocokkan langsung lewat invoice tip (milik pemanggil).
      try {
        const r = await apiFetch(
          `/gateway-tips/by-merchant?merchant_order_id=${encodeURIComponent(tipParam)}`,
          { headers: customerHeaders() },
        );
        if (r.ok && r.data?.order_id) targetId = r.data.order_id;
      } catch {
        // Lanjut ke fallback di bawah.
      }
      // 2) Fallback: order COMPLETED terbaru yang punya tip QRIS pending
      // (maks 5 dicek, dari yang terbaru) — bila invoice tidak bisa
      // dicocokkan dengan andal.
      if (!targetId) {
        const completed = orders
          .filter((o) => o.source === "api" && o.status === "COMPLETED")
          .slice(0, 5);
        for (const o of completed) {
          try {
            const r = await apiFetch(`/ratings?order_id=${encodeURIComponent(o.id)}`, {
              headers: customerHeaders(),
            });
            const mine = (r.ok ? r.data?.ratings || [] : []).find(
              (x) => (x.reviewer_role || "").toUpperCase() === "CUSTOMER",
            );
            if (mine && mine.tip_method === "QRIS" && mine.tip_paid === false) {
              targetId = o.id;
              break;
            }
          } catch {
            // Coba order berikutnya.
          }
        }
      }
      const target = orders.find((o) => o.id === targetId);
      if (target) {
        setOpenId(target.id);
        checkRated(target);
      }
      // Bersihkan ?tip= supaya refresh tidak membuka ulang.
      try {
        router.replace("/dashboard/aktivitas");
      } catch {
        // Abaikan.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, tipAutoOpened, router]);

  // Deep-link dari inbox Chat (?order=<id>, ITEM 2 chat inbox 11 Des
  // 2026 — pola yang sama dengan ?tip= di atas): buka detail order
  // itu, lalu gulir ke chatnya (OrderChat; untuk order selesai/batal
  // tampil sebagai riwayat baca-saja, lihat blok di bawah). Param
  // dibersihkan supaya refresh tidak membuka ulang.
  // ITEM 14: order tujuan bisa belum termuat (di halaman riwayat yang
  // lebih lama) — muat halaman berikutnya satu per satu sampai ketemu
  // atau habis; bila tetap tidak ada di riwayat, ambil detailnya
  // langsung (GET /orders/[id], anti-IDOR di server: hanya pemilik).
  // Bila server pun menolak/tidak menemukan, tampilkan pesan jujur —
  // bukan diam. Tab + filter disesuaikan dengan status order tujuan
  // supaya kartunya benar-benar tampil (order aktif ada di tab
  // "Dalam proses", bukan tab awal "Riwayat").
  useEffect(() => {
    if (orderAutoOpened || loading || deepLinkStartedRef.current) return;
    let orderParam = "";
    try {
      orderParam = new URLSearchParams(window.location.search).get("order") || "";
    } catch {
      orderParam = "";
    }
    if (!orderParam) return;
    deepLinkStartedRef.current = true;
    (async () => {
      let target = ordersRef.current.find((o) => o.id === orderParam) || null;
      while (!target && hasMoreRef.current) {
        const list = await loadMoreOrders();
        if (!list) break;
        target = list.find((o) => o.id === orderParam) || null;
      }
      if (!target && fromApi) {
        const r = await apiFetch(`/orders/${encodeURIComponent(orderParam)}`, {
          headers: customerHeaders(),
        });
        if (r.ok && r.data?.order) {
          target = normalizeOrder(r.data.order, "api");
          const found = target;
          setOrders((prev) => appendUnique(prev, [found]));
        }
      }
      setOrderAutoOpened(true);
      if (target) {
        const tabId =
          Object.keys(TAB_STATUSES).find((k) => TAB_STATUSES[k].includes(target.status)) || "history";
        setTab(tabId);
        setServiceFilter("Semua");
        setStatusFilter("all");
        setOpenId(target.id);
        checkRated(target);
        setTimeout(() => {
          document.getElementById(`chat-${target.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 300);
      } else {
        setMsg(t("dash.act.orderNotFound"));
      }
      try {
        router.replace("/dashboard/aktivitas");
      } catch {
        // Abaikan.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, fromApi, orderAutoOpened, router]);
  const [tab, setTab] = useState("active");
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
    apiFetch(`/rides/history?page=1&limit=${PAGE_SIZE}`, { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setLoading(false);
      if (r.ok) {
        const raw = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
        const list = raw.map((o) => normalizeOrder(o, "api"));
        setOrders(list);
        applyPaging(1, pageHasMore(r.data, list, 1));
        setFromApi(true);
        return;
      }
      // Fallback: data lokal lama (tanpa paging server).
      setOrders(getOrders().map((o) => normalizeOrder(o, "local")));
      applyPaging(0, false);
      setFromApi(false);
    });
    return () => { cancelled = true; };
  }, [router]);

  // Status order diperbarui live (perbaikan inspeksi 11 Des 2026):
  // selama ada order aktif/terjadwal, riwayat dimuat ulang berkala
  // supaya banner ETA, headline, dan tab kartu mengikuti status
  // sebenarnya (driver ditemukan / tiba / trip selesai) tanpa reload
  // manual. Berhenti sendiri bila tidak ada order aktif/terjadwal.
  // Temuan 16: polling menyegarkan SEMUA order aktif/terjadwal yang
  // tampil — bukan hanya halaman pertama. Order aktif dari "Muat
  // lagi"/deep-link yang tidak ada di halaman pertama diambil
  // detailnya satu per satu (GET /orders/[id]); item riwayat lain
  // yang sudah dimuat dipertahankan di bawah halaman pertama segar,
  // tanpa duplikat. Begitu order aktif terakhir selesai/batal,
  // hasActiveOrder false dan interval berhenti sendiri.
  const hasActiveOrder = orders.some((o) =>
    ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP", "SCHEDULED"].includes(o.status),
  );
  const pollRunningRef = useRef(false);
  useEffect(() => {
    if (!hasActiveOrder || !fromApi) return undefined;
    let cancelled = false;
    // Polling jeda saat tab tersembunyi (performa 12 Des 2026):
    // interval aktif tetap 10 detik, tapi tidak mengambil data
    // selama document.hidden; begitu tab terlihat lagi langsung
    // disegarkan sekali.
    const poll = async () => {
      if (document.hidden || pollRunningRef.current) return;
      pollRunningRef.current = true;
      try {
        const r = await apiFetch(`/rides/history?page=1&limit=${PAGE_SIZE}`, {
          headers: customerHeaders(),
        });
        if (cancelled || !r.ok) return;
        const raw = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
        const fresh = raw.map((o) => normalizeOrder(o, "api"));
        const freshIds = new Set(fresh.map((o) => o.id));
        // Order aktif/terjadwal tampil yang tidak ikut halaman pertama.
        const extraActive = ordersRef.current.filter(
          (o) =>
            o.source === "api" &&
            !freshIds.has(o.id) &&
            ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP", "SCHEDULED"].includes(o.status),
        );
        const refreshed = new Map();
        await Promise.all(
          extraActive.map(async (o) => {
            const d = await apiFetch(`/orders/${encodeURIComponent(o.id)}`, {
              headers: customerHeaders(),
            });
            if (d.ok && d.data?.order) {
              refreshed.set(o.id, normalizeOrder(d.data.order, "api"));
            }
          }),
        );
        if (cancelled) return;
        setOrders((prev) => [
          ...fresh,
          ...prev
            .filter((o) => !freshIds.has(o.id))
            .map((o) => refreshed.get(o.id) || o),
        ]);
        // Total bisa bertambah (order baru): hitung ulang sisa halaman
        // dari posisi halaman yang sudah termuat.
        const totalPages = Number(r.data?.pagination?.total_pages);
        if (Number.isFinite(totalPages) && pageRef.current >= 1) {
          applyPaging(pageRef.current, pageRef.current < totalPages);
        }
      } finally {
        pollRunningRef.current = false;
      }
    };
    const timer = setInterval(poll, 10000);
    const onVisible = () => { if (!document.hidden) poll(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasActiveOrder, fromApi]);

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
    if (o.source !== "api" || o.status !== "COMPLETED") return;
    if (!ratedIds.has(o.id)) {
      const r = await apiFetch(`/ratings?order_id=${encodeURIComponent(o.id)}`, { headers: customerHeaders() });
      if (r.ok) {
        const list = r.data?.ratings || [];
        const mine = list.find((x) => (x.reviewer_role || "").toUpperCase() === "CUSTOMER");
        if (mine) {
          setRatedIds((s) => new Set(s).add(o.id));
          setRatedDetails((s) => ({ ...s, [o.id]: mine }));
        }
      }
    }
    // Ulasan warung T-Food (Fase 3) dicek terpisah dari rating driver.
    if ((o.merchantId || o.merchantName) && !merchantReviews[o.id]) {
      const r = await apiFetch(`/food/reviews?order_id=${encodeURIComponent(o.id)}`, { headers: customerHeaders() });
      if (r.ok && r.data?.review) {
        setMerchantReviews((s) => ({ ...s, [o.id]: r.data.review }));
      }
    }
  }

  function toggleOpen(o) {
    const next = openId === o.id ? null : o.id;
    setOpenId(next);
    if (next) {
      checkRated(o);
      loadShareStatus(o);
    }
  }

  // Bagi lokasi perjalanan (ITEM 7): GET /orders/[id]/share — status
  // berbagi order sendiri. Hanya trip aktif API; tautan mentah tidak
  // bisa dipulihkan dari server (hanya hash yang tersimpan).
  async function loadShareStatus(o) {
    if (o.source !== "api" || !isTripActive(o.status) || shareMap[o.id]) return;
    const r = await apiFetch(`/orders/${o.id}/share`, {
      headers: customerHeaders(),
    });
    if (r.ok) {
      setShareMap((m) => ({
        ...m,
        [o.id]: { shared: Boolean(r.data?.shared), url: null, expires_at: r.data?.expires_at ?? null, busy: false, copied: false },
      }));
    }
  }

  // Buat tautan /lacak/<token> — POST /orders/[id]/share. Token mentah
  // hanya ada di respons ini: tampilkan sekali untuk disalin.
  async function createShare(o) {
    if (o.source !== "api" || shareMap[o.id]?.busy) return;
    setShareMap((m) => ({ ...m, [o.id]: { ...(m[o.id] || { shared: false }), busy: true, copied: false } }));
    const r = await apiFetch(`/orders/${o.id}/share`, {
      method: "POST",
      headers: customerHeaders(),
      body: {},
    });
    if (r.ok && r.data?.url) {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      setShareMap((m) => ({
        ...m,
        [o.id]: { shared: true, url: `${origin}${r.data.url}`, expires_at: r.data?.expires_at ?? null, busy: false, copied: false },
      }));
    } else {
      setShareMap((m) => ({ ...m, [o.id]: { ...(m[o.id] || { shared: false }), busy: false, copied: false } }));
      setMsg(r.error === "unavailable" ? t("dash.share.unavailable") : t("dash.share.failed"));
    }
  }

  // Cabut tautan aktif — DELETE /orders/[id]/share (idempotent).
  async function revokeShare(o) {
    if (o.source !== "api" || shareMap[o.id]?.busy) return;
    setShareMap((m) => ({ ...m, [o.id]: { ...(m[o.id] || { shared: false }), busy: true, copied: false } }));
    const r = await apiFetch(`/orders/${o.id}/share`, {
      method: "DELETE",
      headers: customerHeaders(),
    });
    if (r.ok) {
      setShareMap((m) => ({ ...m, [o.id]: { shared: false, url: null, expires_at: null, busy: false, copied: false } }));
      setMsg(t("dash.share.stopped"));
    } else {
      setShareMap((m) => ({ ...m, [o.id]: { ...(m[o.id] || { shared: false }), busy: false, copied: false } }));
      setMsg(r.error === "unavailable" ? t("dash.share.unavailable") : t("dash.share.stopFailed"));
    }
  }

  async function copyShareLink(o) {
    const url = shareMap[o.id]?.url;
    if (!url) return;
    let done = false;
    try {
      await navigator.clipboard.writeText(url);
      done = true;
    } catch {
      done = false;
    }
    if (!done) {
      try {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        done = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        done = false;
      }
    }
    if (done) {
      setShareMap((m) => ({ ...m, [o.id]: { ...m[o.id], copied: true } }));
      setMsg(t("dash.share.copied"));
    } else {
      setMsg(t("dash.share.copyFailed"));
    }
  }

  // Semua tombol Batalkan lewat sini: buka konfirmasi dulu.
  function requestCancel(o) {
    setCancelTarget(o);
  }

  // Escape menutup dialog konfirmasi tanpa membatalkan apa pun.
  useEffect(() => {
    if (!cancelTarget) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !cancelling) setCancelTarget(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancelTarget, cancelling]);

  async function confirmCancel() {
    const o = cancelTarget;
    if (!o || cancelling) return;
    setCancelling(true);
    try {
      await cancel(o);
    } finally {
      setCancelling(false);
      setCancelTarget(null);
    }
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

  // Minta driver menelepon (ITEM 1): POST /orders/[id]/request-call.
  // Hanya order API + trip aktif; nomor driver TIDAK PERNAH tampil di
  // sini — server hanya meneruskan permintaan ke driver.
  async function requestCall(o) {
    if (o.source !== "api" || callReq[o.id]) return;
    setCallReq((m) => ({ ...m, [o.id]: "sending" }));
    const r = await apiFetch(`/orders/${o.id}/request-call`, {
      method: "POST",
      headers: customerHeaders(),
      body: {},
    });
    if (r.ok) {
      setCallReq((m) => ({ ...m, [o.id]: "sent" }));
      setMsg(t("dash.call.sent"));
    } else {
      setCallReq((m) => {
        const n = { ...m };
        delete n[o.id];
        return n;
      });
      setMsg(
        r.error === "unavailable"
          ? t("dash.call.unavailable")
          : t("dash.call.failed"),
      );
    }
  }

  function markRated(id, rating) {
    setRatedIds((s) => new Set(s).add(id));
    if (rating) setRatedDetails((s) => ({ ...s, [id]: rating }));
  }

  return (
    <div className="act-page">
      <div className="act-head">
        <Link href="/beranda" className="act-back" aria-label={t("dash.common.backToHome")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="act-title ui-screen-title">{t("dash.act.title")}</h1>
        <Link href="/tanya-jawab" className="act-help">
          <ServiceIcon name="help" size={18} /> {t("dash.common.help")}
        </Link>
      </div>

      {/* Tab Riwayat / Dalam proses / Terjadwal: segmented control
          pola referensi (ui-seg); logika tab/filter tidak berubah. */}
      <div className="ui-seg act-seg" role="tablist" aria-label={t("dash.act.filter.category")}>
        {TABS.map((tb) => (
          <button
            key={tb.id}
            type="button"
            role="tab"
            aria-selected={tab === tb.id}
            className={tab === tb.id ? "ui-seg-on" : ""}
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
              className={`ui-chip${serviceFilter === s ? " ui-chip--on" : ""}`}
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

      {msg && <p className="ui-card act-msg" role="status">{msg}</p>}
      {loading && <div className="ui-card act-state"><p className="ui-meta">{t("dash.act.loading")}</p></div>}
      {/* Keadaan kosong hanya bila riwayat sudah habis dimuat — bila
          masih ada halaman berikutnya, order tab ini bisa ada di
          halaman yang lebih lama (ITEM 14), jadi jangan klaim kosong. */}
      {!loading && visibleOrders.length === 0 && hasMore ? (
        <div className="ui-card act-state"><p className="ui-meta">{t("dash.act.emptyMore")}</p></div>
      ) : !loading && visibleOrders.length === 0 && tab === "history" && tabOrders.length === 0 ? (
        <div className="ui-card act-empty-card">
          <span className="act-empty-icon" aria-hidden="true">
            <ServiceIcon name="activity" size={34} />
          </span>
          <p className="act-empty-title">{t("dash.act.emptyHero.title")}</p>
          <p className="act-empty-sub">{t("dash.act.emptyHero.sub")}</p>
          <Link className="btn" href="/pesan-cepat">{t("dash.act.orderNow")}</Link>
        </div>
      ) : !loading && visibleOrders.length === 0 ? (
        <div className="ui-card act-state">
          <p className="ui-meta">{t(EMPTY_TEXT[tab])}</p>
          <Link className="btn" href="/pesan-cepat">{t("dash.act.orderNow")}</Link>
        </div>
      ) : null}
      {!loading && orders.length > 0 && !fromApi && (
        <p className="sheet-hint">{t("dash.act.localHistory")}</p>
      )}
      {visibleOrders.length > 0 && (
      <div className="ui-card ui-card--flush act-list">
      {visibleOrders.map((o) => {
        const open = openId === o.id;
        const active = isTripActive(o.status);
        const completed = o.status === "COMPLETED";
        // Keputusan Andrea 12 Des 2026: sesudah warung menerima
        // (ACCEPTED/PREPARING/READY) pelanggan tidak bisa batal
        // sendiri — tombol hilang, catatan hubungi CS tampil
        // (server menegakkan hal yang sama).
        const merchantAccepted = ["ACCEPTED", "PREPARING", "READY"].includes(o.merchantStatus);
        const cancellable = !merchantAccepted && (o.status === "SCHEDULED" || o.status === "SEARCHING" || o.status === "ASSIGNED" || o.status === "ARRIVED" || o.rawStatus === "Menunggu driver");
        const pickup = o.jemputLat != null && o.jemputLon != null ? { lat: o.jemputLat, lon: o.jemputLon, label: o.jemput } : null;
        const dest = o.tujuanLat != null && o.tujuanLon != null ? { lat: o.tujuanLat, lon: o.tujuanLon, label: o.tujuan } : null;
        const againHref = reorderHref(o);
        return (
          <div className={`act-order${open || active ? " act-order--tint" : ""}`} key={o.id}>
            {/* Baris order pola referensi: ubin pastel kiri, judul
                layanan + rute/waktu, kanan harga + pita status. */}
            <div className="ui-row act-row">
              <PastelServiceIcon {...serviceTile(o)} size={24} />
              <div className="ui-row-main">
                <span className="ui-row-title">{o.name ? `${o.name}${o.variant ? ` · ${o.variant}` : ""}` : o.tujuan}</span>
                {o.jemput && o.tujuan ? (
                  <span className="ui-row-sub">{o.jemput} → {o.tujuan}</span>
                ) : o.tujuan ? (
                  <span className="ui-row-sub">{o.tujuan}</span>
                ) : null}
                {o.stops && o.stops.length > 0 && (
                  <span className="ui-row-sub">
                    {o.stops.map((st, i) => `${t("order.stopLabel").replace("{n}", String(i + 1))}: ${st.address || "—"}`).join(" · ")}
                  </span>
                )}
                <span className="ui-row-sub">{formatActivityDate(o.at, lang)}</span>
                {active && activeEtaLabel(o, lang) && (
                  <span className="ui-row-sub">{activeEtaLabel(o, lang)}</span>
                )}
              </div>
              <div className="ui-row-right act-row-right">
                <span className="ui-row-value">{o.total != null ? rupiah(o.total) : "—"}</span>
                <span className={`ui-ribbon act-status-ribbon${active ? "" : o.status === "CANCELLED" ? " act-ribbon--grey" : " ui-ribbon--soft"}`}>
                  {completed && <ServiceIcon name="check" size={14} />}
                  {activityStatusLabel(o, t, lang)}
                </span>
              </div>
            </div>
            <div className="act-actions">
              {againHref && (
                <Link className="act-action act-action--primary" href={againHref}>{t("dash.act.bookAgain")}</Link>
              )}
              <button type="button" className="act-action" aria-expanded={open} onClick={() => toggleOpen(o)}>
                {open ? t("dash.act.closeDetail") : t("dash.act.viewDetail")}
              </button>
              {/* Saat detail order SEARCHING terbuka, tombol Batalkan
                  ada di sheet Mencari driver — jangan dobel. */}
              {cancellable && !(open && o.status === "SEARCHING" && !isMerchantStage(o)) && (
                <button type="button" className="act-action act-action--danger" onClick={() => requestCancel(o)}>{t("dash.act.cancelOrder")}</button>
              )}
              {merchantAccepted && ["SCHEDULED", "SEARCHING", "ASSIGNED", "ARRIVED"].includes(o.status) && (
                <span className="act-cancel-cs-note" role="note">{t("dash.act.cancelMerchantAccepted")}</span>
              )}
            </div>
            {open && (
              <div className="act-detail">
                <div className="ui-card ui-card--flat ui-card--flush act-meta-card">
                  <div className="ui-list">
                    <div className="ui-row ui-row--no-tile act-meta-row">
                      <span className="ui-row-main"><span className="ui-row-title">{t("dash.act.detail.ordered")}{formatDateTime(o.at, lang)}</span></span>
                    </div>
                    {o.status === "SCHEDULED" && o.scheduledAt && (
                      <div className="ui-row ui-row--no-tile act-meta-row">
                        <span className="ui-row-main"><span className="ui-row-title">{t("dash.act.detail.scheduled")}{formatDateTime(o.scheduledAt, lang)}</span></span>
                      </div>
                    )}
                    {o.guestName && (
                      <div className="ui-row ui-row--no-tile act-meta-row">
                        <span className="ui-row-main"><span className="ui-row-title">{t("dash.act.detail.for")}{o.guestName}{o.guestPhone ? ` · ${o.guestPhone}` : ""}</span></span>
                      </div>
                    )}
                    {o.km != null && (
                      <div className="ui-row ui-row--no-tile act-meta-row">
                        <span className="ui-row-main"><span className="ui-row-title">{t("dash.act.detail.distance").replace("{km}", String(o.km).replace(".", ",")).replace("{pay}", o.pay || "—")}</span></span>
                      </div>
                    )}
                    {o.catatan && (
                      <div className="ui-row ui-row--no-tile act-meta-row">
                        <span className="ui-row-main"><span className="ui-row-title">{t("dash.act.detail.note")}{o.catatan}</span></span>
                      </div>
                    )}
                  </div>
                </div>
                {/* Tagihan barang T-Mart/T-Shop (ITEM 6, 11 Des 2026):
                    perkiraan yang ditahan + harga sebenarnya dari driver
                    + kembalian/selisih. Tampil untuk order belanja yang
                    punya perkiraan/harga (bukan order batal — refund
                    batal sudah dijelaskan di catatan pembatalan).
                    Tunai/QRIS tetap tunai ke driver. */}
                {(o.name === "T-Mart" || o.name === "T-Shop") && o.status !== "CANCELLED" && (o.goodsEstimate != null || o.goodsActual != null) && (
                  <div className="ui-card ui-card--flat act-flat">
                    <p className="act-flat-title">{t("dash.goods.title")}</p>
                    <div className="ui-list">
                      {o.goodsEstimate != null && (
                        <div className="ui-row ui-row--no-tile act-price-row">
                          <span className="ui-row-main"><span className="ui-row-title">{o.pay === "Saldo" ? t("dash.goods.estimate") : t("dash.goods.estimateCash")}</span></span>
                          <span className="ui-row-value">{rupiah(o.goodsEstimate)}</span>
                        </div>
                      )}
                      {o.goodsActual != null ? (
                        <div className="ui-row ui-row--no-tile act-price-row">
                          <span className="ui-row-main"><span className="ui-row-title">{t("dash.goods.actual")}</span></span>
                          <span className="ui-row-value">{rupiah(o.goodsActual)}</span>
                        </div>
                      ) : (
                        o.pay === "Saldo" && (
                          <div className="ui-row ui-row--no-tile act-price-row">
                            <span className="ui-row-main"><span className="ui-row-sub">{t("dash.goods.actualPending")}</span></span>
                          </div>
                        )
                      )}
                    </div>
                    {o.pay === "Saldo" && o.goodsActual != null && o.goodsEstimate != null && o.goodsActual < o.goodsEstimate && (
                      <p className="act-pos">
                        {o.status === "COMPLETED"
                          ? `${t("dash.goods.refund")}: ${rupiah(o.goodsEstimate - o.goodsActual)}`
                          : t("dash.goods.refundPending").replace("{amount}", rupiah(o.goodsEstimate - o.goodsActual))}
                      </p>
                    )}
                    {o.pay === "Saldo" && o.goodsActual != null && o.goodsEstimate != null && o.goodsActual > o.goodsEstimate && (
                      <p className="act-warn">
                        {t("dash.goods.excess").replace("{amount}", rupiah(o.goodsActual - o.goodsEstimate))}
                      </p>
                    )}
                    {o.pay !== "Saldo" && (
                      <p className="act-flat-note">{t("dash.goods.cashNote")}</p>
                    )}
                  </div>
                )}
                {/* Tahap merchant T-Food (Batch C): selama PENDING/
                    ACCEPTED/PREPARING driver BELUM dicari, jadi
                    SearchingCountdown diganti tahap warung; countdown
                    baru tampil saat READY (atau order non-food).
                    REJECTED/EXPIRED pada order CANCELLED: alasan
                    sopan + catatan saldo/voucher kembali bila
                    relevan — Tunai tidak dijanjikan refund. */}
                {(() => {
                  const ms = merchantStatusOf(o);
                  if (!ms) return null;
                  const inStage =
                    (o.status === "SEARCHING" || o.status === "SCHEDULED") &&
                    (isMerchantStage(o) || ms === "READY");
                  const rejected =
                    o.status === "CANCELLED" && (ms === "REJECTED" || ms === "EXPIRED");
                  if (!inStage && !rejected) return null;
                  const itemsText = foodItemsSummary(o.foodOrder);
                  const hint = rejected
                    ? null
                    : ms === "PENDING"
                      ? t("dash.act.merchant.pendingHint")
                      : ms === "READY"
                        ? t("dash.act.merchant.readyHint")
                        : t("dash.act.merchant.preparingHint");
                  return (
                    <div className="ui-card ui-card--flat act-flat">
                      <p className="act-flat-title">
                        {merchantStageLabel(o, lang)}
                        {o.foodOrder?.merchant_nama
                          ? ` ${t("dash.act.merchant.at").replace("{merchant}", o.foodOrder.merchant_nama)}`
                          : ""}
                      </p>
                      {itemsText && (
                        <p>
                          {t("dash.act.merchant.items").replace("{items}", itemsText)}
                        </p>
                      )}
                      {o.foodOrder?.note && (
                        <p>
                          {t("dash.act.merchant.note").replace("{note}", o.foodOrder.note)}
                        </p>
                      )}
                      {hint && (
                        <p className="act-flat-note">{hint}</p>
                      )}
                      {rejected && o.pay === "Saldo" && (
                        <p className="act-pos">{t("dash.act.merchant.refundSaldo")}</p>
                      )}
                      {rejected && Number(o.discount) > 0 && (
                        <p className="act-pos">{t("dash.act.merchant.voucherBack")}</p>
                      )}
                    </div>
                  );
                })()}
                {/* Batal karena tidak ada driver yang tersedia
                    (cancel_reason NO_DRIVER): alasan jujur + catatan
                    saldo kembali bila bayar Saldo — Tunai tidak
                    dijanjikan refund (pola REJECTED/EXPIRED di atas). */}
                {o.status === "CANCELLED" && o.cancelReason === "NO_DRIVER" && (
                  <div className="ui-card ui-card--flat act-flat">
                    <p className="act-flat-title">{t("dash.act.noDriver.title")}</p>
                    {o.pay === "Saldo" && (
                      <p className="act-pos">{t("dash.act.noDriver.refundSaldo")}</p>
                    )}
                  </div>
                )}
                {o.status === "SEARCHING" && !isMerchantStage(o) && (
                  <SearchingCountdown
                    createdAt={o.at}
                    summary={[
                      o.jemput ? { label: t("dash.searching.pickup"), value: o.jemput } : null,
                      o.tujuan ? { label: t("dash.searching.destination"), value: o.tujuan } : null,
                      o.total != null
                        ? { label: t("dash.searching.total"), value: `${rupiah(o.total)}${o.pay ? ` · ${o.pay}` : ""}` }
                        : null,
                    ]}
                    onCancel={() => requestCancel(o)}
                    cancelLabel={t("dash.act.cancelOrder")}
                  />
                )}
                {o.driverAssigned && !active && !completed && (
                  <DriverCard o={o} t={t} />
                )}
                {active && (
                  <>
                    <DriverTracker
                      orderId={o.source === "api" ? o.id : null}
                      pickup={pickup}
                      dest={dest}
                      stops={o.stops}
                      pickupLabel={shortAddress(o.jemput)}
                      destLabel={shortAddress(o.tujuan)}
                      orderStatus={o.rawStatus}
                      onBack={() => setOpenId(null)}
                      onSos={() => document.getElementById(`sos-${o.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                    />
                    {o.driverAssigned && (
                      <DriverCard
                        o={o}
                        t={t}
                        asSheet
                        onChat={() => document.getElementById(`chat-${o.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                        onRequestCall={o.source === "api" ? () => requestCall(o) : null}
                        callState={callReq[o.id] || "idle"}
                      />
                    )}
                    {/* Bagi lokasi perjalanan (ITEM 7): tautan publik
                        /lacak/<token> — penerima melihat posisi driver
                        + status trip tanpa login; tanpa nomor HP, tanpa
                        chat, tanpa tombol telepon. */}
                    {o.source === "api" && (
                      <div className="ui-card ui-card--flat act-flat">
                        <div className="act-flat-title">{t("dash.share.title")}</div>
                        <p className="act-flat-note">
                          {t("dash.share.hint")}
                        </p>
                        {!shareMap[o.id]?.shared && (
                          <button
                            type="button"
                            className="btn"
                            disabled={shareMap[o.id]?.busy}
                            onClick={() => createShare(o)}
                          >
                            {shareMap[o.id]?.busy ? t("dash.share.creating") : t("dash.share.btn")}
                          </button>
                        )}
                        {shareMap[o.id]?.shared && (
                          <>
                            <p>{t("dash.share.active")}</p>
                            {shareMap[o.id]?.url ? (
                              <div className="act-share-row">
                                <input
                                  type="text"
                                  readOnly
                                  className="ui-field act-share-input"
                                  value={shareMap[o.id].url}
                                  aria-label={t("dash.share.btn")}
                                  onFocus={(e) => e.target.select()}
                                />
                                <button type="button" className="btn" onClick={() => copyShareLink(o)}>
                                  {shareMap[o.id]?.copied ? t("dash.share.copied") : t("dash.share.copy")}
                                </button>
                              </div>
                            ) : (
                              <p className="act-flat-note">
                                {t("dash.share.activeNoLink")}
                              </p>
                            )}
                            {shareMap[o.id]?.expires_at && (
                              <p className="act-flat-note">
                                {t("dash.share.expires").replace("{time}", formatDateTime(shareMap[o.id].expires_at, lang))}
                              </p>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ marginTop: "0.6rem" }}
                              disabled={shareMap[o.id]?.busy}
                              onClick={() => revokeShare(o)}
                            >
                              {shareMap[o.id]?.busy ? t("dash.share.stopping") : t("dash.share.stop")}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    <div id={`chat-${o.id}`} style={{ marginTop: "1rem" }}>
                      <OrderChat orderId={o.source === "api" ? o.id : null} role="customer" orderStatus={o.status} serviceType={o.name} merchantStatus={o.merchantStatus} merchantPrepMinutes={o.merchantPrepMinutes} />
                    </div>
                    <div id={`sos-${o.id}`} style={{ marginTop: "1rem" }}>
                      <SosButton orderId={o.source === "api" ? o.id : null} role="customer" />
                    </div>
                  </>
                )}
                {/* Riwayat chat baca-saja untuk order selesai / batal
                    (ITEM 2 chat inbox, 11 Des 2026): GET chat order
                    selesai/batal tetap mengembalikan pesan + chat_closed,
                    jadi percakapan di inbox selalu bisa dibuka dari sini.
                    OrderChat mengunci form saat chat_closed, dan GET-nya
                    menandai pesan driver sebagai sudah dibaca. */}
                {!active && (o.status === "COMPLETED" || o.status === "CANCELLED") && o.source === "api" && (
                  <div id={`chat-${o.id}`} style={{ marginTop: "1rem" }}>
                    <OrderChat orderId={o.id} role="customer" orderStatus={o.status} serviceType={o.name} merchantStatus={o.merchantStatus} merchantPrepMinutes={o.merchantPrepMinutes} />
                  </div>
                )}
                {!active && o.source === "local" && o.rawStatus === "Menunggu driver" && (
                  <p className="sheet-hint">{t("dash.act.detail.waitingLocal")}</p>
                )}
                {completed && (
                  <PostTripSummary
                    order={o}
                    rating={ratedDetails[o.id] || null}
                    onRated={(r) => markRated(o.id, r)}
                    merchantReview={merchantReviews[o.id] || null}
                    onMerchantReviewed={(r) => {
                      if (r) setMerchantReviews((s) => ({ ...s, [o.id]: r }));
                    }}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
      </div>
      )}
      {cancelTarget && (
        <div
          className="act-cancel-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="act-cancel-title"
          onClick={() => { if (!cancelling) setCancelTarget(null); }}
        >
          <div className="ui-card act-cancel-card" onClick={(e) => e.stopPropagation()}>
            <p id="act-cancel-title" className="act-cancel-title">
              {t("dash.act.cancelConfirm.title")}
            </p>
            <p className="act-cancel-text">
              {cancelTarget.status === "ARRIVED"
                ? t("dash.act.cancelConfirm.arrived")
                : t("dash.act.cancelConfirm.text")}
            </p>
            {cancelTarget.pay === "Saldo" && (
              <p className="act-cancel-text act-pos">
                {t("dash.act.cancelConfirm.refundSaldo")}
              </p>
            )}
            {Number(cancelTarget.discount) > 0 && (
              <p className="act-cancel-text act-pos">
                {t("dash.act.cancelConfirm.voucherBack")}
              </p>
            )}
            <div className="act-cancel-actions">
              <button
                type="button"
                className="btn btn-ghost act-cancel-keep"
                disabled={cancelling}
                onClick={() => setCancelTarget(null)}
              >
                {t("dash.act.cancelConfirm.keep")}
              </button>
              <button
                type="button"
                className="act-cancel-yes"
                disabled={cancelling}
                onClick={confirmCancel}
              >
                {cancelling ? t("dash.common.sending") : t("dash.act.cancelConfirm.yes")}
              </button>
            </div>
          </div>
        </div>
      )}
      {fromApi && hasMore && (
        <div className="act-load-wrap">
          <button
            type="button"
            className="ui-chip ui-chip--on act-load-more"
            disabled={loadingMore}
            onClick={() => loadMoreOrders()}
          >
            {loadingMore ? t("dash.common.loadingMore") : t("dash.common.loadMore")}
          </button>
          {loadMoreError && <p className="ui-meta">{t("dash.common.loadMoreFailed")}</p>}
        </div>
      )}
    </div>
  );
}
