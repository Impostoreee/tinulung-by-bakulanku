"use client";

// Perangkai T-Delivere customer (Andrea 11 Des 2026 23:57 WIB):
// Beranda -> pilih lokasi -> Detail pengiriman -> Ringkasan,
// 100% pola pratinjau, layar penuh tanpa menu bawah. Data asli:
// alamat tersimpan, tujuan terakhir, rute TomTom, quote tarif
// server, voucher server, order sungguhan pola QuickOrder.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "./LanguageProvider";
import { t } from "../lib/i18n";
import { getAccount, getSession, syncSessionFromServer } from "../lib/dashboard";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { readPrecisePickup, routeVia } from "../lib/tomtom";
import { PROMOS, findPromo, promoAppliesToService, promoMeetsMinOrder, calculateDiscount } from "../lib/promos";
import { fetchSavedPlaces } from "./savedPlaces";
import TDelivereHome from "./TDelivereHome";
import TDelivereLocation from "./TDelivereLocation";
import TDelivereDetail from "./TDelivereDetail";
import TDelivereSummary from "./TDelivereSummary";
import {
  TDV_SERVICES,
  eligibleServices,
  fetchQuotes,
  submitDelivereOrder,
  saveDraft,
  loadDraft,
  clearDraft,
} from "../lib/tdelivere-client";

const APP_FEE = 2000;
const MAX_STOPS = 5;

