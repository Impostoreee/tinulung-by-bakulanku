"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import {
  apiFetch, statusLabel, formatDateTime, maskPhone,
  merchantStageLabel, merchantStatusOf, merchantRejectReasonLabel,
} from "../../lib/tinulung-api";
import { orderNeedsPhotos } from "../../lib/services-public";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — order live + detail + filter riwayat (COMPLETED /
// CANCELLED / ALL) + pencarian server-side (nama pelanggan, HP,
// ID order). GET /api/tinulung/admin/orders (default hanya
// order live: SEARCHING / ASSIGNED / ARRIVED / IN_TRIP).
// Detail: GET /api/tinulung/orders/[id] (admin melihat fare snapshot
// lengkap; halaman ini hanya menampilkan total + jarak, tanpa rincian
// per-km). Nomor HP tampil termasker; pendapatan driver TIDAK
// ditampilkan (tidak ada field itu di serialisasi).
// Driver yang ditugaskan tampil dengan foto + nama lengkap +
// kendaraan (DriverBadge) — di kartu maupun di detail. Fotonya dari
// dokumen FOTO_WAJAH yang sudah disetujui admin; bila belum ada,
// avatar memakai inisial nama.
export default function AdminOrders() {
  return (
    <AdminShell>
      {(pin) => <OrdersBody pin={pin} />}
    </AdminShell>
  );
}

function driverInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}

function DriverBadge({ order }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const name = order.driver_name || "—";
  const vehicle = [order.driver_vehicle_brand, order.driver_vehicle_plate]
    .filter(Boolean)
    .join(" · ");
  return (
    <p className="adm-driver">
      {order.driver_photo_url ? (
        <img className="adm-driver-photo" src={order.driver_photo_url} alt="" />
      ) : (
        <span className="adm-driver-avatar" aria-hidden="true">
          {driverInitials(order.driver_name)}
        </span>
      )}
      <span className="adm-driver-info">
        <span className="adm-driver-label">{t("adm.ord.driver")}</span>
        <strong>{name}</strong>
        {vehicle ? <span className="adm-driver-vehicle"> · {vehicle}</span> : null}
      </span>
    </p>
  );
}

// Status merchant T-Food (Batch C): label tahap + kode status mentah
// supaya admin bisa membedakan PENDING/ACCEPTED/PREPARING/READY/
// REJECTED/EXPIRED; alasan tolak tampil bila ada. Order non-food
// (merchant_status null) tidak menampilkan apa pun.
function MerchantLine({ order, detailed = false }) {
  const { lang } = useLanguage();
  const ms = merchantStatusOf(order);
  if (!ms) return null;
  const stage = merchantStageLabel(order, lang);
  const reason = merchantRejectReasonLabel(order.merchant_reject_reason, lang);
  const food = order.food_order || null;
  const itemsText = (Array.isArray(food?.items) ? food.items : [])
    .map((it) => {
      const nama = it?.nama || it?.name || "";
      if (!nama) return null;
      const qty = Number(it?.qty ?? it?.quantity ?? 1);
      return `${Number.isFinite(qty) && qty > 0 ? Math.round(qty) : 1}× ${nama}`;
    })
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <p style={{ margin: "0.25rem 0" }}>
        <span
          style={{
            display: "inline-block",
            fontSize: "0.8rem",
            fontWeight: 700,
            padding: "0.15rem 0.55rem",
            borderRadius: 999,
            background: ms === "REJECTED" || ms === "EXPIRED" ? "#fee2e2" : ms === "READY" ? "#dcfce7" : "#fef3c7",
            color: ms === "REJECTED" || ms === "EXPIRED" ? "#991b1b" : ms === "READY" ? "#166534" : "#92400e",
          }}
        >
          Merchant: {stage} ({ms})
        </span>
        {food?.merchant_nama ? ` · ${food.merchant_nama}` : ""}
      </p>
      {detailed && (ms === "REJECTED" || ms === "EXPIRED") && (
        <p style={{ margin: "0.25rem 0" }}>
          Alasan tolak merchant: {reason || "—"}
          {order.merchant_reject_reason ? ` (${order.merchant_reject_reason})` : ""}
        </p>
      )}
      {detailed && order.merchant_prep_minutes != null && (
        <p style={{ margin: "0.25rem 0" }}>Estimasi siapkan: ±{order.merchant_prep_minutes} menit</p>
      )}
      {detailed && itemsText && <p style={{ margin: "0.25rem 0" }}>Item makanan: {itemsText}</p>}
      {detailed && food?.note && <p style={{ margin: "0.25rem 0" }}>Catatan untuk warung: {food.note}</p>}
      {detailed && food?.total != null && (
        <p style={{ margin: "0.25rem 0" }}>
          Total makanan: Rp{Number(food.total).toLocaleString("id-ID")}
        </p>
      )}
    </>
  );
}

function OrdersBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState("LIVE");
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [queryText, setQueryText] = useState("");

  const isHistory = statusFilter !== "LIVE";

  // Ekspor CSV menghormati filter + pencarian yang sedang aktif
  // (pakai nilai pencarian yang sudah diterapkan, bukan ketikan).
  const exportParams = new URLSearchParams();
  if (statusFilter !== "LIVE") exportParams.set("status", statusFilter);
  if (search) exportParams.set("search", search);
  const exportQs = exportParams.toString();
  const exportHref = `/api/tinulung/admin/orders/export${exportQs ? `?${exportQs}` : ""}`;

  // Muat daftar; indikator loading penuh HANYA saat muat pertama
  // kali / ganti filter — saat mengetik/mencari, daftar lama tetap
  // tampil supaya tidak berkedip (pola yang sama dengan Pelanggan).
  const load = useCallback(async (q, initial = false) => {
    if (initial) setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter !== "LIVE") params.set("status", statusFilter);
    if (q) params.set("search", q);
    const qs = params.toString();
    const r = await apiFetch(`/admin/orders${qs ? `?${qs}` : ""}`, { pin });
    if (initial) setLoading(false);
    if (r.ok) {
      setOrders(Array.isArray(r.data) ? r.data : r.data?.orders || []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin, statusFilter]);

  // Muat pertama + saat filter status berubah (pencarian yang sedang
  // aktif ikut dibawa).
  useEffect(() => { load(search, true); }, [load]);

  // Pencarian jalan setelah pengguna berhenti mengetik 400 ms.
  useEffect(() => {
    const h = setTimeout(() => {
      if (queryText !== search) {
        setSearch(queryText);
        load(queryText.trim());
      }
    }, 400);
    return () => clearTimeout(h);
  }, [queryText, search, load]);

  async function toggleDetail(o) {
    if (openId === o.id) { setOpenId(null); setDetail(null); return; }
    setOpenId(o.id);
    setDetail(o);
    setDetailLoading(true);
    const r = await apiFetch(`/orders/${o.id}`, { pin });
    setDetailLoading(false);
    if (r.ok) setDetail(r.data?.order || r.data || o);
  }

  return (
    <>
      <h1>{isHistory ? t("adm.ord.historyTitle") : t("adm.ord.title")}</h1>
      <p className="lead">{isHistory ? t("adm.ord.historyLead") : t("adm.ord.lead")}</p>
      <div className="field" style={{ maxWidth: 320 }}>
        <label>{t("adm.ord.filterLabel")}</label>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="LIVE">{t("adm.ord.filter.live")}</option>
          <option value="COMPLETED">{t("adm.ord.filter.completed")}</option>
          <option value="CANCELLED">{t("adm.ord.filter.cancelled")}</option>
          <option value="ALL">{t("adm.ord.filter.all")}</option>
        </select>
      </div>
      <div className="field" style={{ maxWidth: 360 }}>
        <label>{t("adm.ord.searchLabel")}</label>
        <input
          type="search"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder={t("adm.ord.searchPh")}
        />
      </div>
      <div style={{ marginBottom: "1rem" }}>
        <a className="btn" href={exportHref} download>
          {t("adm.ord.downloadCsv")}
        </a>
      </div>
      {loading && <p>{isHistory ? t("adm.ord.loadingHistory") : t("adm.ord.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.ord.apiDown")}</p>}
      {!loading && !apiDown && orders.length === 0 && <p>{search ? t("adm.ord.noMatch") : isHistory ? t("adm.ord.emptyHistory") : t("adm.ord.empty")}</p>}
      {orders.map((o) => (
        <div className="card" key={o.id} style={{ marginBottom: "1rem" }}>
          <p><strong>{o.id}</strong> — {statusLabel(o.status, lang)}</p>
          <p>{o.service_type || ""} {o.variant ? `· ${o.variant}` : ""} · {o.pickup_address || ""} → {o.destination_address || ""}</p>
          <p>{formatDateTime(o.created_at, lang)} · {t("adm.ord.pay")} {o.payment_method || "—"}</p>
          <MerchantLine order={o} />
          {o.driver_id && <DriverBadge order={o} />}
          <button type="button" className="btn btn-ghost" onClick={() => toggleDetail(o)}>
            {openId === o.id ? t("adm.ord.closeDetail") : t("adm.ord.viewDetail")}
          </button>
          {openId === o.id && detail && (
            <div style={{ marginTop: "1rem", borderTop: "1px solid var(--line)", paddingTop: "1rem" }}>
              {detailLoading && <p>{t("adm.ord.detailLoading")}</p>}
              <p>{t("adm.ord.passenger")}: {detail.customer_name || "—"} · {maskPhone(detail.customer_phone)}</p>
              {detail.driver_id ? <DriverBadge order={detail} /> : <p>{t("adm.ord.driver")}: {t("adm.ord.driverNone")}</p>}
              <p>{t("adm.ord.pickup")}: {detail.pickup_address || "—"}</p>
              <p>{t("adm.ord.destination")}: {detail.destination_address || "—"}</p>
              <p>{t("adm.ord.distance")}: {detail.distance_km != null ? `${detail.distance_km} km` : "—"}{detail.duration_min != null ? ` · ±${detail.duration_min} ${t("adm.ord.minutes")}` : ""}</p>
              <p>{t("adm.ord.total")}: {detail.total_fare != null ? `Rp${Number(detail.total_fare).toLocaleString("id-ID")}` : "—"}</p>
              <p>{t("adm.ord.version")}: {detail.version ?? "—"} · {t("adm.ord.created")}: {formatDateTime(detail.created_at, lang)} · {t("adm.ord.updated")}: {formatDateTime(detail.updated_at, lang)}</p>
              <MerchantLine order={detail} detailed />
              {orderNeedsPhotos(detail.service_type) && (
                <div style={{ marginTop: "1rem", borderTop: "1px solid var(--line)", paddingTop: "1rem" }}>
                  <p style={{ fontWeight: 700, margin: "0 0 0.5rem" }}>{t("adm.ord.photoTitle")}</p>
                  {["PICKUP", "DELIVERY"].map((pt) => {
                    const ph = (detail.order_photos || []).find((p) => p.photo_type === pt);
                    const label = pt === "PICKUP" ? t("adm.ord.photoPickup") : t("adm.ord.photoDelivery");
                    return (
                      <div key={pt} style={{ marginBottom: "0.5rem" }}>
                        <p style={{ margin: 0 }}>{label}</p>
                        {ph ? (
                          <a href={ph.url} target="_blank" rel="noreferrer">
                            <img src={ph.url} alt={label} className="ord-photo-thumb" />
                          </a>
                        ) : (
                          <p style={{ margin: 0, color: "var(--muted)" }}>{t("adm.ord.photoMissing")}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </>
  );
}
