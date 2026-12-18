"use client";

// Perangkai T-Delivere customer (Andrea 11 Des 2026 23:57 WIB):
// Beranda -> pilih lokasi -> Detail pengiriman -> Ringkasan,
// 100% pola pratinjau, layar penuh tanpa menu bawah. Data asli:
// alamat tersimpan, tujuan terakhir, rute TomTom, quote tarif
// server, voucher server, order sungguhan pola QuickOrder.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "./LanguageProvider";
import { getAccount, getSession, syncSessionFromServer } from "../lib/dashboard";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { locatePrecise, readPrecisePickup, routeVia, savePrecisePickup } from "../lib/tomtom";
import { PROMOS, findPromo, promoAppliesToService, promoMeetsMinOrder, calculateDiscount } from "../lib/promos";
import { fetchSavedPlaces } from "./savedPlaces";
import TDelivereHome from "./TDelivereHome";
import TDelivereLocation from "./TDelivereLocation";
import TDelivereDetail from "./TDelivereDetail";
import TDelivereSummary from "./TDelivereSummary";
import SearchingDriverScreen from "./SearchingDriverScreen";
import {
  TDV_SERVICES,
  eligibleServices,
  fetchQuotes,
  submitDelivereOrder,
  saveDraft,
  loadDraft,
  clearDraft,
  loadRecentPlaces,
  saveRecentPlace,
} from "../lib/tdelivere-client";

const APP_FEE = 2000;
const MAX_STOPS = 5;

function placeOf(p) {
  if (!p) return null;
  const lat = Number(p.lat);
  const lng = Number(p.lng ?? p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    address: p.address || p.label || p.name || "",
    label: p.label || p.name || "",
    lat, lng,
    mine: Boolean(p.mine),
    accuracy: Number.isFinite(Number(p.accuracy)) ? Number(p.accuracy) : null,
  };
}