function placeOf(p) {
  if (!p) return null;
  const lat = Number(p.lat);
  const lng = Number(p.lng ?? p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { address: p.address || p.label || p.name || "", label: p.label || p.name || "", lat, lng };
}

export default function TDelivereApp() {
  const { lang } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const svcParam = searchParams.get("svc");

  const [authed, setAuthed] = useState(null);
  const [screen, setScreen] = useState("home"); // home|pickup|destination|stop|detail|summary
  const [pickup, setPickup] = useState(null);
  const [destination, setDestination] = useState(null);
  const [stops, setStops] = useState([]);
  const [savedPlaces, setSavedPlaces] = useState([]);
  const [recentPlaces, setRecentPlaces] = useState([]);
  const [user, setUser] = useState({ name: "", phone: "" });
  const [route, setRoute] = useState(null); // {distanceKm, durationMin, geometry}
  const [routeState, setRouteState] = useState("idle"); // idle|loading|ok|error
  const [quotes, setQuotes] = useState({});
  const [fares, setFares] = useState({});
  const [quotesState, setQuotesState] = useState("idle");
  const [selectedService, setSelectedService] = useState(
    TDV_SERVICES.some((s) => s.id === svcParam) ? svcParam : "dmotor",
  );
  const [size, setSize] = useState(null);
  const [recipient, setRecipient] = useState({ name: "", phone: "", note: "" });
  const [codeEnabled, setCodeEnabled] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("Tunai");
  const [promoId, setPromoId] = useState(null);
  const [sheet, setSheet] = useState(null); // friend|draft|voucher
  const [promoCheck, setPromoCheck] = useState(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [createdOrderId, setCreatedOrderId] = useState(null);
  const [notice, setNotice] = useState("");
  const routeSeq = useRef(0);
  const submitLock = useRef(false);
  const autoSheetRef = useRef(false);

  // Auth-gate sama halaman customer lain + sinkron sesi server.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!getSession()) {
        const result = await syncSessionFromServer().catch(() => null);
        if (cancelled) return;
        if (!result || result.status === "guest" || !getSession()) {
          router.replace("/masuk");
          setAuthed(false);
          return;
        }
      }
      if (cancelled) return;
      const account = getAccount() || {};
      const session = getSession() || {};
      setUser({ name: account.name || session.name || "", phone: account.hp || "" });
      setAuthed(true);
    })();
    return () => { cancelled = true; };
  }, [router]);

  // Titik jemput awal: cache presisi Beranda (maks 5 menit) atau draf.
  useEffect(() => {
    const draft = loadDraft();
    if (draft && (draft.pickup || draft.destination)) {
      setPickup(placeOf(draft.pickup));
      setDestination(placeOf(draft.destination));
      setStops(Array.isArray(draft.stops) ? draft.stops.map(placeOf).filter(Boolean) : []);
      if (draft.size) setSize(draft.size);
      if (draft.recipient) setRecipient(draft.recipient);
      if (typeof draft.codeEnabled === "boolean") setCodeEnabled(draft.codeEnabled);
      if (TDV_SERVICES.some((s) => s.id === draft.selectedService)) setSelectedService(draft.selectedService);
      return;
    }
    const precise = readPrecisePickup();
    if (precise) {
      setPickup({ address: precise.label || "", label: precise.label || "", lat: precise.lat, lng: precise.lon });
    }
  }, []);

  // Alamat tersimpan + tujuan terakhir asli.
  useEffect(() => {
    if (!authed) return;
    let cancelled = false;
    fetchSavedPlaces().then((r) => {
      if (cancelled || r.status !== "ok") return;
      setSavedPlaces(r.places.map((p) => ({ ...placeOf(p), id: p.id, label: p.name || p.address })).filter((p) => p.lat != null));
    });
    apiFetch("/rides/history?page=1&limit=10", { headers: customerHeaders() }).then((r) => {
      if (cancelled || !r.ok) return;
      const raw = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
      const seen = new Set();
      const dests = [];
      for (const o of raw) {
        if (o?.status === "CANCELLED") continue;
        const p = placeOf({ address: o?.destination_address, lat: o?.destination_lat, lng: o?.destination_lng });
        if (!p || !p.address) continue;
        const key = `${p.address}|${p.lat}|${p.lng}`;
        if (seen.has(key)) continue;
        seen.add(key);
        dests.push({ ...p, label: p.address });
      }
      setRecentPlaces(dests);
    });
    return () => { cancelled = true; };
  }, [authed]);

  // Simpan draf otomatis (mekanisme localStorage yang sama) supaya
  // reload/deploy tidak mengosongkan alamat jemput/tujuan.
  useEffect(() => {
    if (!pickup && !destination) return;
    saveDraft({ pickup, destination, stops, size, recipient, codeEnabled, selectedService });
  }, [pickup, destination, stops, size, recipient, codeEnabled, selectedService]);

  const pointsKey = useMemo(() => {
    if (!pickup || !destination) return "";
    return [pickup, ...stops, destination].map((p) => `${p.lat},${p.lng}`).join(":");
  }, [pickup, destination, stops]);

  // Rute asli TomTom + quote tarif server untuk 9 varian.
  const loadRouteAndQuotes = useCallback(async () => {
    if (!pickup || !destination) return;
    const seq = ++routeSeq.current;
    setRouteState("loading");
    setQuotesState("loading");
    setQuotes({});
    setFares({});
    const points = [pickup, ...stops, destination].map((p) => ({ lat: p.lat, lon: p.lng }));
    const r = await routeVia(points).catch(() => null);
    if (routeSeq.current !== seq) return;
    if (!r) {
      setRoute(null);
      setRouteState("error");
      setQuotesState("error");
      return;
    }
    setRoute({ distanceKm: r.km, durationMin: r.minutes, geometry: r.geometry });
    setRouteState("ok");
    try {
      const q = await fetchQuotes(r.km);
      if (routeSeq.current !== seq) return;
      setQuotes(q.quotes || {});
      setFares(q.fares || {});
      setQuotesState("ok");
    } catch {
      if (routeSeq.current !== seq) return;
      setQuotesState("error");
    }
  }, [pickup, destination, stops]);

  useEffect(() => {
    if (pointsKey) {
      loadRouteAndQuotes();
    } else {
      routeSeq.current += 1;
      setRoute(null);
      setRouteState("idle");
      setQuotes({});
      setFares({});
      setQuotesState("idle");
    }
  }, [pointsKey, loadRouteAndQuotes]);

  const distanceKm = route?.distanceKm ?? null;
  const effectiveWeightKg = size?.weightKg ?? ({ kecil: 5, sedang: 20, besar: 100 }[size?.tier] ?? null);
  const eligibility = useMemo(
    () => eligibleServices({ distanceKm, weightKg: effectiveWeightKg }),
    [distanceKm, effectiveWeightKg],
  );

  // Layanan terpilih tidak layak -> pindah ke termurah yang layak.
  useEffect(() => {
    if (distanceKm == null) return;
    if (eligibility[selectedService]?.ok) return;
    const cheapest = TDV_SERVICES
      .filter((s) => eligibility[s.id]?.ok && quotes[s.id] != null)
      .sort((a, b) => quotes[a.id] - quotes[b.id])[0];
    if (cheapest) setSelectedService(cheapest.id);
  }, [eligibility, quotes, selectedService, distanceKm]);

  const fare = fares[selectedService] ?? null;
  const appliedPromo = promoId ? findPromo(promoId) : null;
  const promoApplies = Boolean(
    appliedPromo && fare != null
    && promoAppliesToService(appliedPromo, selectedService)
    && promoMeetsMinOrder(appliedPromo, fare),
  );
  const discount = promoApplies ? calculateDiscount(appliedPromo, fare).discount : 0;
  const total = fare == null ? null : fare - discount + APP_FEE;

  useEffect(() => {
    if (promoId && fare != null && !promoApplies) setPromoId(null);
  }, [promoId, fare, promoApplies]);

  const swap = useCallback(() => {
    setPickup(destination);
    setDestination(pickup);
  }, [pickup, destination]);

  function goDetail(autoSheet) {
    autoSheetRef.current = Boolean(autoSheet);
    setScreen("detail");
  }

  function onSelectPlace(place) {
    const p = placeOf(place);
    if (!p) return;
    if (screen === "pickup") {
      setPickup(p);
      if (destination) goDetail(true);
      else setScreen("destination");
    } else if (screen === "stop") {
      setStops((prev) => [...prev, p].slice(0, MAX_STOPS));
      goDetail(false);
    } else {
      setDestination(p);
      // Sheet layanan langsung terbuka (pratinjau) hanya bila titik
      // jemput sudah ada; tanpa jemput rute/harga tidak bisa dihitung.
      if (pickup) goDetail(true);
      else setScreen("pickup");
    }
  }

  function onPickPlaceFromHome(place) {
    const p = placeOf(place);
    if (!p) return;
    setDestination(p);
    if (pickup) goDetail(true);
    else setScreen("pickup");
  }

  async function openVoucher() {
    setSheet("voucher");
    if (distanceKm == null) return;
    setPromoChecking(true);
    setPromoCheck(null);
    const res = await apiFetch("/promos/validate", {
      method: "POST",
      body: { service_key: selectedService, distance_km: Math.round(distanceKm * 10) / 10 },
    }).catch(() => null);
    setPromoChecking(false);
    if (res && res.ok) setPromoCheck(res.data);
  }

  const voucherItems = PROMOS.map((p) => {
    const serverEntry = promoCheck?.promos?.find((e) => e.promo_id === p.id) || null;
    const clientApplies = fare != null && promoAppliesToService(p, selectedService) && promoMeetsMinOrder(p, fare);
    return {
      promo: p,
      eligible: serverEntry ? serverEntry.eligible : clientApplies,
      discount: serverEntry?.eligible ? serverEntry.discount_amount : clientApplies ? calculateDiscount(p, fare).discount : 0,
      reason: serverEntry?.reason || null,
    };
  });

  async function onSubmit() {
    if (submitLock.current || createdOrderId) return;
    submitLock.current = true;
    setSubmitting(true);
    setSubmitError("");
    try {
      const result = await submitDelivereOrder({
        pickup, destination, stops,
        serviceId: selectedService,
        size, recipient, codeEnabled,
        paymentMethod,
        promoId: promoApplies ? promoId : null,
        distanceKm,
        durationMin: route?.durationMin ?? null,
      });
      const orderId = result?.order?.id;
      if (!orderId) throw new Error("no-order");
      setCreatedOrderId(orderId);
      clearDraft();
      if (result.dispatchError) {
        setSubmitError(t(lang, "tdvapp.dispatchFailed"));
        return;
      }
      window.location.href = "/dashboard/aktivitas";
    } catch (err) {
      setSubmitError(err?.message && err.message !== "no-order" ? err.message : t(lang, "tdvapp.orderFailed"));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  function closeSheet() {
    setSheet(null);
  }

  if (!authed) return null;

  const voucherInfo = appliedPromo && promoApplies
    ? { label: lang === "en" ? appliedPromo.title_en || appliedPromo.title : appliedPromo.title, sub: `-${discount.toLocaleString("id-ID")}` }
    : null;

  return (
    <div className="tdv-app">
      {notice ? <div className="tdv-notice" role="status">{notice}</div> : null}
      {createdOrderId && submitError ? (
        <div className="tdv-notice" role="alert">
          {submitError}{" "}
          <a href="/dashboard/aktivitas" style={{ color: "#7dd3fc", fontWeight: 700 }}>{t(lang, "tdvapp.viewActivity")}</a>
        </div>
      ) : null}
      {screen === "home" && (
        <TDelivereHome
          lang={lang}
          pickup={pickup}
          destination={destination}
          recentPlaces={recentPlaces}
          savedPlaces={savedPlaces}
          vouchers={PROMOS}
          onBack={() => router.push("/beranda")}
          onPickPickup={() => setScreen("pickup")}
          onPickDestination={() => (destination ? goDetail(false) : setScreen("destination"))}
          onSwap={swap}
          onPickPlace={onPickPlaceFromHome}
          onFriendLocation={() => setSheet("friend")}
        />
      )}
      {(screen === "pickup" || screen === "destination" || screen === "stop") && (
        <TDelivereLocation
          lang={lang}
          mode={screen === "pickup" ? "pickup" : "destination"}
          pickup={pickup}
          destination={destination}
          stops={stops}
          recentPlaces={recentPlaces}
          savedPlaces={savedPlaces}
          bias={pickup}
          onBack={() => setScreen(destination && screen !== "pickup" ? "detail" : "home")}
          onSelect={onSelectPlace}
          onSwap={swap}
          onAddStop={() => setScreen("stop")}
          onFriendLocation={() => setSheet("friend")}
        />
      )}
      {screen === "detail" && (
        <TDelivereDetail
          lang={lang}
          user={user}
          pickup={pickup}
          destination={destination}
          stops={stops}
          route={route}
          routeState={routeState}
          quotes={quotes}
          quotesState={quotesState}
          eligibility={eligibility}
          selectedService={selectedService}
          onSelectService={setSelectedService}
          size={size}
          onSizeChange={setSize}
          recipient={recipient}
          onRecipientChange={setRecipient}
          codeEnabled={codeEnabled}
          onCodeToggle={setCodeEnabled}
          voucherInfo={voucherInfo}
          onOpenVoucher={openVoucher}
          onBack={() => setSheet("draft")}
          onSwap={swap}
          onAddStop={() => stops.length < MAX_STOPS && setScreen("stop")}
          onEditPickup={() => setScreen("pickup")}
          onEditDestination={() => setScreen("destination")}
          onRetryQuotes={loadRouteAndQuotes}
          autoOpenSheet={autoSheetRef.current}
          onContinue={() => {
            if (!size) { setNotice(t(lang, "tdvapp.needSize")); return; }
            setNotice("");
            setScreen("summary");
          }}
        />
      )}
      {screen === "summary" && (
        <TDelivereSummary
          lang={lang}
          pickup={pickup}
          destination={destination}
          stops={stops}
          distanceKm={distanceKm}
          durationMin={route?.durationMin ?? null}
          service={TDV_SERVICES.find((s) => s.id === selectedService)}
          size={size ? { ...size, label: { kecil: lang === "en" ? "Small" : "Kecil", sedang: lang === "en" ? "Medium" : "Sedang", besar: lang === "en" ? "Large" : "Besar" }[size.tier] || "" } : null}
          recipient={recipient}
          codeEnabled={codeEnabled}
          fare={fare}
          appFee={APP_FEE}
          discount={discount}
          total={total}
          voucher={promoApplies ? appliedPromo : null}
          onOpenVoucher={openVoucher}
          paymentMethod={paymentMethod}
          onPaymentChange={setPaymentMethod}
          submitting={submitting}
          error={submitError}
          createdOrderId={createdOrderId}
          onBack={() => setScreen("detail")}
          onChangeService={() => { autoSheetRef.current = true; setScreen("detail"); }}
          onSubmit={onSubmit}
        />
      )}

      {sheet && (
        <div className="tdv-scrim" onClick={closeSheet}>
          <div className="tdv-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="tdv-sheet-handle" />
            {sheet === "friend" && (
              <>
                <h2>{t(lang, "tdvapp.friendTitle")}</h2>
                <p>{t(lang, "tdvapp.friendBody")}</p>
                <button type="button" className="tdv-sheet-btn" onClick={closeSheet}>
                  {t(lang, "tdvapp.friendCancel")}
                </button>
              </>
            )}
            {sheet === "draft" && (
              <>
                <h2>{t(lang, "tdvapp.draftTitle")}</h2>
                <p>{t(lang, "tdvapp.draftBody")}</p>
                <button type="button" className="tdv-sheet-btn tdv-sheet-btn--ghost" onClick={() => { closeSheet(); setScreen("home"); }}>
                  {t(lang, "tdvapp.draftNo")}
                </button>
                <button
                  type="button"
                  className="tdv-sheet-btn"
                  onClick={() => {
                    saveDraft({ pickup, destination, stops, size, recipient, codeEnabled, selectedService });
                    closeSheet();
                    setNotice(t(lang, "tdvapp.draftSaved"));
                    setScreen("home");
                  }}
                >
                  {t(lang, "tdvapp.draftYes")}
                </button>
              </>
            )}
            {sheet === "voucher" && (
              <>
                <h2>{t(lang, "tdvapp.voucherTitle")}</h2>
                {promoChecking ? <p>{t(lang, "tdvapp.voucherChecking")}</p> : null}
                {voucherItems.map(({ promo, eligible, discount: d, reason }) => (
                  <div key={promo.id} className="tdv-voucher-row">
                    <div>
                      <strong>{lang === "en" ? promo.title_en || promo.title : promo.title}</strong>
                      <span>{lang === "en" ? promo.serviceLabel_en || promo.serviceLabel : promo.serviceLabel}</span>
                      {!eligible && reason ? <span>{reason}</span> : null}
                      {!eligible && !reason ? <span>{t(lang, "tdvapp.voucherUnavailable")}</span> : null}
                    </div>
                    {promoId === promo.id ? (
                      <button type="button" className="tdv-sheet-btn tdv-sheet-btn--ghost" onClick={() => setPromoId(null)}>
                        {t(lang, "tdvapp.voucherRemove")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="tdv-sheet-btn"
                        disabled={!eligible}
                        onClick={() => { setPromoId(promo.id); closeSheet(); }}
                      >
                        {t(lang, "tdvapp.voucherUse")}{eligible && d ? ` · -Rp${d.toLocaleString("id-ID")}` : ""}
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className="tdv-sheet-btn tdv-sheet-btn--ghost" onClick={closeSheet}>
                  {t(lang, "tdvapp.friendCancel")}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <style jsx>{`
        .tdv-app { min-height: 100dvh; }
        .tdv-notice { position: fixed; left: 16px; right: 16px; top: calc(12px + env(safe-area-inset-top)); z-index: 90; background: #10203f; color: #fff; border-radius: 14px; padding: 12px 14px; font-size: 14px; }
        .tdv-scrim { position: fixed; inset: 0; z-index: 80; background: rgba(8, 18, 40, .55); display: flex; align-items: flex-end; justify-content: center; }
        .tdv-sheet { width: min(560px, 100%); max-height: 88dvh; overflow-y: auto; touch-action: pan-y; overscroll-behavior: contain; background: var(--card, #fff); color: var(--text, #10203f); border-radius: 24px 24px 0 0; padding: 10px 18px calc(18px + env(safe-area-inset-bottom)); }
        .tdv-sheet-handle { width: 44px; height: 5px; border-radius: 999px; background: #cbd5e1; margin: 2px auto 14px; }
        .tdv-sheet h2 { font-size: 19px; font-weight: 700; text-align: left; margin: 0 0 8px; }
        .tdv-sheet p { font-size: 14px; line-height: 1.5; color: var(--muted, #64748b); }
        .tdv-sheet-btn { width: 100%; min-height: 50px; border: 0; border-radius: 999px; margin-top: 12px; background: linear-gradient(90deg, #274ba7, #1b9bff); color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
        .tdv-sheet-btn--ghost { background: transparent; color: #274ba7; border: 1px solid #dbe7fb; }
        .tdv-sheet-btn:disabled { opacity: .45; }
        .tdv-voucher-row { display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid #e3eaf6; }
        .tdv-voucher-row div { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
        .tdv-voucher-row .tdv-sheet-btn { width: auto; padding: 0 18px; margin-top: 0; flex: none; }
      `}</style>
    </div>
  );
}
