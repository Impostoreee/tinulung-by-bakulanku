"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TomTomMap from "./TomTomMap";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";

// Layar mencari driver sesudah order dibuat (Andrea 12 Des 2026
// 20:05 WIB, video referensi): JANGAN diarahkan ke Aktivitas.
// Peta penuh memusat ke titik jemput, lingkaran denyut radar di
// sekitar pin, kartu alamat 62px + pill Edit, sheet bawah bisa
// ditarik naik (status + rincian pembayaran asli + Batalkan
// booking), konfirmasi batal pola video. Rebuild monokrom
// hitam/putih (peta abu, pin/denyut hitam-putih).
// Status dipolling dari server: SEARCHING tetap di sini, driver
// menerima -> onAssigned (layar trip aktif yang sudah ada), batal
// otomatis/tidak ada driver -> panel jujur + kembali Beranda.
const POLL_MS = 3000;

function rupiah(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  return `Rp${Math.round(Number(n)).toLocaleString("id-ID")}`;
}

function VehicleArt({ kind }) {
  // Ikon kendaraan garis monokrom (currentColor mengikuti tema).
  if (kind === "motor") {
    return (
      <svg viewBox="0 0 64 44" width="58" height="40" aria-hidden="true">
        <circle cx="15" cy="34" r="8" fill="none" stroke="currentColor" strokeWidth="4" />
        <circle cx="50" cy="34" r="8" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M15 34 27 18h9l7 10 7 6M36 18l-4-8h-7M27 18l6 16" fill="none" stroke="currentColor" opacity=".55" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="33" cy="8" r="4" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "food") {
    return (
      <svg viewBox="0 0 64 44" width="58" height="40" aria-hidden="true">
        <path d="M14 20h36l-4 18H18L14 20Z" fill="currentColor" />
        <path d="M24 20c0-7 16-7 16 0" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
        <circle cx="32" cy="29" r="5" style={{ fill: "var(--srch-card)" }} />
      </svg>
    );
  }
  if (kind === "package") {
    return (
      <svg viewBox="0 0 64 44" width="58" height="40" aria-hidden="true">
        <path d="M12 16 32 7l20 9v18L32 43 12 34V16Z" fill="currentColor" />
        <path d="M12 16l20 9 20-9M32 25v18" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 44" width="58" height="40" aria-hidden="true">
      <path d="M8 30l5-13c1-3 4-5 7-5h18c3 0 6 2 8 5l6 8c2 1 4 3 4 5v4H8v-4Z" fill="currentColor" />
      <path d="M18 17h20l5 8H14l4-8Z" style={{ fill: "var(--srch-card)" }} opacity=".85" />
      <circle cx="19" cy="35" r="6" fill="currentColor" style={{ stroke: "var(--srch-card)" }} strokeWidth="2.5" />
      <circle cx="46" cy="35" r="6" fill="currentColor" style={{ stroke: "var(--srch-card)" }} strokeWidth="2.5" />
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
  const { t, lang } = useLanguage();
  const [order, setOrder] = useState(null);
  const [connLost, setConnLost] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dragOffset, setDragOffset] = useState(null);
  const [sheetH, setSheetH] = useState(0);
  const [peekOffset, setPeekOffset] = useState(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [editNotice, setEditNotice] = useState(false);
  const [phase, setPhase] = useState(0); // teks status berganti pola video
  const doneRef = useRef(false);
  // Tinggi terlihat Safari (toolbar): sheet/footer tidak tertutup.
  const [vh, setVh] = useState(null);
  useEffect(() => {
    const apply = () => setVh(Math.round(window.visualViewport?.height || window.innerHeight));
    apply();
    window.addEventListener("resize", apply);
    window.visualViewport?.addEventListener("resize", apply);
    return () => {
      window.removeEventListener("resize", apply);
      window.visualViewport?.removeEventListener("resize", apply);
    };
  }, []);
  const dragRef = useRef(null);
  const confirmRef = useRef(null);
  const cancelBtnRef = useRef(null);
  // Dialog konfirmasi batal: fokus masuk ke tombol aman (Tidak),
  // Tab berputar di dialog, Escape menutup tanpa membatalkan,
  // fokus kembali ke tombol Batalkan booking saat ditutup.
  useEffect(() => {
    if (!confirmCancel) return undefined;
    const dialog = confirmRef.current;
    const opener = cancelBtnRef.current;
    const noBtn = dialog?.querySelector(".srch-confirm-no");
    noBtn?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === "Escape") { if (!cancelling) setConfirmCancel(false); return; }
      if (e.key !== "Tab" || !dialog) return;
      const els = [...dialog.querySelectorAll("button:not([disabled])")];
      if (!els.length) return;
      const first = els[0]; const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!dialog.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [confirmCancel, cancelling]);
  const sheetRef = useRef(null);

  // Ukur tinggi isi sheet nyata: detent peek menyisakan 132px +
  // safe-area terlihat, detent penuh translateY(0) menempel dasar.
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return undefined;
    const measure = () => {
      const h = el.offsetHeight;
      const safe = Math.max(0, parseFloat(getComputedStyle(el).paddingBottom) - 16 || 0);
      setSheetH(h);
      setPeekOffset(Math.max(0, h - 132 - safe));
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, []);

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
    // Server tidak mengirim cancelled_by_me: pertahankan penanda
    // batal sendiri supaya teks tidak berubah jadi "belum ada
    // driver" sesudah polling berikutnya.
    setOrder((prev) => (prev?.cancelled_by_me && !o.cancelled_by_me
      ? { ...o, cancelled_by_me: true } : o));
    if (["CANCELLED", "EXPIRED", "REJECTED"].includes(o.status)) doneRef.current = true;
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

  // Teks status berganti tiap 6 detik, tapi TIDAK di tengah
  // seretan sheet (video 20:22 WIB: teks lama+baru bertumpuk).
  const draggingRef = useRef(false);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!draggingRef.current) setPhase((p) => (p + 1) % 2);
    }, 6000);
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

  // Seret sheet: dua detent saja (peek / penuh setinggi isi).
  // Offset absolut dari detent asal, dibatasi keras 0..peekOffset,
  // jadi dasar sheet TIDAK PERNAH terangkat dari bawah layar dan
  // sheet tidak berhenti melayang di tengah (bug video 20:15 WIB:
  // transform lama memakai delta mentah menggantikan offset peek).
  function onPointerDown(e) {
    // Ketukan tombol (Batalkan booking dll.) tidak pernah memulai
    // seretan/pointer-capture sheet — klik Safari tidak tertelan
    // gesture sheet (Andrea 20:24 WIB: tombol mati di sentuh).
    if (e.target.closest("button")) return;
    draggingRef.current = true;
    dragRef.current = {
      startY: e.clientY,
      base: expanded ? 0 : peekOffset,
      moved: false,
    };
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* pointer sudah lepas (Safari) */ }
  }
  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    if (Math.abs(dy) > 6) d.moved = true;
    setDragOffset(Math.max(0, Math.min(peekOffset, d.base + dy)));
  }
  function onPointerUp() {
    draggingRef.current = false;
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (!d.moved) setExpanded((v) => !v);
    else if (dragOffset != null) setExpanded(dragOffset < peekOffset / 2);
    setDragOffset(null);
  }
  const sheetOffset = dragOffset != null ? dragOffset : expanded ? 0 : peekOffset;
  const visibleSheetH = sheetH > 0 ? sheetH - sheetOffset : 132;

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

  const pickupPoint = useMemo(
    () => (pickup ? { lat: pickup.lat, lon: pickup.lng, label: pickup.label } : null),
    [pickup?.lat, pickup?.lng, pickup?.label],
  );

  return (
    <div className={`srch-app${dark ? " srch-dark" : ""}`} style={vh ? { height: `${vh}px` } : undefined}>
      <div className="srch-map">
        <TomTomMap
          pickup={pickupPoint}
          dest={null}
          route={null}
          height="100%" dark={dark} hideControls oneFingerPan pinStyle="preview" mono
          initialCenter={pickupPoint}
          initialZoom={15}
          centerOnce
          pulsePoint={!ended ? pickupPoint : null}
        />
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
        style={{
          bottom: `${visibleSheetH + 12}px`,
          transition: dragOffset != null ? "none" : "bottom .22s ease",
        }}
        aria-label={t("common.back")}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onGoHome?.()}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div
        ref={sheetRef}
        className={`srch-sheet${expanded ? " is-expanded" : ""}`}
        style={sheetH > 0 ? {
          transform: `translate3d(0, ${sheetOffset}px, 0)`,
          transition: dragOffset != null ? "none" : "transform .22s ease",
        } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {chipLabel && !ended && <span className="srch-chip">{chipLabel}</span>}
        <div
          className="srch-sheet-head"
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          aria-label={title}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setExpanded((v) => !v); }}
        >
          <span className="srch-handle" aria-hidden="true" />
          <span className="srch-status-card">
            <VehicleArt kind={vehicleKind} />
            <span className="srch-status-text" key={`${title}|${sub}`} role="status" aria-live="polite">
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
            {/* Durasi perjalanan asli order (duration_min dari rute
                TomTom). Jam sampai TIDAK ditampilkan saat mencari:
                waktu tunggu driver belum diketahui, jangan karang. */}
            {order?.duration_min > 0 && (
              <div className="srch-pay-row">
                <span>{lang === "en" ? "Trip duration" : "Durasi perjalanan"}</span>
                <span>±{t("tbk.minutes", { min: order.duration_min })}</span>
              </div>
            )}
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
              ref={cancelBtnRef}
              type="button"
              className="srch-cancel-btn"
              onPointerDown={(e) => e.stopPropagation()}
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
            ref={confirmRef}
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
