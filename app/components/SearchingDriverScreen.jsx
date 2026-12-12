"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import TomTomMap from "./TomTomMap";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";

// Layar mencari driver sesudah order dibuat (Andrea 12 Des 2026
// 20:05 WIB, video referensi): JANGAN diarahkan ke Aktivitas.
// Peta penuh memusat ke titik jemput, lingkaran denyut radar di
// sekitar pin, kartu alamat 62px + pill Edit, sheet bawah bisa
// ditarik naik (status + rincian pembayaran asli + Batalkan
// booking), konfirmasi batal pola video. Identitas biru Tinulung.
// Status dipolling dari server: SEARCHING tetap di sini, driver
// menerima -> onAssigned (layar trip aktif yang sudah ada), batal
// otomatis/tidak ada driver -> panel jujur + kembali Beranda.
const POLL_MS = 3000;

function rupiah(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  return `Rp${Math.round(Number(n)).toLocaleString("id-ID")}`;
}

function VehicleArt({ kind }) {
  // Ilustrasi kendaraan datar buatan sendiri (biru Tinulung).
  if (kind === "motor") {
    return (
      <svg viewBox="0 0 64 44" width="58" height="40" aria-hidden="true">
        <circle cx="15" cy="34" r="8" fill="none" stroke="#274BA7" strokeWidth="4" />
        <circle cx="50" cy="34" r="8" fill="none" stroke="#274BA7" strokeWidth="4" />
        <path d="M15 34 27 18h9l7 10 7 6M36 18l-4-8h-7M27 18l6 16" fill="none" stroke="#1B9BFF" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="33" cy="8" r="4" fill="#274BA7" />
      </svg>
    );
  }
  if (kind === "food") {
    return (
      <svg viewBox="0 0 64 44" width="58" height="40" aria-hidden="true">
        <path d="M14 20h36l-4 18H18L14 20Z" fill="#1B9BFF" />
        <path d="M24 20c0-7 16-7 16 0" fill="none" stroke="#274BA7" strokeWidth="4" strokeLinecap="round" />
        <circle cx="32" cy="29" r="5" fill="#fff" />
      </svg>
    );
  }
  if (kind === "package") {
    return (
      <svg viewBox="0 0 64 44" width="58" height="40" aria-hidden="true">
        <path d="M12 16 32 7l20 9v18L32 43 12 34V16Z" fill="#1B9BFF" />
        <path d="M12 16l20 9 20-9M32 25v18" fill="none" stroke="#274BA7" strokeWidth="3.5" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 44" width="58" height="40" aria-hidden="true">
      <path d="M8 30l5-13c1-3 4-5 7-5h18c3 0 6 2 8 5l6 8c2 1 4 3 4 5v4H8v-4Z" fill="#1B9BFF" />
      <path d="M18 17h20l5 8H14l4-8Z" fill="#dff1ff" />
      <circle cx="19" cy="35" r="6" fill="#274BA7" stroke="#fff" strokeWidth="2.5" />
      <circle cx="46" cy="35" r="6" fill="#274BA7" stroke="#fff" strokeWidth="2.5" />
    </svg>
  );
}

export default function SearchingDriverScreen({
  orderId,
  pickup,
  destination,
  chipLabel = "",
  vehicleKind = "car",
  paymentLabel = "",
  total = null,
  discount = 0,
  appFee = null,
  points = null,
  merchantStage = false,
  dark = false,
  dispatchFailed = false,
  onRetryDispatch = null,
  onAssigned,
  onGoHome,
}) {
  const { t } = useLanguage();
  const [order, setOrder] = useState(null);
  const [connLost, setConnLost] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dragY, setDragY] = useState(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [editNotice, setEditNotice] = useState(false);
  const [phase, setPhase] = useState(0); // teks status berganti pola video
  const doneRef = useRef(false);
  const dragRef = useRef(null);

  const status = order?.status || "SEARCHING";
  const merchantStatus = order?.merchant_status || null;
  const ended = status === "CANCELLED" || status === "EXPIRED" || status === "REJECTED";

  const poll = useCallback(async () => {
    if (!orderId || doneRef.current) return;
    const r = await apiFetch(`/orders/${encodeURIComponent(orderId)}`, {
      headers: customerHeaders(),
    }).catch(() => null);
    if (!r?.ok || !r.data?.order) {
      setConnLost(true);
      return;
    }
    setConnLost(false);
    const o = r.data.order;
    setOrder(o);
    if (["ASSIGNED", "ARRIVED", "IN_TRIP", "COMPLETED"].includes(o.status)) {
      doneRef.current = true;
      onAssigned?.(o);
    }
  }, [orderId, onAssigned]);

  useEffect(() => {
    poll();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") poll();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [poll]);

  useEffect(() => {
    const timer = setInterval(() => setPhase((p) => (p + 1) % 2), 6000);
    return () => clearInterval(timer);
  }, []);

  async function doCancel() {
    if (cancelling) return;
    setCancelling(true);
    setCancelError("");
    const r = await apiFetch(`/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST",
      headers: customerHeaders(),
      body: { reason: "Dibatalkan pelanggan saat mencari driver" },
    }).catch(() => null);
    setCancelling(false);
    if (r?.ok) {
      setConfirmCancel(false);
      setOrder((prev) => ({ ...(prev || {}), status: "CANCELLED", cancelled_by_me: true }));
      return;
    }
    setCancelError(r?.data?.message || t("tbk.searchCancelFailed"));
  }

  // Seret sheet: dua posisi (peek / naik), translateY 1:1, snap
  // tanpa karet — pola gesture yang sudah disetujui Andrea.
  function onPointerDown(e) {
    dragRef.current = { startY: e.clientY, base: expanded ? 0 : 1, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    if (Math.abs(dy) > 6) d.moved = true;
    setDragY(Math.max(-220, Math.min(220, dy)));
  }
  function onPointerUp() {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (dragY != null && dragY < -50) setExpanded(true);
    else if (dragY != null && dragY > 50) setExpanded(false);
    else if (!d.moved) setExpanded((v) => !v);
    setDragY(null);
  }

  const totalShown = order?.total_fare ?? total;
  const discountShown = order?.discount_amount ?? discount ?? 0;
  const feeShown = order?.app_fee ?? appFee;
  const payShown = order?.payment_method || paymentLabel;
  const searchingMerchant = merchantStage && status === "SEARCHING"
    && (!merchantStatus || merchantStatus === "PENDING");
  const title = ended
    ? t("tbk.searchEndedTitle")
    : searchingMerchant
      ? t("tbk.searchMerchantTitle")
      : phase === 0
        ? t("tbk.searchTitle1")
        : t("tbk.searchTitle2");
  const sub = ended
    ? t(order?.cancelled_by_me ? "tbk.searchCancelledByMe" : "tbk.searchNoDriver")
    : searchingMerchant
      ? t("tbk.searchMerchantSub")
      : phase === 0
        ? t("tbk.searchSub1")
        : t("tbk.searchSub2");

  return (
    <div className={`srch-app${dark ? " srch-dark" : ""}`}>
      <div className="srch-map">
        <TomTomMap
          pickup={pickup ? { lat: pickup.lat, lon: pickup.lng, label: pickup.label } : null}
          dest={null}
          route={null}
          height="100%" dark={dark} hideControls oneFingerPan pinStyle="preview"
          initialCenter={pickup ? { lat: pickup.lat, lon: pickup.lng } : null}
          initialZoom={15}
          centerOnce
        />
        {!ended && (
          <div className="srch-pulse" aria-hidden="true">
            <span /><span /><span />
          </div>
        )}
      </div>

      <div className="srch-top">
        <div className="srch-addr-card">
          <div className="srch-addr-rows">
            <div className="srch-addr-row">
              <span className="srch-addr-ic srch-addr-ic--from" aria-hidden="true" />
              <span className="srch-addr-text">{pickup?.label || pickup?.address || t("tbk.myLocation")}</span>
            </div>
            <div className="srch-addr-row">
              <span className="srch-addr-ic srch-addr-ic--to" aria-hidden="true" />
              <span className="srch-addr-text">{(destination?.label || destination?.address || "").split(",")[0]}</span>
            </div>
          </div>
          {!ended && (
            <button type="button" className="srch-edit-pill" onClick={() => setEditNotice(true)}>
              {t("tbk.searchEdit")}
            </button>
          )}
        </div>
        {editNotice && (
          <p className="srch-edit-note" role="status">{t("tbk.searchEditNote")}</p>
        )}
        {connLost && !ended && (
          <p className="srch-edit-note" role="status">{t("tbk.searchConnLost")}</p>
        )}
      </div>

      <button
        type="button"
        className="srch-back-chip"
        aria-label={t("common.back")}
        onClick={() => onGoHome?.()}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div
        className={`srch-sheet${expanded ? " is-expanded" : ""}`}
        style={dragY != null ? { transform: `translateY(${dragY}px)`, transition: "none" } : undefined}
      >
        {chipLabel && !ended && <span className="srch-chip">{chipLabel}</span>}
        <div
          className="srch-sheet-head"
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setExpanded((v) => !v); }}
        >
          <span className="srch-handle" aria-hidden="true" />
          <span className="srch-status-card">
            <VehicleArt kind={vehicleKind} />
            <span className="srch-status-text">
              <strong>{title}</strong>
              <small>{sub}</small>
            </span>
          </span>
        </div>

        <div className="srch-sheet-body">
          {dispatchFailed && !ended && (
            <div className="srch-dispatch-failed" role="alert">
              <p>{t("tbk.dispatchFailed")}</p>
              {onRetryDispatch && (
                <button type="button" className="srch-retry" onClick={onRetryDispatch}>
                  {t("tbk.searchRetryDispatch")}
                </button>
              )}
            </div>
          )}
          <div className="srch-pay-rows">
            {payShown && (
              <div className="srch-pay-row">
                <span>{payShown}</span>
                <span>{rupiah(totalShown)}</span>
              </div>
            )}
            {discountShown > 0 && (
              <div className="srch-pay-row">
                <span>{t("tbk.searchVoucher")}</span>
                <span>-{rupiah(discountShown)}</span>
              </div>
            )}
            {feeShown != null && (
              <div className="srch-pay-row">
                <span>{t("tbk.searchAppFee")}</span>
                <span>{rupiah(feeShown)}</span>
              </div>
            )}
            {points != null && points > 0 && (
              <div className="srch-pay-row">
                <span>{t("tbk.searchPoints")}</span>
                <span>+{points}</span>
              </div>
            )}
            <div className="srch-pay-row srch-pay-total">
              <span>{t("tbk.searchTotal")}</span>
              <span>{rupiah(totalShown)}</span>
            </div>
          </div>
          {ended ? (
            <button type="button" className="srch-home-btn" onClick={() => onGoHome?.()}>
              {t("tbk.searchBackHome")}
            </button>
          ) : (
            <button
              type="button"
              className="srch-cancel-btn"
              onClick={() => { setCancelError(""); setConfirmCancel(true); }}
            >
              {t("tbk.searchCancelBooking")}
            </button>
          )}
        </div>
      </div>

      {confirmCancel && (
        <div className="srch-confirm-backdrop" onClick={() => !cancelling && setConfirmCancel(false)}>
          <div
            className="srch-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-label={t("tbk.searchCancelConfirm")}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="srch-confirm-x"
              aria-label={t("tbk.close")}
              onClick={() => !cancelling && setConfirmCancel(false)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
            </button>
            <p>{t("tbk.searchCancelConfirm")}</p>
            {cancelError && <p className="srch-confirm-error" role="alert">{cancelError}</p>}
            <div className="srch-confirm-actions">
              <button
                type="button"
                className="srch-confirm-no"
                disabled={cancelling}
                onClick={() => setConfirmCancel(false)}
              >
                {t("tbk.searchCancelNo")}
              </button>
              <button
                type="button"
                className="srch-confirm-yes"
                disabled={cancelling}
                onClick={doCancel}
              >
                {cancelling ? t("tbk.searchCancelling") : t("tbk.searchCancelYes")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
