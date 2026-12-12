"use client";
import { useEffect, useRef, useState } from "react";
import { rupiah, SERVICES_PUBLIC, APP_FEE } from "../lib/services-public";
import { apiFetch, driverHeaders, formatDateTime } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";
import { driverDict } from "../lib/i18n/driver";
import { FakeOrderWarning } from "./FakeOrder";
import { sheetCapPx, clampSheetHeight, workDetail, hasWorkDetail } from "../lib/tinulung-driver-trip";

// Bagian driver dari satu order/tawaran — cermin rumus server
// splitDriverShare() di app/lib/tinulung-fare.js: (100 − komisi)%
// dari TARIF PENUH sebelum diskon voucher, Math.round. Modul server
// itu tidak bisa diimpor ke klien (menarik driver database `pg` ke
// bundle browser), jadi rumusnya disalin persis di sini. Komisi
// fallback klien: layanan biasa 5%, T-Delivere besar
// (Pickup/Box/Van/Engkel/CDD/Fuso) 10% — hanya dipakai bila payload
// server tidak mengirim driver_share; konstanta tarif base/perKm
// TIDAK ada di klien (temuan audit 8).
// Urutan dasar tarif: driver_share dari payload bila server
// mengirimnya → fare.total / fare_snapshot.total (tarif penuh sebelum
// voucher, ada di payload order) → fallback total_fare dikurangi
// biaya jasa aplikasi Rp2.000 dan total makanan T-Food (payload
// tawaran saat ini belum meneruskan tarif penuh; fallback ini sama
// dengan jaring pengaman orderFullFare() di server, hanya bisa
// meremehkan bagian driver bila ada voucher — tidak pernah melebihkan).
const BIG_DELIVERY_IDS = new Set(["dpickup", "dbox", "dvan", "dcde", "dcdd", "dfuso"]);

export function driverShareFor(o) {
  if (!o) return null;
  const direct = o.driver_share ?? o.driver_amount;
  if (direct != null && Number.isFinite(Number(direct))) return Math.round(Number(direct));
  let snap = o.fare_snapshot ?? null;
  if (typeof snap === "string") {
    try { snap = JSON.parse(snap); } catch { snap = null; }
  }
  let full = Number(o.fare?.total ?? snap?.total ?? snap?.promo?.total_before_discount ?? o.full_fare);
  if (!Number.isFinite(full) || full <= 0) {
    const total = Number(o.total_fare);
    if (!Number.isFinite(total) || total <= 0) return null;
    const food = Number(o.food_order?.total ?? o.food_total ?? 0) || 0;
    full = Math.max(0, total - APP_FEE - food);
  }
  const svc =
    SERVICES_PUBLIC.find((s) => s.name === o.service_type && s.variant === o.variant) ||
    SERVICES_PUBLIC.find((s) => s.variant === o.variant) ||
    null;
  const commission = BIG_DELIVERY_IDS.has(svc?.id) ? 10 : 5;
  return Math.round(full * (1 - commission / 100));
}

// Bunyi + getar tawaran baru saat aplikasi terbuka (klaster A poin 5):
// dua nada pendek WebAudio oscillator (tanpa file eksternal) +
// navigator.vibrate pola singkat. AudioContext hanya dibuat/dilanjutkan
// setelah interaksi pertama driver (kebijakan autoplay browser) —
// primeOfferAlert() dipanggil dashboard saat ketukan pertama / toggle
// ONLINE. Bila belum pernah ada interaksi, bunyi dilewati diam-diam
// (getar tetap dicoba); tawaran berikutnya setelah interaksi berbunyi.
let offerAudioCtx = null;
export function primeOfferAlert() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!offerAudioCtx) offerAudioCtx = new AC();
    if (offerAudioCtx.state === "suspended") offerAudioCtx.resume().catch(() => {});
  } catch { /* audio tidak tersedia — abaikan */ }
}
function playOfferAlert() {
  try { navigator.vibrate?.([220, 110, 220]); } catch { /* abaikan */ }
  const ctx = offerAudioCtx;
  if (!ctx || ctx.state !== "running") return;
  try {
    const t0 = ctx.currentTime;
    [880, 1174.66].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = t0 + i * 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.18);
    });
  } catch { /* abaikan */ }
}