export default function TDelivereApp() {
  const { lang, t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const svcParam = searchParams.get("svc");

  const [authed, setAuthed] = useState(null);
  const [screen, setScreen] = useState("home");
  const [searching, setSearching] = useState(null); // home|pickup|destination|stop|detail|summary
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
  const [walletBalance, setWalletBalance] = useState(null); // null = belum diketahui
  const [pickupLocating, setPickupLocating] = useState(false); // GPS default jemput
  const routeSeq = useRef(0);
  const submitLock = useRef(false);
  const autoSheetRef = useRef(false);
  const autoSheetShownRef = useRef(false); // sheet otomatis hanya sekali per isian
  const preferredServiceRef = useRef(selectedService); // pilihan manual pengguna
  const autoSwitchedRef = useRef(false); // layanan diganti sistem (berat/jarak)
  const draftDiscardedRef = useRef(false); // "Gak usah" -> jangan hidupkan draf lagi
  const pickupRef = useRef(null); // jangan timpa jemput manual oleh GPS lambat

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

  useEffect(() => { pickupRef.current = pickup; }, [pickup]);

  // Titik jemput awal: draf bila ada; tanpa jemput draf, default
  // "Lokasi saya" seperti wizard/Beranda — cache presisi Beranda
  // (maks 5 menit) bila segar, selain itu GPS presisi + nama jalan
  // asli (locatePrecise). Ditolak/gagal -> tetap kosong, baris
  // jemput bisa diklik manual; tidak mengarang alamat. Jemput
  // manual/draf tidak pernah ditimpa hasil GPS yang lambat.
  useEffect(() => {
    setRecentPlaces(loadRecentPlaces());
    const draft = loadDraft();
    if (draft && (draft.pickup || draft.destination)) {
      setPickup(placeOf(draft.pickup));
      setDestination(placeOf(draft.destination));
      setStops(Array.isArray(draft.stops) ? draft.stops.map(placeOf).filter(Boolean) : []);
      if (draft.size) setSize(draft.size);
      if (draft.recipient) setRecipient(draft.recipient);
      if (typeof draft.codeEnabled === "boolean") setCodeEnabled(draft.codeEnabled);
      if (TDV_SERVICES.some((s) => s.id === draft.selectedService)) {
        setSelectedService(draft.selectedService);
        preferredServiceRef.current = draft.selectedService;
      }
      const draftPromo = draft.promoId ? findPromo(draft.promoId) : null;
      if (draftPromo && promoAppliesToService(draftPromo, "dmotor")) setPromoId(draftPromo.id);
      // QRIS belum tersedia (sama T-Bike): draf lama yang menyimpan
      // QRIS tidak lagi diterima — beralih ke Tunai + pemberitahuan,
      // pola yang sama dengan saldo tidak cukup di bawah.
      if (draft.paymentMethod === "QRIS") {
        setPaymentMethod("Tunai");
        setNotice(t("tdvapp.qrisUnavailable"));
      } else if (["Tunai", "Saldo"].includes(draft.paymentMethod)) {
        setPaymentMethod(draft.paymentMethod);
      }
      if (draft.pickup) return;
    }
    const precise = readPrecisePickup();
    if (precise) {
      setPickup({
        address: precise.label || "", label: precise.short || precise.label || "",
        lat: precise.lat, lng: precise.lon, mine: true,
        accuracy: Number.isFinite(Number(precise.accuracy)) ? Number(precise.accuracy) : null,
      });
      return;
    }
    let cancelled = false;
    setPickupLocating(true);
    locatePrecise(t("tdelivere.myLocation")).then((res) => {
      if (cancelled) return;
      setPickupLocating(false);
      if (!res?.place || pickupRef.current || draftDiscardedRef.current) return;
      savePrecisePickup(res.place, res.accuracy);
      setPickup({
        address: res.place.label || "", label: res.place.short || res.place.label || "",
        lat: res.place.lat, lng: res.place.lon, mine: true, accuracy: res.accuracy,
      });
    }).catch(() => { if (!cancelled) setPickupLocating(false); });
    return () => { cancelled = true; };
    // Sekali saat masuk; lang hanya untuk label fallback GPS.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      setRecentPlaces((prev) => {
        const seenKeys = new Set(prev.map((x) => `${x.address}|${x.lat}|${x.lng}`));
        return [...prev, ...dests.filter((x) => !seenKeys.has(`${x.address}|${x.lat}|${x.lng}`))].slice(0, 8);
      });
    });
    return () => { cancelled = true; };
  }, [authed]);

  // Saldo asli dari server (GET /wallet, pola Beranda/Dompet).
  const loadWallet = useCallback(() => {
    apiFetch("/wallet", { headers: customerHeaders() }).then((r) => {
      if (!r.ok) return;
      const v = r.data?.balance ?? r.data?.saldo;
      if (Number.isFinite(Number(v))) setWalletBalance(Number(v));
    }).catch(() => {});
  }, []);
  useEffect(() => { if (authed) loadWallet(); }, [authed, loadWallet]);
  useEffect(() => { if (screen === "summary") loadWallet(); }, [screen, loadWallet]);

  // Simpan draf otomatis (mekanisme localStorage yang sama) supaya
  // reload/deploy tidak mengosongkan alamat jemput/tujuan.
  useEffect(() => {
    if (draftDiscardedRef.current) return;
    if (!pickup && !destination) return;
    saveDraft({ pickup, destination, stops, size, recipient, codeEnabled, selectedService, promoId, paymentMethod });
  }, [pickup, destination, stops, size, recipient, codeEnabled, selectedService, promoId, paymentMethod]);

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
    setRoute(null); // jarak/harga lama tidak tampil selama hitung ulang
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

  // Layanan terpilih tidak layak (berat/jarak) -> pindah ke
  // termurah yang layak DENGAN pemberitahuan; bila berat/jarak
  // kembali layak untuk pilihan semula, kembalikan + beri tahu.
  useEffect(() => {
    if (distanceKm == null) return;
    const preferred = preferredServiceRef.current;
    if (autoSwitchedRef.current && selectedService !== preferred && eligibility[preferred]?.ok) {
      autoSwitchedRef.current = false;
      setSelectedService(preferred);
      setNotice(t("tdvapp.serviceRestored").replace("{service}", TDV_SERVICES.find((x) => x.id === preferred)?.variant || preferred));
      return;
    }
    if (eligibility[selectedService]?.ok) return;
    const cheapest = TDV_SERVICES
      .filter((s) => eligibility[s.id]?.ok && quotes[s.id] != null)
      .sort((a, b) => quotes[a.id] - quotes[b.id])[0];
    if (cheapest && cheapest.id !== selectedService) {
      autoSwitchedRef.current = true;
      setNotice(
        t("tdvapp.serviceSwitched")
          .replace("{from}", TDV_SERVICES.find((x) => x.id === selectedService)?.variant || selectedService)
          .replace("{to}", cheapest.variant),
      );
      setSelectedService(cheapest.id);
    }
  }, [eligibility, quotes, selectedService, distanceKm, lang]);

  // Pemberitahuan hilang sendiri supaya tidak menutupi layar terus.
  useEffect(() => {
    if (!notice) return undefined;
    const id = setTimeout(() => setNotice(""), 7000);
    return () => clearTimeout(id);
  }, [notice]);

  function onSelectServiceManual(id) {
    preferredServiceRef.current = id;
    autoSwitchedRef.current = false;
    setSelectedService(id);
  }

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

  const saldoInsufficient = walletBalance != null && total != null && walletBalance < total;
  useEffect(() => {
    if (paymentMethod === "Saldo" && saldoInsufficient) {
      setPaymentMethod("Tunai");
      setNotice(t("tdvapp.saldoInsufficient"));
    }
  }, [paymentMethod, saldoInsufficient, lang]);

  // QRIS belum tersedia: pilihan QRIS ditolak dan diganti Tunai
  // dengan pemberitahuan yang sama seperti saldo tidak cukup.
  function onPaymentChange(method) {
    if (method === "QRIS") {
      setPaymentMethod("Tunai");
      setNotice(t("tdvapp.qrisUnavailable"));
      return;
    }
    setPaymentMethod(method);
  }

  const swap = useCallback(() => {
    setPickup(destination);
    setDestination(pickup);
  }, [pickup, destination]);

  function goDetail(autoSheet, forceSheet = false) {
    // Sheet layanan otomatis hanya SEKALI sesudah tujuan pertama
    // dipilih; kembali ke Detail (dari Ringkasan/pencarian/tambah
    // tujuan) selalu tertutup. forceSheet = ketuk "Ganti" manual.
    autoSheetRef.current = forceSheet || (Boolean(autoSheet) && !autoSheetShownRef.current);
    if (autoSheetRef.current) autoSheetShownRef.current = true;
    setScreen("detail");
  }

  function rememberPlace(p) {
    draftDiscardedRef.current = false;
    setRecentPlaces(saveRecentPlace(p));
  }

  function onSelectPlace(place) {
    const p = placeOf(place);
    if (!p) return;
    rememberPlace(p);
    if (screen === "pickup") {
      setPickup(p);
      if (destination) goDetail(false);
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
    rememberPlace(p);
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

  const voucherItems = PROMOS.filter((p) => promoAppliesToService(p, selectedService)).map((p) => {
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
      // Sesudah order: tetap di peta mencari driver pola video
      // (Andrea 20:05 WIB) — BUKAN diarahkan ke Aktivitas.
      setSearching({ orderId, dispatchFailed: Boolean(result.dispatchError) });
      setScreen("searching");
    } catch (err) {
      setSubmitError(err?.message && err.message !== "no-order" ? err.message : t("tdvapp.orderFailed"));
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

  if (screen === "searching" && searching) {
    const svc = TDV_SERVICES.find((x) => x.id === selectedService);
    return (
      <SearchingDriverScreen
        orderId={searching.orderId}
        pickup={pickup}
        destination={destination}
        chipLabel={svc ? `T-Delivere \u00b7 ${svc.name || svc.variant || ""}` : "T-Delivere"}
        vehicleKind="package"
        paymentLabel={paymentMethod}
        total={total}
        discount={discount}
        appFee={APP_FEE}
        dispatchFailed={searching.dispatchFailed}
        onRetryDispatch={async () => {
          const r = await apiFetch("/dispatch", { method: "POST", headers: customerHeaders(), body: { order_id: searching.orderId } }).catch(() => null);
          if (r?.ok) setSearching((prev) => ({ ...prev, dispatchFailed: false }));
        }}
        onAssigned={(o) => router.push(`/dashboard/aktivitas?order=${encodeURIComponent(o.id)}`)}
        onGoHome={() => router.push("/beranda")}
      />
    );
  }

  return (
    <div className="tdv-app">
      {notice ? <div className="tdv-notice" role="status">{notice}</div> : null}
      {createdOrderId && submitError ? (
        <div className="tdv-notice" role="alert">
          {submitError}{" "}
          <a href="/dashboard/aktivitas" style={{ color: "inherit", fontWeight: 700, textDecoration: "underline" }}>{t("tdvapp.viewActivity")}</a>
        </div>
      ) : null}
      {screen === "home" && (
        <TDelivereHome
          lang={lang}
          pickup={pickup}
          destination={destination}
          recentPlaces={recentPlaces}
          savedPlaces={savedPlaces}
          vouchers={PROMOS.filter((p) => promoAppliesToService(p, "dmotor"))}
          onBack={() => router.push("/beranda")}
          pickupLocating={pickupLocating}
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
          pickupLocating={pickupLocating}
          onSwitchMode={(m) => setScreen(m)}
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
          fares={fares}
          appliedPromo={promoApplies ? appliedPromo : null}
          quotesState={quotesState}
          eligibility={eligibility}
          selectedService={selectedService}
          onSelectService={onSelectServiceManual}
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
          onAutoOpenSheetConsumed={() => { autoSheetRef.current = false; }}
          onContinue={() => {
            if (!size) { setNotice(t("tdvapp.needSize")); return; }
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
          senderName={user.name}
          walletBalance={walletBalance}
          codeEnabled={codeEnabled}
          fare={fare}
          appFee={APP_FEE}
          discount={discount}
          total={total}
          voucher={promoApplies ? appliedPromo : null}
          onOpenVoucher={openVoucher}
          paymentMethod={paymentMethod}
          onPaymentChange={onPaymentChange}
          submitting={submitting}
          error={submitError}
          createdOrderId={createdOrderId}
          onBack={() => setScreen("detail")}
          onChangeService={() => goDetail(false, true)}
          onSubmit={onSubmit}
        />
      )}

      {sheet && (
        <div className="tdv-scrim" onClick={closeSheet}>
          <div className="tdv-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="tdv-sheet-handle" />
            {sheet === "friend" && (
              <>
                <h2>{t("tdvapp.friendTitle")}</h2>
                <p>{t("tdvapp.friendBody")}</p>
                <button type="button" className="tdv-sheet-btn" onClick={closeSheet}>
                  {t("tdvapp.friendCancel")}
                </button>
              </>
            )}
            {sheet === "draft" && (
              <>
                <h2>{t("tdvapp.draftTitle")}</h2>
                <p>{t("tdvapp.draftBody")}</p>
                <button
                  type="button"
                  className="tdv-sheet-btn tdv-sheet-btn--ghost"
                  onClick={() => {
                    // "Gak usah" = benar-benar bersih: draf dihapus
                    // dan semua isian sesi ini dikosongkan; draf
                    // otomatis tidak menghidupkannya lagi sampai
                    // pengguna memilih alamat baru.
                    draftDiscardedRef.current = true;
                    clearDraft();
                    setPickup(null);
                    setDestination(null);
                    setStops([]);
                    setSize(null);
                    setRecipient({ name: "", phone: "", note: "" });
                    setCodeEnabled(false);
                    setPromoId(null);
                    setPaymentMethod("Tunai");
                    setSelectedService("dmotor");
                    preferredServiceRef.current = "dmotor";
                    autoSwitchedRef.current = false;
                    autoSheetShownRef.current = false;
                    autoSheetRef.current = false;
                    closeSheet();
                    setScreen("home");
                  }}
                >
                  {t("tdvapp.draftNo")}
                </button>
                <button
                  type="button"
                  className="tdv-sheet-btn"
                  onClick={() => {
                    draftDiscardedRef.current = false;
                    saveDraft({ pickup, destination, stops, size, recipient, codeEnabled, selectedService, promoId, paymentMethod });
                    closeSheet();
                    setNotice(t("tdvapp.draftSaved"));
                    setScreen("home");
                  }}
                >
                  {t("tdvapp.draftYes")}
                </button>
              </>
            )}
            {sheet === "voucher" && (
              <>
                <h2>{t("tdvapp.voucherTitle")}</h2>
                {promoChecking ? <p>{t("tdvapp.voucherChecking")}</p> : null}
                {voucherItems.map(({ promo, eligible, discount: d, reason }) => (
                  <div key={promo.id} className="tdv-voucher-row">
                    <div>
                      <strong>{lang === "en" ? promo.title_en || promo.title : promo.title}</strong>
                      <span>{lang === "en" ? promo.serviceLabel_en || promo.serviceLabel : promo.serviceLabel}</span>
                      {!eligible && reason ? <span>{reason}</span> : null}
                      {!eligible && !reason ? <span>{t("tdvapp.voucherUnavailable")}</span> : null}
                    </div>
                    {promoId === promo.id ? (
                      <button type="button" className="tdv-sheet-btn tdv-sheet-btn--ghost" onClick={() => setPromoId(null)}>
                        {t("tdvapp.voucherRemove")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="tdv-sheet-btn"
                        disabled={!eligible}
                        onClick={() => { setPromoId(promo.id); closeSheet(); }}
                      >
                        {t("tdvapp.voucherUse")}{eligible && d ? ` · -Rp${d.toLocaleString("id-ID")}` : ""}
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className="tdv-sheet-btn tdv-sheet-btn--ghost" onClick={closeSheet}>
                  {t("tdvapp.friendCancel")}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <style jsx>{`
        .tdv-app { min-height: 100dvh; }
        .tdv-notice { position: fixed; left: 16px; right: 16px; top: calc(12px + env(safe-area-inset-top)); z-index: 90; background: var(--rb-cta, #111111); color: var(--rb-on-cta, #ffffff); border-radius: 14px; padding: 12px 14px; font-size: 14px; }
        .tdv-scrim { position: fixed; inset: 0; z-index: 80; background: rgba(0, 0, 0, .45); display: flex; align-items: flex-end; justify-content: center; }
        .tdv-sheet { width: min(560px, 100%); max-height: 88dvh; overflow-y: auto; touch-action: pan-y; overscroll-behavior: contain; background: var(--card, #ffffff); color: var(--ink, #111111); border-top: 1px solid var(--line, #e9e9e9); border-radius: 24px 24px 0 0; padding: 10px 18px calc(18px + env(safe-area-inset-bottom)); }
        .tdv-sheet-handle { width: 44px; height: 5px; border-radius: 999px; background: var(--line, #e9e9e9); margin: 2px auto 14px; }
        .tdv-sheet h2 { font-size: 19px; font-weight: 700; text-align: left; margin: 0 0 8px; }
        .tdv-sheet p { font-size: 14px; line-height: 1.5; color: var(--muted, #5f5f5f); }
        .tdv-sheet-btn { width: 100%; min-height: 54px; border: 0; border-radius: 14px; margin-top: 12px; background: var(--rb-cta, #111111); color: var(--rb-on-cta, #ffffff); font: inherit; font-weight: 700; cursor: pointer; }
        .tdv-sheet-btn--ghost { background: transparent; color: var(--ink, #111111); border: 1px solid var(--line, #e9e9e9); }
        .tdv-sheet-btn:disabled { opacity: .45; }
        .tdv-voucher-row { display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid var(--line, #e9e9e9); }
        .tdv-voucher-row div { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
        .tdv-voucher-row .tdv-sheet-btn { width: auto; padding: 0 18px; margin-top: 0; flex: none; }
      `}</style>
    </div>
  );
}