// Sisa waktu tawaran dari seconds_left server (klaster A poin 8):
// dihitung mundur dari saat respons polling diterima (jam monotonik
// performance.now), disinkron ulang tiap polling — bukan dari jam HP
// mentah (expires_at vs Date.now) yang bisa meleset bila jam HP salah.
// Fallback expires_at hanya bila server lama tidak mengirim seconds_left.
function offerRemainMs(o, nowPerf, nowWall) {
  if (o.seconds_left != null && Number.isFinite(Number(o.seconds_left)) && o._received_perf != null) {
    return Number(o.seconds_left) * 1000 - (nowPerf - o._received_perf);
  }
  return new Date(o.expires_at).getTime() - nowWall;
}

// Label metode bayar untuk chip tawaran/trip: Tunai / Saldo / QRIS.
// Nilai tak dikenal ditampilkan apa adanya dari payload.
export function paymentChipLabel(method, td) {
  const m = String(method || "").trim().toLowerCase();
  if (!m) return null;
  if (m === "tunai" || m === "cash") return td("drv.offer.payCash");
  if (m === "saldo" || m === "balance" || m === "wallet") return td("drv.offer.payBalance");
  if (m === "qris") return td("drv.offer.payQris");
  return method;
}

// Sheet bawah driver yang bisa digeser — pola pratinjau persis
// (audit paritas 12 Des 2026): tinggi sheet yang berubah antara
// PENUH (semua isi) dan RINGKAS (peekHeight px: pegangan + kepala
// sheet + kaki berisi tombol aksi utama tetap terlihat; bagian
// tengah menyusut dan bisa digulir sendiri saat penuh). Bukan lagi
// translateY yang menyembunyikan tombol aksi di bawah layar saat
// ringkas. Ketuk pegangan = toggle snap; seretan mengikuti jari
// (pointer events), lepas = snap terdekat/searah lemparan. Tinggi
// terlihat dilaporkan ke induk lewat onVisibleHeight supaya tombol
// bulan/target/SOS + bubble toast mengikuti sheet.
export function DriverSheet({ peekHeight = 200, onVisibleHeight, ariaLabel, forceFullKey = 0, head = null, foot = null, children }) {
  const [snap, setSnap] = useState("full");
  const [fullHeight, setFullHeight] = useState(0);
  const [dragHeight, setDragHeight] = useState(null); // tinggi saat menyeret
  // Cap viewport VISUAL (temuan audit 8): toolbar/keyboard Safari
  // mengecilkan visualViewport tanpa mengubah layout — sheet dan
  // tinggi yang dilaporkan ke induk (tombol bulan/target/SOS/bubble
  // mengikuti angka ini) tidak boleh melewati cap, selain itu tombol
  // melayang terdorong keluar layar atas.
  const [capPx, setCapPx] = useState(Infinity);
  useEffect(() => {
    const apply = () =>
      setCapPx(sheetCapPx(window.visualViewport?.height || window.innerHeight));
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
  const sheetRef = useRef(null);
  const bodyRef = useRef(null);
  // Induk bisa memaksa sheet penuh (mis. tombol Chat ditekan).
  useEffect(() => { if (forceFullKey > 0) setSnap("full"); }, [forceFullKey]);
  const dragRef = useRef(null); // {startY, startHeight, moved}

  // Tinggi penuh = tinggi alami isi (kepala + badan + kaki + padding),
  // dibatasi CSS max-height sheet. Diukur dari scrollHeight badan
  // supaya tetap benar saat sheet sedang ringkas/terpotong.
  useEffect(() => {
    const el = sheetRef.current;
    const body = bodyRef.current;
    if (!el || !body || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const fixed = el.offsetHeight - body.offsetHeight;
      setFullHeight(fixed + body.scrollHeight);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(body);
    measure();
    return () => ro.disconnect();
  }, []);

  const cappedFull = Math.min(fullHeight, capPx);
  const peek = Math.min(peekHeight, cappedFull || peekHeight, capPx);
  const rawHeight =
    dragHeight != null ? dragHeight : snap === "peek" ? peek : fullHeight;
  const height =
    fullHeight > 0
      ? clampSheetHeight({ height: rawHeight, peek, cap: capPx })
      : rawHeight;

  useEffect(() => {
    if (onVisibleHeight) onVisibleHeight(Math.max(0, height));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height]);

  useEffect(() => () => { if (onVisibleHeight) onVisibleHeight(0); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  function onPointerDown(e) {
    dragRef.current = { startY: e.clientY, startHeight: height, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    if (Math.abs(dy) > 6) d.moved = true;
    if (d.moved) {
      setDragHeight(
        clampSheetHeight({ height: d.startHeight - dy, peek, cap: Math.min(fullHeight, capPx) }),
      );
    }
  }
  function onPointerUp() {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (!d.moved) {
      // Ketuk pegangan: toggle ringkas/penuh.
      setSnap((s) => (s === "full" ? "peek" : "full"));
      setDragHeight(null);
      return;
    }
    setSnap(dragHeight != null && dragHeight < (cappedFull + peek) / 2 ? "peek" : "full");
    setDragHeight(null);
  }

  return (
    <section
      ref={sheetRef}
      className={"drv2-sheet" + (snap === "peek" && dragHeight == null ? " is-peek" : "") + (dragHeight != null ? " is-dragging" : "")}
      style={{
        height: fullHeight > 0 ? `${height}px` : undefined,
        maxHeight: Number.isFinite(capPx) ? `${capPx}px` : undefined,
        transition: dragHeight != null ? "none" : undefined,
      }}
      aria-label={ariaLabel}
    >
      <div
        className="drv2-handle-zone"
        role="button"
        tabIndex={0}
        aria-expanded={snap === "full"}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setSnap((s) => (s === "full" ? "peek" : "full"));
          }
        }}
      >
        <span className="drv2-handle" aria-hidden="true" />
      </div>
      {head && <div className="drv2-sheet-head">{head}</div>}
      <div className="drv2-sheet-body" ref={bodyRef}>{children}</div>
      {foot && <div className="drv2-sheet-foot">{foot}</div>}
    </section>
  );
}

// Detail pekerjaan (temuan audit 6): nama toko/warung, daftar
// belanja/item, berat paket, nama guest, catatan, talangan T-Food
// Tunai. compact=true di kartu tawaran (ringkasan sebelum accept —
// tanpa nomor HP siapa pun, harga item tidak ditampilkan);
// compact=false di sheet trip sesudah accept (item lengkap dengan
// harga/subtotal bila payload membawanya, daftar belanja utuh).
// showCashAdvance=false di sheet trip karena kotak uang T-Food Tunai
// di sana sudah menampilkan talangan + tunai diterima lebih lengkap.
export function WorkDetailBlock({ order, td, lang, compact = false, showCashAdvance = true }) {
  const d = workDetail(order);
  if (!hasWorkDetail(d)) return null;
  const kgText =
    d.packageWeightKg != null
      ? lang === "en"
        ? String(d.packageWeightKg)
        : String(d.packageWeightKg).replace(".", ",")
      : null;
  const itemsLine = d.foodItems.map((it) => `${it.qty}× ${it.nama}`).join(", ");
  return (
    <div className={"drv2-work" + (compact ? " is-compact" : "")}>
      <p className="drv2-food-title">{td("drv.work.title")}</p>
      {d.guestName && <p>{td("drv.work.guest", { name: d.guestName })}</p>}
      {d.scheduledAt && (
        <p>{td("drv.work.scheduled", { when: formatDateTime(d.scheduledAt, lang) })}</p>
      )}
      {d.merchantName && <p>{td("drv.offer.foodAt", { merchant: d.merchantName })}</p>}
      {d.storeName && <p>{td("drv.work.store", { store: d.storeName })}</p>}
      {d.foodItems.length > 0 &&
        (compact ? (
          <p>{td("drv.offer.foodItems", { items: itemsLine })}</p>
        ) : (
          <ul className="drv2-work-items">
            {d.foodItems.map((it, i) => (
              <li key={i}>
                <span>{it.qty}× {it.nama}</span>
                {(it.subtotal != null || it.harga != null) && (
                  <span>{rupiah(it.subtotal ?? it.harga * it.qty)}</span>
                )}
              </li>
            ))}
          </ul>
        ))}
      {d.shoppingList && (
        <p className={compact ? "drv2-work-clamp" : "drv2-work-list"}>
          {td("drv.work.shoppingList", { list: d.shoppingList })}
        </p>
      )}
      {d.goodsEstimate != null && (
        <p>{td("drv.work.goodsEstimate", { amount: rupiah(d.goodsEstimate) })}</p>
      )}
      {!compact && d.goodsActual != null && (
        <p>{td("drv.work.goodsActual", { amount: rupiah(d.goodsActual) })}</p>
      )}
      {kgText != null && <p>{td("drv.work.packageWeight", { kg: kgText })}</p>}
      {d.foodNote && <p>{td("drv.work.foodNote", { note: d.foodNote })}</p>}
      {d.foodTotal != null && d.foodTotal > 0 && (
        <p>{td("drv.work.foodTotal", { amount: rupiah(d.foodTotal) })}</p>
      )}
      {showCashAdvance && d.cashAdvance != null && (
        <p><strong>{td("drv.work.cashAdvance", { amount: rupiah(d.cashAdvance) })}</strong></p>
      )}
    </div>
  );
}

// Kartu tawaran order untuk driver — sheet bawah gaya pratinjau
// (11 Des 2026): label BAGIAN KAMU + tarif bagian driver sangat
// besar, bar timer 30 detik menyusut, jemput titik biru → tujuan pin
// merah garis titik-titik, chip layanan/jarak/estimasi/metode bayar,
// Tolak outline + Terima gradasi berlabel detikan. Dipolling tiap
// 5 detik; Terima/Tolak -> POST /api/tinulung/dispatch/[attemptId]/respond.
// Rating customer hanya tampil bila payload tawaran membawanya
// (customer_rating/rating_avg) — tidak dikarang. Nomor HP penumpang
// tidak ditampilkan (hanya nama).
export default function DriverOfferCard({ onRespond, onBubble, onVisibleHeight, onTopUp, suppressed = false, bannerOnly = false, onOpenOffer, active = true }) {
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [offers, setOffers] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [nowPerf, setNowPerf] = useState(() =>
    typeof performance !== "undefined" ? performance.now() : 0,
  );
  const [busyId, setBusyId] = useState(null);
  // attempt_id yang sudah diumumkan (bunyi/getar) — polling ulang
  // tawaran yang sama tidak berbunyi lagi; hanya tawaran baru.
  const announcedRef = useRef(new Set());
  // Kunci sinkron anti klik-ganda + attempt yang sudah dijawab:
  // polling 5 detik tidak boleh menghidupkan lagi tawaran yang baru
  // diterima/ditolak (audit 12 Des 2026).
  const respondingRef = useRef(false);
  const answeredRef = useRef(new Set());

  // Polling tawaran HANYA saat driver bisa menerima (ONLINE, tanpa
  // trip aktif — prop active dari dashboard; performa 12 Des 2026).
  // Sebelumnya 12x/menit terus-menerus termasuk OFFLINE/trip, plus
  // jam render 4x/detik selamanya. Saat active menyala lagi (toggle
  // ONLINE / trip selesai) load() langsung jalan, jadi tawaran tetap
  // cepat masuk. Respons identik tidak memicu render ulang.
  const offersSigRef = useRef("");
  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    let inFlight = false;
    async function load() {
      // Tab tersembunyi: jangan polling; saat kembali terlihat,
      // visibilitychange di bawah langsung memuat + menyinkron timer.
      if (inFlight) return;
      if (typeof document !== "undefined" && document.hidden) return;
      inFlight = true;
      const r = await apiFetch("/dispatch/offers", { headers: driverHeaders() });
      inFlight = false;
      if (cancelled) return;
      if (r.ok) {
        const list = (Array.isArray(r.data?.offers) ? r.data.offers : []).filter((o) => !answeredRef.current.has(o.attempt_id));
        const sig = list
          .map((o) => `${o.attempt_id}:${o.expires_at ?? ""}:${o.can_accept === false ? 0 : 1}:${o.shortfall ?? ""}`)
          .join(",");
        if (sig === offersSigRef.current) return;
        offersSigRef.current = sig;
        const receivedPerf =
          typeof performance !== "undefined" ? performance.now() : 0;
        setOffers(list.map((o) => ({ ...o, _received_perf: receivedPerf })));
        setNowPerf(receivedPerf);
        setNow(Date.now());
      }
    }
    load();
    const poll = setInterval(load, 5000);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active]);

  // Jam 250 ms supaya bar timer menyusut halus — hanya selama ada
  // tawaran tampil; tanpa tawaran tidak ada render berkala sama sekali.
  const hasOffers = offers.length > 0;
  useEffect(() => {
    if (!active || !hasOffers) return undefined;
    const clock = setInterval(() => {
      setNow(Date.now());
      setNowPerf(typeof performance !== "undefined" ? performance.now() : 0);
    }, 250);
    return () => clearInterval(clock);
  }, [active, hasOffers]);

  async function respond(offer, action) {
    if (respondingRef.current) return;
    respondingRef.current = true;
    setBusyId(offer.attempt_id);
    const r = await apiFetch(`/dispatch/${offer.attempt_id}/respond`, {
      method: "POST",
      headers: driverHeaders(),
      body: { action },
    });
    respondingRef.current = false;
    setBusyId(null);
    if (r.ok) answeredRef.current.add(offer.attempt_id);
    const result = String(r.data?.result || "").toUpperCase();
    if (r.ok && (result === "TIMEOUT" || result === "EXPIRED")) {
      // Tawaran sudah kedaluwarsa di server saat Terima/Tolak ditekan:
      // bubble jujur "Tawaran kedaluwarsa", bukan "diterima".
      setOffers((list) => list.filter((o) => o.attempt_id !== offer.attempt_id));
      if (onBubble) onBubble(td("drv.offer.expired"));
      if (onRespond) onRespond(r.data);
    } else if (r.ok && action === "ACCEPT" && result && result !== "ACCEPTED") {
      setOffers((list) => list.filter((o) => o.attempt_id !== offer.attempt_id));
      if (onBubble) onBubble(td("drv.offer.unavailable"));
      if (onRespond) onRespond(r.data);
    } else if (r.ok) {
      setOffers((list) => list.filter((o) => o.attempt_id !== offer.attempt_id));
      if (onBubble) onBubble(action === "ACCEPT" ? td("drv.offer.accepted") : td("drv.offer.rejected"));
      if (onRespond) onRespond(r.data);
    } else if (
      action === "ACCEPT" &&
      (r.status === 402 ||
        /INSUFFICIENT_DRIVER_BALANCE/i.test(
          String(r.error || r.data?.code || r.data?.error || ""),
        ))
    ) {
      // Saldo kurang (402): kunci Terima di kartu ini juga (detikan
      // tetap jalan) dan tampilkan kekurangan persis dari server.
      const d = r.data?.data || r.data || {};
      const shortfall = Number(d.shortfall ?? offer.shortfall) || 0;
      setOffers((list) =>
        list.map((x) =>
          x.attempt_id === offer.attempt_id
            ? {
                ...x,
                can_accept: false,
                shortfall,
                driver_wallet: d.wallet ?? x.driver_wallet,
                driver_bonus: d.bonus ?? x.driver_bonus,
              }
            : x,
        ),
      );
      if (onBubble)
        onBubble(td("drv.offer.insufficient", { amount: rupiah(shortfall) }));
    } else if (onBubble) {
      onBubble(
        r.error === "unavailable"
          ? td("drv.offer.unavailable")
          : td("drv.offer.failed", { error: r.error }),
      );
    }
  }

  // Tawaran kedaluwarsa hilang sendiri dari layar (server menandainya
  // TIMEOUT; polling berikutnya mengonfirmasi). Sisa waktu dari
  // seconds_left server, bukan jam HP mentah.
  const live = offers.filter((o) => offerRemainMs(o, nowPerf, now) > 0);
  const o = live[0] || null;

  // Umumkan tawaran baru (bunyi + getar) sekali per attempt_id, hanya
  // saat tawaran memang bisa dilihat/dibuka driver (tidak tertahan trip
  // aktif). Ringkasan selesai tidak menahan (suppressed hanya trip
  // aktif dari dashboard). Bila tawaran datang saat trip aktif lalu
  // trip berakhir dan tawaran masih hidup, pengumuman jalan saat itu.
  useEffect(() => {
    if (suppressed) return;
    const fresh = live.filter((x) => !announcedRef.current.has(x.attempt_id));
    if (fresh.length === 0) return;
    for (const x of fresh) announcedRef.current.add(x.attempt_id);
    playOfferAlert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.map((x) => x.attempt_id).join(","), suppressed]);

  useEffect(() => {
    if ((!o || bannerOnly) && onVisibleHeight) onVisibleHeight(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o?.attempt_id, bannerOnly]);

  // Saat trip aktif/OFFLINE sheet tawaran disembunyikan dan polling
  // berhenti (prop active); tawaran lama tidak ditampilkan basi.
  if (!o || suppressed || !active) return null;

  const totalMs = (Number(o.offer_timeout_seconds) || 30) * 1000;
  const remainMs = Math.max(0, offerRemainMs(o, nowPerf, now));
  const secondsLeft = Math.ceil(remainMs / 1000);
  const barPct = Math.min(100, (remainMs / totalMs) * 100);
  const share = driverShareFor(o);
  const ratingRaw = o.customer_rating ?? o.rating_avg;
  const rating = ratingRaw != null && Number(ratingRaw) > 0 ? Number(ratingRaw) : null;
  const minutesRaw = o.duration_min ?? o.eta_minutes;
  const minutes = minutesRaw != null && Number(minutesRaw) > 0 ? Math.round(Number(minutesRaw)) : null;
  const payLabel = paymentChipLabel(o.payment_method, td);
  // Syarat saldo driver (11 Des 2026): potongan Tinulung + status
  // Saldo+Saldo bonus cukup/tidak dari payload tawaran. Field lama
  // tanpa can_accept = perilaku lama (Terima aktif).
  const commission =
    o.commission_due != null && Number.isFinite(Number(o.commission_due))
      ? Number(o.commission_due)
      : null;
  const canAccept = o.can_accept !== false;
  const shortfall = Number(o.shortfall) || 0;
  const kmText =
    o.distance_km != null
      ? td("drv.offer.distanceKm", {
          km: lang === "en" ? String(o.distance_km) : String(o.distance_km).replace(".", ","),
        })
      : null;

  // Tab selain Beranda: banner tawaran yang bisa diketuk untuk membuka
  // kartu tawaran di Beranda (polling tetap jalan di semua tab karena
  // komponen ini terpasang global di dashboard).
  if (bannerOnly) {
    return (
      <button
        type="button"
        className="drv2-offer-banner"
        onClick={() => onOpenOffer && onOpenOffer()}
        aria-label={td("drv.offer.bannerOpen")}
      >
        <span className="drv2-offer-banner-main">
          <strong>{td("drv.offer.bannerTitle")}</strong>
          <span>
            {share != null ? rupiah(share) : "—"}
            {kmText ? ` · ${kmText}` : ""}
            {live.length > 1 ? ` · ${td("drv.offer.more", { n: live.length - 1 })}` : ""}
          </span>
        </span>
        <span className="drv2-offer-banner-sec">{td("drv.offer.bannerSec", { sec: secondsLeft })}</span>
      </button>
    );
  }

  // Urutan isi persis pratinjau: kepala (label + rating, tarif besar,
  // bar timer) → badan (rute, chip layanan, catatan potongan/saldo)
  // → kaki (Tolak + Terima). Kaki tetap terlihat saat sheet ringkas.
  return (
    <DriverSheet
      peekHeight={canAccept ? 196 : 262}
      onVisibleHeight={onVisibleHeight}
      ariaLabel={td("drv.offer.sheetLabel")}
      head={(
        <>
          <div className="drv2-offer-head">
            <span className="drv2-share-label">{td("drv.offer.yourShare")}</span>
            {rating != null && (
              <span className="drv2-rating-pill">
                <span className="drv2-rating-star" aria-hidden="true">★</span>
                {(lang === "en" ? rating.toFixed(1) : rating.toFixed(1).replace(".", ","))}
              </span>
            )}
            {live.length > 1 && (
              <span className="drv2-more-pill">{td("drv.offer.more", { n: live.length - 1 })}</span>
            )}
          </div>
          <p className="drv2-share-amount">{share != null ? rupiah(share) : "—"}</p>
          <div className="drv2-timer" aria-hidden="true">
            <span style={{ width: `${barPct}%` }} />
          </div>
        </>
      )}
      foot={(
        <>
          <div className="drv2-actions">
            <button
              type="button"
              className="drv2-btn-reject"
              disabled={busyId === o.attempt_id}
              onClick={() => respond(o, "REJECT")}
            >
              {td("drv.offer.reject")}
            </button>
            <button
              type="button"
              className={"drv2-btn-accept" + (canAccept ? "" : " is-locked")}
              disabled={busyId === o.attempt_id || !canAccept}
              aria-disabled={!canAccept}
              onClick={() => respond(o, "ACCEPT")}
            >
              {td("drv.offer.accept", { sec: secondsLeft })}
            </button>
          </div>
          {!canAccept && (
            <div className="drv2-offer-topup">
              <button type="button" className="drv2-offer-topup-btn" onClick={() => onTopUp && onTopUp()}>
                {td("drv.offer.topUp")}
              </button>
            </div>
          )}
        </>
      )}
    >
      <p className="drv2-customer">{o.guest_name || o.customer_name || td("drv.chat.unknownPassenger")}</p>
      <WorkDetailBlock order={o} td={td} lang={lang} compact />
      <div className="drv2-route">
        <div className="drv2-route-row">
          <span className="drv2-dot-pickup" aria-hidden="true" />
          <div>
            <span className="drv2-route-label">{td("drv.offer.pickup")}</span>
            <span className="drv2-route-addr">{o.pickup_address || "—"}</span>
          </div>
        </div>
        {Array.isArray(o.stops) &&
          o.stops.map((st, i) => (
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
            <span className="drv2-route-addr">{o.destination_address || "—"}</span>
          </div>
        </div>
      </div>
      <FakeOrderWarning cash={String(o.payment_method || "").toLowerCase() === "tunai" || String(o.payment_method || "").toLowerCase() === "cash"} />
      <div className="drv2-chips">
        {(o.service_type || o.variant) && (
          <span className="drv2-chip">{[o.service_type, o.variant].filter(Boolean).join(" · ")}</span>
        )}
        {kmText && <span className="drv2-chip">{kmText}</span>}
        {minutes != null && <span className="drv2-chip">{td("drv.offer.minutes", { n: minutes })}</span>}
        {payLabel && <span className="drv2-chip drv2-chip-pay">{payLabel}</span>}
      </div>
      {commission != null && (
        <p className={"drv2-offer-wallet" + (canAccept ? " ok" : " bad")}>
          <span>{td("drv.offer.commission", { amount: rupiah(commission) })}</span>
          <span className="drv2-offer-balance-status">
            {canAccept
              ? td("drv.offer.balanceOk")
              : td("drv.offer.insufficient", { amount: rupiah(shortfall) })}
          </span>
        </p>
      )}
    </DriverSheet>
  );
}
