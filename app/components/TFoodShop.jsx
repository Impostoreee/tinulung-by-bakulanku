"use client";

// Halaman warung + keranjang/checkout T-Food (Paket B; rebuild
// monokrom 18 Des 2026). DATA ASLI saja: GET /food/merchants
// (apiFetch) — API publik hanya mengirim warung yang sedang buka
// efektif + menu aktif & tersedia + promo warung yang berlaku +
// rating_avg/rating_count asli. Tidak ditemukan/tutup = keadaan
// jujur + kembali ke /t-food, tidak pernah data contoh.
// Keranjang: sessionStorage tinulung-tfood-cart
// { merchantId, items: { menuId: qty }, note }.
// Alamat antar: sessionStorage tinulung-tfood-destination
// { label, lat, lng } (diisi Paket A; di sini bisa dipilih ulang
// lewat GPS Lokasiku / cari alamat TomTom / alamat tersimpan).
// Ongkir: total dari POST /fare-quote server (tarif T-Food di DB;
// rumus tarif tidak ada di bundle klien — Paket F). Biaya jasa
// Rp2.000 (APP_FEE). Promo warung otomatis pickBestMerchantPromo,
// voucher ongkir dari PROMOS + cek POST /promos/validate — pola
// yang sama persis dengan QuickOrder. Order sungguhan POST /orders
// bentuk QuickOrder tfood; sesudah tercipta JANGAN dispatch
// (tahap merchant dulu) — langsung ke /dashboard/aktivitas.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "../lib/tinulung-api";
import { getSession } from "../lib/dashboard";
import { findServicePublic, rupiah, APP_FEE } from "../lib/services-public";
import { PROMOS, findPromo, promoAppliesToService, promoMeetsMinOrder, calculateDiscount } from "../lib/promos";
import { pickBestMerchantPromo } from "../lib/tinulung-merchant-promo";
import { jakartaHariMenit } from "../lib/tinulung-merchant-hours";
import { idempotencyKeyForIntent } from "../lib/tinulung-order-guard";
import { fetchFareQuotes, quoteKey } from "../lib/fare-quote-client";
import { routeVia, geocodeAddress, locateMe, distanceMeters } from "../lib/tomtom";
import { fetchSavedPlaces } from "./savedPlaces";
import SearchingDriverScreen from "./SearchingDriverScreen";
import { useLanguage } from "./LanguageProvider";
import { tfoodShopDict } from "../lib/i18n/tfood-shop";
import "../ui-tfood-shop.css";

const CART_KEY = "tinulung-tfood-cart";
// Batas wajar per menu (stepper + baca keranjang sesi).
const MAX_QTY = 20;
const DEST_KEY = "tinulung-tfood-destination";
const SERVICE = findServicePublic("tfood");
// Cara bayar tampil -> nilai server (pola PAYMENT_VALUE QuickOrder).
// Jalur A #1: QRIS order belum live (invoice+callback belum ada,
// server menolak) — tampil nonaktif berlabel jujur, bukan bisa
// dipilih lalu gagal. Nyalakan bersama invoice+callback order.
const PAYMENTS = [
  { id: "Tunai", value: "Tunai", labelKey: "tfoodshop.payCash", hintKey: "tfoodshop.payCashHint", icon: "cash" },
  { id: "QRIS", value: "QRIS", labelKey: "tfoodshop.payQris", hintKey: "tfoodshop.payQrisUnavailable", icon: "qr", unavailable: true },
  { id: "Saldo Bakulanku", value: "Saldo", labelKey: "tfoodshop.paySaldo", hintKey: "tfoodshop.paySaldoHint", icon: "wallet" },
];

// Kamus lokal sampai koordinator menggabungkannya ke i18n/index.js
// (kunci tfoodshop.* sama persis, fallback id lalu kunci itu sendiri).
function useShopT() {
  const { lang } = useLanguage();
  const tt = (key, vars) => {
    let s = tfoodShopDict[lang]?.[key] ?? tfoodShopDict.id[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    }
    return s;
  };
  return { lang, tt };
}

function Icon({ name, size = 20 }) {
  const paths = {
    back: <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
    star: <path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z" fill="currentColor" />,
    clock: (<><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></>),
    pin: (<><path d="M12 21s-6.5-5.4-6.5-10.2A6.5 6.5 0 0 1 12 4a6.5 6.5 0 0 1 6.5 6.8C18.5 15.6 12 21 12 21z" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="12" cy="10.6" r="2.3" fill="currentColor" /></>),
    plus: <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />,
    minus: <path d="M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />,
    trash: (<><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0l-.8 12.2a2 2 0 0 1-2 1.8H8.8a2 2 0 0 1-2-1.8L6 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></>),
    cash: (<><rect x="3" y="7" width="18" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="12" cy="12.5" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.8" /></>),
    qr: (<><rect x="4" y="4" width="6" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.8" /><rect x="14" y="4" width="6" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.8" /><rect x="4" y="14" width="6" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M14 14h3v3h-3zM20 17v3h-3" fill="currentColor" /></>),
    wallet: (<><rect x="3" y="6" width="18" height="13" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M3 10h18" stroke="currentColor" strokeWidth="1.8" /><circle cx="16.8" cy="14.8" r="1.3" fill="currentColor" /></>),
    ticket: (<><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2.5 2.5 0 0 0 0 5v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1a2.5 2.5 0 0 0 0-5z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></>),
    check: <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />,
    search: (<><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></>),
    target: (<><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="12" cy="12" r="2.4" fill="currentColor" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></>),
    food: (<><path d="M5 11a7 7 0 0 1 14 0z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /><path d="M3.5 15h17M6 19h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><path d="M12 4V2.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></>),
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {paths[name] || null}
    </svg>
  );
}

// ---- penyimpanan sesi (keranjang + alamat antar) ----
function readCart() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(CART_KEY) || "null");
    if (!raw || typeof raw !== "object" || !raw.merchantId) return null;
    const items = {};
    for (const [id, qty] of Object.entries(raw.items || {})) {
      const n = Math.min(MAX_QTY, Math.max(0, Math.floor(Number(qty) || 0)));
      if (n > 0) items[id] = n;
    }
    return { merchantId: String(raw.merchantId), items, note: String(raw.note || "").slice(0, 200) };
  } catch {
    return null;
  }
}
function writeCart(cart) {
  try {
    if (!cart || Object.keys(cart.items || {}).length === 0) {
      // Keranjang kosong tetap menyimpan catatan? Tidak — kosong =
      // tidak ada keranjang, supaya warung lain tidak terhalang.
      if (cart && cart.note) {
        sessionStorage.setItem(CART_KEY, JSON.stringify({ merchantId: cart.merchantId, items: {}, note: cart.note }));
      } else {
        sessionStorage.removeItem(CART_KEY);
      }
      return;
    }
    sessionStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch { /* abaikan */ }
}
function readDestination() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(DEST_KEY) || "null");
    if (!raw || typeof raw !== "object") return null;
    const lat = Number(raw.lat);
    const lng = Number(raw.lng ?? raw.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { label: String(raw.label || "").trim(), lat, lng };
  } catch {
    return null;
  }
}
function writeDestination(dest) {
  try {
    sessionStorage.setItem(DEST_KEY, JSON.stringify({ label: dest.label, lat: dest.lat, lng: dest.lng }));
    window.dispatchEvent(new Event("tinulung-tfood-destination-changed"));
  } catch { /* abaikan */ }
}

const menuHabis = (m) => m.tersedia === false || m.aktif === false;
const merchantClosed = (m) =>
  !m || m.buka === false || m.is_open === false || m.status_efektif?.buka === false;

async function fetchMerchantFresh(merchantId) {
  const r = await apiFetch("/food/merchants").catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.data?.merchants)) return { ok: false, merchant: null };
  return { ok: true, merchant: r.data.merchants.find((m) => String(m.id) === String(merchantId)) || null };
}

// Auth-gate pola halaman customer: tanpa sesi cache -> masuk.
function useAuthGate() {
  const router = useRouter();
  const [authed, setAuthed] = useState(null);
  useEffect(() => {
    if (!getSession()) {
      router.replace("/dashboard/masuk");
      setAuthed(false);
      return;
    }
    setAuthed(true);
  }, [router]);
  return authed;
}

function useMerchant(merchantId, authed) {
  const [state, setState] = useState({ status: "loading", merchant: null });
  const seqRef = useRef(0);
  const load = async () => {
    const seq = ++seqRef.current;
    setState((s) => ({ status: "loading", merchant: s.merchant }));
    const r = await fetchMerchantFresh(merchantId);
    if (seqRef.current !== seq) return;
    if (!r.ok) setState({ status: "failed", merchant: null });
    else setState({ status: "ready", merchant: r.merchant });
  };
  useEffect(() => {
    if (authed) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed, merchantId]);
  return { ...state, reload: load, setMerchant: (m) => setState({ status: "ready", merchant: m }) };
}

function hoursText(merchant, tt) {
  const jam = merchant?.jam_operasional;
  if (jam && typeof jam === "object") {
    const { hari } = jakartaHariMenit(new Date());
    const today = jam[String(hari)];
    if (today?.buka && today?.tutup) {
      if (today.buka === today.tutup) return tt("tfoodshop.open24");
      return tt("tfoodshop.hoursToday", { open: today.buka, close: today.tutup });
    }
  }
  if (merchant?.jam_buka) {
    return tt("tfoodshop.hours", { open: merchant.jam_buka, close: merchant.jam_tutup || "" });
  }
  return null;
}

function Stepper({ qty, habis, name, tt, onChange }) {
  if (qty <= 0) {
    return (
      <button
        type="button"
        className="tfs-add"
        disabled={habis}
        aria-label={tt("tfoodshop.add", { name })}
        onClick={() => onChange(1)}
      >
        <Icon name="plus" size={18} />
      </button>
    );
  }
  return (
    <span className="tfs-stepper">
      <button type="button" aria-label={tt("tfoodshop.qtyLess", { name })} onClick={() => onChange(qty - 1)}>
        <Icon name="minus" size={16} />
      </button>
      <span aria-live="polite">{qty}</span>
      <button
        type="button"
        aria-label={tt("tfoodshop.qtyMore", { name })}
        disabled={habis || qty >= MAX_QTY}
        onClick={() => onChange(Math.min(MAX_QTY, qty + 1))}
      >
        <Icon name="plus" size={16} />
      </button>
    </span>
  );
}

function StateBox({ title, body, tt, onRetry }) {
  return (
    <div className="tfs-state">
      <span className="tfs-state-icon"><Icon name="food" size={30} /></span>
      <h1>{title}</h1>
      <p>{body}</p>
      {onRetry && (
        <button type="button" className="tfs-btn tfs-btn--ghost" onClick={onRetry}>{tt("tfoodshop.retry")}</button>
      )}
      <Link href="/t-food" className="tfs-btn">{tt("tfoodshop.backToFood")}</Link>
    </div>
  );
}

// ================= Halaman warung =================
export function TFoodShop({ merchantId }) {
  const { lang, tt } = useShopT();
  const authed = useAuthGate();
  const { status, merchant, reload } = useMerchant(merchantId, authed === true);
  const [cart, setCart] = useState(null); // { merchantId, items, note } | null belum dibaca
  const [category, setCategory] = useState(null); // null = Semua
  // Keranjang warung lain yang masih berisi: terkunci sampai
  // pengguna mengonfirmasi ganti warung (tidak dibuang diam-diam).
  const [otherCart, setOtherCart] = useState(null); // { merchantId, count }
  const [pendingAdd, setPendingAdd] = useState(null); // { menuId, qty }

  useEffect(() => {
    const saved = readCart();
    const otherCount = saved && saved.merchantId !== String(merchantId)
      ? Object.values(saved.items).reduce((sum, n) => sum + n, 0)
      : 0;
    setOtherCart(otherCount > 0 ? { merchantId: saved.merchantId, count: otherCount } : null);
    setCart(saved && saved.merchantId === String(merchantId)
      ? saved
      : { merchantId: String(merchantId), items: {}, note: "" });
  }, [merchantId]);

  const updateCart = (next) => {
    setCart(next);
    writeCart(next);
  };
  const applyQty = (menuId, qty) => {
    const items = { ...cart.items };
    if (qty <= 0) delete items[menuId];
    else items[menuId] = Math.min(MAX_QTY, qty);
    updateCart({ ...cart, items });
  };
  const setQty = (menuId, qty) => {
    if (!cart) return;
    if (otherCart && qty > 0) {
      setPendingAdd({ menuId, qty });
      return;
    }
    applyQty(menuId, qty);
  };

  if (authed !== true || status === "loading" || !cart) {
    return <main className="tfs-page"><p className="tfs-loading" role="status">{tt("tfoodshop.loading")}</p></main>;
  }
  if (status === "failed") {
    return (
      <main className="tfs-page">
        <StateBox title={tt("tfoodshop.loadFailed")} body="" tt={tt} onRetry={reload} />
      </main>
    );
  }
  if (!merchant) {
    return (
      <main className="tfs-page">
        <StateBox title={tt("tfoodshop.notFoundTitle")} body={tt("tfoodshop.notFoundBody")} tt={tt} />
      </main>
    );
  }
  if (merchantClosed(merchant)) {
    return (
      <main className="tfs-page">
        <StateBox title={tt("tfoodshop.closedTitle")} body={tt("tfoodshop.closedBody")} tt={tt} />
      </main>
    );
  }

  const menus = Array.isArray(merchant.menus) ? merchant.menus : [];
  const categories = [];
  for (const m of menus) {
    const cat = String(m.kategori || "").trim();
    if (cat && !categories.includes(cat)) categories.push(cat);
  }
  const visibleMenus = category == null
    ? menus
    : menus.filter((m) => String(m.kategori || "").trim() === category);
  const cartCount = Object.values(cart.items).reduce((s, n) => s + n, 0);
  const cartTotal = menus.reduce((s, m) => s + (menuHabis(m) ? 0 : Number(m.harga) * (cart.items[m.id] || 0)), 0);
  const hasRating = Number(merchant.rating_count) > 0 && merchant.rating_avg != null;
  const hours = hoursText(merchant, tt);
  const promos = Array.isArray(merchant.promos) ? merchant.promos : [];

  return (
    <main className="tfs-page">
      <div className={`tfs-cover${merchant.foto_url ? "" : " tfs-cover--empty"}`}>
        {merchant.foto_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={merchant.foto_url} alt={merchant.nama} />
        ) : (
          <span className="tfs-cover-placeholder" aria-hidden="true"><Icon name="food" size={44} /></span>
        )}
        <Link href="/t-food" className="tfs-back" aria-label={tt("tfoodshop.backToFood")}>
          <Icon name="back" size={20} />
        </Link>
      </div>

      <section className="tfs-head">
        <h1>{merchant.nama}</h1>
        <p className="tfs-meta">
          {hasRating ? (
            <span className="tfs-rating">
              <Icon name="star" size={14} />
              {tt("tfoodshop.rating", {
                avg: Number(merchant.rating_avg).toFixed(1).replace(".", ","),
                count: merchant.rating_count,
              })}
            </span>
          ) : (
            <span>{tt("tfoodshop.noRating")}</span>
          )}
          <span className="tfs-open">{tt("tfoodshop.openNow")}</span>
          {hours && <span className="tfs-hours"><Icon name="clock" size={14} />{hours}</span>}
        </p>
        {merchant.alamat && (
          <p className="tfs-address"><Icon name="pin" size={15} /><span>{merchant.alamat}</span></p>
        )}
        {promos.length > 0 && (
          <div className="tfs-promos">
            {promos.map((pr) => (
              <span key={pr.id} className="tfs-promo">
                <Icon name="ticket" size={14} />
                {tt("tfoodshop.promoBadge", { percent: pr.persen_diskon })} · {pr.nama}
                {Number(pr.min_belanja) > 0 && (
                  <small> · {tt("tfoodshop.promoMin", { amount: rupiah(pr.min_belanja) })}</small>
                )}
                {pr.maks_diskon != null && (
                  <small> · {tt("tfoodshop.promoMax", { amount: rupiah(pr.maks_diskon) })}</small>
                )}
              </span>
            ))}
          </div>
        )}
      </section>

      {categories.length > 0 && (
        <nav className="tfs-tabs" aria-label={tt("tfoodshop.menuTitle")}>
          <button
            type="button"
            className={category == null ? "tfs-tab tfs-tab--on" : "tfs-tab"}
            aria-pressed={category == null}
            onClick={() => setCategory(null)}
          >
            {tt("tfoodshop.categoryAll")}
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={category === cat ? "tfs-tab tfs-tab--on" : "tfs-tab"}
              aria-pressed={category === cat}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </nav>
      )}

      <section className="tfs-menu">
        <h2>{tt("tfoodshop.menuTitle")}</h2>
        {menus.length === 0 ? (
          <p className="tfs-empty">{tt("tfoodshop.menuEmpty")}</p>
        ) : (
          visibleMenus.map((m, i) => {
            const habis = menuHabis(m);
            const qty = habis ? 0 : cart.items[m.id] || 0;
            const cat = String(m.kategori || "").trim();
            const showCat = category == null && cat && cat !== String(visibleMenus[i - 1]?.kategori || "").trim();
            return (
              <div key={m.id}>
                {showCat && <h3 className="tfs-cat">{cat}</h3>}
                <article className={`tfs-item${habis ? " tfs-item--off" : ""}`}>
                  <div className="tfs-item-main">
                    <p className="tfs-item-name">
                      {m.nama}
                      {habis && <span className="tfs-soldout">{tt("tfoodshop.soldOut")}</span>}
                    </p>
                    {m.deskripsi && <p className="tfs-item-desc">{m.deskripsi}</p>}
                    <p className="tfs-item-price">{rupiah(m.harga)}</p>
                  </div>
                  <div className="tfs-item-side">
                    {m.foto_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.foto_url} alt={m.nama} loading="lazy" className="tfs-item-img" />
                    ) : (
                      <span className="tfs-item-placeholder" aria-hidden="true"><Icon name="food" size={26} /></span>
                    )}
                    <Stepper qty={qty} habis={habis} name={m.nama} tt={tt} onChange={(q) => setQty(m.id, q)} />
                  </div>
                </article>
              </div>
            );
          })
        )}
      </section>

      <section className="tfs-note">
        <label htmlFor="tfs-note">{tt("tfoodshop.noteLabel")}</label>
        <textarea
          id="tfs-note"
          rows={2}
          maxLength={200}
          value={cart.note}
          placeholder={tt("tfoodshop.notePlaceholder")}
          onChange={(e) => updateCart({ ...cart, note: e.target.value.slice(0, 200) })}
        />
        <small>{tt("tfoodshop.noteHint")} {cart.note.length}/200</small>
      </section>

      {cartCount > 0 && (
        <div className="tfs-cartbar-wrap">
          <Link href={`/t-food/${merchantId}/keranjang`} className="tfs-cartbar">
            <span>
              {tt("tfoodshop.cartItems", { count: cartCount })} · {tt("tfoodshop.cartBar")}
            </span>
            <strong>{rupiah(cartTotal)}</strong>
          </Link>
        </div>
      )}

      {pendingAdd && otherCart && (
        <div className="tfs-confirm-backdrop" onClick={() => setPendingAdd(null)}>
          <div
            className="tfs-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-label={lang === "en" ? "Switch restaurant?" : "Ganti warung?"}
            onClick={(e) => e.stopPropagation()}
          >
            <h2>{lang === "en" ? "Switch restaurant?" : "Ganti warung?"}</h2>
            <p>
              {lang === "en"
                ? `Your cart still has ${otherCart.count} item(s) from another restaurant. Ordering here will clear that cart — one cart, one restaurant.`
                : `Keranjangmu masih berisi ${otherCart.count} menu dari warung lain. Pesan di warung ini akan mengosongkan keranjang lama — satu keranjang, satu warung.`}
            </p>
            <div className="tfs-confirm-actions">
              <button
                type="button"
                className="tfs-btn"
                onClick={() => {
                  const next = pendingAdd;
                  setOtherCart(null);
                  setPendingAdd(null);
                  applyQty(next.menuId, next.qty);
                }}
              >
                {lang === "en" ? "Switch & clear old cart" : "Ganti warung & kosongkan"}
              </button>
              <Link href={`/t-food/${otherCart.merchantId}`} className="tfs-btn tfs-btn--ghost">
                {lang === "en" ? "Back to previous restaurant" : "Kembali ke warung sebelumnya"}
              </Link>
              <button
                type="button"
                className="tfs-btn tfs-btn--ghost"
                onClick={() => setPendingAdd(null)}
              >
                {lang === "en" ? "Cancel" : "Batal"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

// Pesan error server -> kalimat klien (pola friendlyError
// QuickOrder; kode mentah tidak pernah tampil, pesan server yang
// tidak dikenal diteruskan apa adanya).
const FRIENDLY_ERROR_KEYS = {
  MERCHANT_CLOSED: "tfoodshop.err.merchantClosed",
  MENU_UNAVAILABLE: "tfoodshop.err.menuUnavailable",
  PROMO_UNAVAILABLE: "tfoodshop.err.promoUnavailable",
  PROMO_NOT_ELIGIBLE: "tfoodshop.err.promoNotEligible",
  PROMO_NOT_AVAILABLE: "tfoodshop.err.promoNotEligible",
  INVALID_PROMO: "tfoodshop.err.promoNotEligible",
  DISTANCE_LIMIT: "tfoodshop.err.distanceLimit",
  DISTANCE_UNREASONABLE: "tfoodshop.err.distanceUnreasonable",
  INVALID_DISTANCE: "tfoodshop.err.distanceUnreasonable",
  INVALID_LOCATION: "tfoodshop.err.invalidLocation",
  INVALID_ADDRESS: "tfoodshop.err.invalidAddress",
  INVALID_PAYMENT: "tfoodshop.err.invalidPayment",
  FORBIDDEN: "tfoodshop.err.forbidden",
  NOT_FOUND: "tfoodshop.err.notFound",
};
function friendlyError(result, tt) {
  const code = result?.data?.code || result?.data?.error || null;
  if (code && FRIENDLY_ERROR_KEYS[code]) return tt(FRIENDLY_ERROR_KEYS[code]);
  const raw = result?.error;
  if (raw === "unavailable") return tt("tfoodshop.err.unavailable");
  if (raw === "not-configured") return tt("tfoodshop.err.notConfigured");
  if (typeof raw === "string" && raw && !/^HTTP \d+$/.test(raw)) return raw;
  return tt("tfoodshop.err.generic");
}

function kmText(km, lang) {
  const s = Number(km).toFixed(1);
  return lang === "en" ? s : s.replace(".", ",");
}

// ================= Keranjang + checkout =================
export function TFoodCart({ merchantId }) {
  const { lang, tt } = useShopT();
  const authed = useAuthGate();
  const { status, merchant, reload, setMerchant } = useMerchant(merchantId, authed === true);
  const [cart, setCart] = useState(null);
  const [dest, setDest] = useState(null);
  const [destReady, setDestReady] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pay, setPay] = useState("Tunai");
  const [searchingOrder, setSearchingOrder] = useState(null);
  const [promoId, setPromoId] = useState(null);
  const [err, setErr] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(false);
  const submitLockRef = useRef(false);
  const idemRef = useRef(null);

  useEffect(() => {
    setCart(readCart());
    const saved = readDestination();
    setDest(saved);
    setDestReady(true);
    setPickerOpen(!saved);
  }, []);

  const cartHere = cart && cart.merchantId === String(merchantId) ? cart : null;
  const menus = useMemo(() => (Array.isArray(merchant?.menus) ? merchant.menus : []), [merchant]);
  const items = useMemo(
    () =>
      menus
        .filter((m) => (cartHere?.items[m.id] || 0) > 0 && !menuHabis(m))
        .map((m) => ({ menu: m, qty: cartHere.items[m.id] })),
    [menus, cartHere],
  );
  const foodTotal = items.reduce((s, it) => s + Number(it.menu.harga) * it.qty, 0);
  const promos = Array.isArray(merchant?.promos) ? merchant.promos : [];
  const promoBest = foodTotal > 0 ? pickBestMerchantPromo(promos, foodTotal) : null;
  const merchantDiscount = promoBest?.discount || 0;
  const promoMinHint = !promoBest && foodTotal > 0
    ? promos.filter((pr) => Number(pr.min_belanja) > foodTotal)
        .sort((a, b) => Number(a.min_belanja) - Number(b.min_belanja))[0] || null
    : null;

  const updateCart = (next) => {
    setCart(next);
    writeCart(next);
  };
  const setQty = (menuId, qty) => {
    if (!cartHere) return;
    const nextItems = { ...cartHere.items };
    if (qty <= 0) delete nextItems[menuId];
    else nextItems[menuId] = Math.min(MAX_QTY, qty);
    updateCart({ ...cartHere, items: nextItems });
  };

  // ---- jarak antar: rute TomTom, fallback garis lurus jujur ----
  const merchantLat = merchant?.latitude == null ? null : Number(merchant.latitude);
  const merchantLng = merchant?.longitude == null ? null : Number(merchant.longitude);
  const hasMerchantCoords = Number.isFinite(merchantLat) && Number.isFinite(merchantLng);
  const [route, setRoute] = useState({ status: "idle", km: null, minutes: null, straight: false });
  useEffect(() => {
    if (!dest || !hasMerchantCoords) {
      setRoute({ status: "idle", km: null, minutes: null, straight: false });
      return undefined;
    }
    let cancelled = false;
    setRoute({ status: "loading", km: null, minutes: null, straight: false });
    routeVia([
      { lat: merchantLat, lon: merchantLng },
      { lat: dest.lat, lon: dest.lng },
    ])
      .catch(() => null)
      .then((r) => {
        if (cancelled) return;
        if (r && Number.isFinite(r.km)) {
          setRoute({ status: "ok", km: Math.round(r.km * 10) / 10, minutes: r.minutes ?? null, straight: false });
          return;
        }
        // Rute jalan tidak terbaca: jarak garis lurus apa adanya,
        // dilabeli jujur — bukan dikarang sebagai jarak rute.
        const meters = distanceMeters(
          { lat: merchantLat, lon: merchantLng },
          { lat: dest.lat, lon: dest.lng },
        );
        const km = Math.max(0.1, Math.round((meters / 1000) * 10) / 10);
        setRoute({ status: "ok", km, minutes: null, straight: true });
      });
    return () => { cancelled = true; };
  }, [dest, hasMerchantCoords, merchantLat, merchantLng]);
  const km = route.km;
  const tooFar = km != null && SERVICE?.maxDistanceKm != null && km > SERVICE.maxDistanceKm;

  // ---- ongkir: total tarif server (fare-quote), bukan rumus klien ----
  const [quote, setQuote] = useState({ status: "idle", km: null, total: null });
  useEffect(() => {
    if (km == null || tooFar) {
      setQuote({ status: "idle", km: null, total: null });
      return undefined;
    }
    let cancelled = false;
    setQuote({ status: "loading", km, total: null });
    fetchFareQuotes([{ service: "tfood", km }])
      .then((quotes) => {
        if (cancelled) return;
        const q = quotes.get(quoteKey("tfood", km));
        if (q && q.available && q.total != null) setQuote({ status: "ok", km, total: q.total });
        else setQuote({ status: "failed", km, total: null });
      })
      .catch(() => {
        if (!cancelled) setQuote({ status: "failed", km, total: null });
      });
    return () => { cancelled = true; };
  }, [km, tooFar]);
  const ongkir = quote.status === "ok" && quote.km === km ? quote.total : null;

  // ---- voucher ongkir: cek server seperti QuickOrder ----
  const [promoCheck, setPromoCheck] = useState(null); // { km, data } | { km, error }
  const [promoChecking, setPromoChecking] = useState(false);
  const promoSeqRef = useRef(0);
  useEffect(() => {
    if (km == null || ongkir == null) {
      setPromoCheck(null);
      setPromoChecking(false);
      return undefined;
    }
    const seq = ++promoSeqRef.current;
    setPromoChecking(true);
    setPromoCheck(null);
    apiFetch("/promos/validate", {
      method: "POST",
      body: { service_key: "tfood", distance_km: Math.round(km * 10) / 10 },
    })
      .catch(() => null)
      .then((res) => {
        if (promoSeqRef.current !== seq) return;
        setPromoChecking(false);
        if (res && res.ok) setPromoCheck({ km, data: res.data });
        else setPromoCheck({ km, error: (res && res.error) || "unavailable" });
      });
    return undefined;
  }, [km, ongkir]);

  const voucherItems = PROMOS.map((p) => {
    const serverEntry = promoCheck?.km === km
      ? promoCheck.data?.promos?.find((e) => e.promo_id === p.id) || null
      : null;
    const applies = promoAppliesToService(p, "tfood");
    const clientEligible = ongkir != null && applies && promoMeetsMinOrder(p, ongkir);
    const eligible = serverEntry ? serverEntry.eligible === true : clientEligible;
    const discount = eligible
      ? (serverEntry?.discount_amount ?? calculateDiscount(p, ongkir || 0).discount)
      : 0;
    let reason = null;
    if (!eligible) {
      if (!applies) {
        reason = tt("tfoodshop.voucherOnlyFor", {
          services: lang === "en" && p.serviceLabel_en ? p.serviceLabel_en : p.serviceLabel,
        });
      } else if (ongkir != null && !promoMeetsMinOrder(p, ongkir)) {
        reason = tt("tfoodshop.voucherMinOrder", { amount: rupiah(p.minOrder || 0) });
      } else if (serverEntry?.reason) {
        reason = serverEntry.reason;
      } else {
        reason = tt("tfoodshop.voucherUnavailable");
      }
    }
    return { promo: p, eligible, discount, reason };
  });
  const appliedVoucher = promoId ? voucherItems.find((v) => v.promo.id === promoId) || null : null;
  const voucherDiscount = appliedVoucher?.eligible ? appliedVoucher.discount : 0;
  useEffect(() => {
    if (promoId && appliedVoucher && !appliedVoucher.eligible) setPromoId(null);
  }, [promoId, appliedVoucher]);

  const grandTotal = ongkir == null
    ? null
    : Math.max(0, foodTotal - merchantDiscount + ongkir - voucherDiscount + APP_FEE);

  const chooseDestination = (next) => {
    setDest(next);
    writeDestination(next);
    setPickerOpen(false);
    setErr("");
  };

  async function submitOrder() {
    if (submitLockRef.current || created) return;
    if (!merchant || merchantClosed(merchant)) {
      setErr(tt("tfoodshop.freshClosed"));
      return;
    }
    if (items.length === 0) {
      setErr(tt("tfoodshop.needItems"));
      return;
    }
    if (!dest) {
      setErr(tt("tfoodshop.needDestination"));
      setPickerOpen(true);
      return;
    }
    if (km == null || ongkir == null) {
      setErr(tt("tfoodshop.needDistance"));
      return;
    }
    if (tooFar) {
      setErr(tt("tfoodshop.distanceTooFar", { max: SERVICE.maxDistanceKm }));
      return;
    }
    submitLockRef.current = true;
    const finish = () => {
      submitLockRef.current = false;
      setSubmitting(false);
    };
    setErr("");
    setNeedsLogin(false);
    setSubmitting(true);

    // Muat ulang warung/menu segar sebelum submit (pola QuickOrder):
    // warung tutup / menu hilang / harga / promo berubah menghentikan
    // submit ini dengan pesan jujur + keadaan segar tampil.
    const fresh = await fetchMerchantFresh(merchantId);
    if (!fresh.ok) {
      finish();
      setErr(tt("tfoodshop.freshReloadFailed"));
      return;
    }
    if (!fresh.merchant || merchantClosed(fresh.merchant)) {
      setMerchant(fresh.merchant);
      finish();
      setErr(tt("tfoodshop.freshClosed"));
      return;
    }
    const freshMenus = new Map((fresh.merchant.menus || []).map((m) => [m.id, m]));
    const oldMenus = new Map(menus.map((m) => [m.id, m]));
    const keptItems = {};
    let menuGone = false;
    let priceChanged = false;
    for (const [menuId, qty] of Object.entries(cartHere.items)) {
      const menu = freshMenus.get(menuId);
      if (!menu || menuHabis(menu)) {
        menuGone = true;
        continue;
      }
      keptItems[menuId] = Math.min(MAX_QTY, qty);
      const old = oldMenus.get(menuId);
      if (old && Number(old.harga) !== Number(menu.harga)) priceChanged = true;
    }
    const subtotalOf = (map) =>
      Object.entries(cartHere.items).reduce((sum, [menuId, qty]) => {
        const menu = map.get(menuId);
        return menu ? sum + Number(menu.harga) * qty : sum;
      }, 0);
    const oldBest = pickBestMerchantPromo(promos, subtotalOf(oldMenus));
    const freshBest = pickBestMerchantPromo(fresh.merchant.promos || [], subtotalOf(freshMenus));
    if (
      (oldBest?.promo?.id || null) !== (freshBest?.promo?.id || null) ||
      (oldBest?.discount || 0) !== (freshBest?.discount || 0)
    ) {
      priceChanged = true;
    }
    setMerchant(fresh.merchant);
    if (menuGone) updateCart({ ...cartHere, items: keptItems });
    if (menuGone || priceChanged) {
      finish();
      setErr(tt(menuGone ? "tfoodshop.freshMenuGone" : "tfoodshop.freshPriceChanged"));
      return;
    }

    const freshItems = (fresh.merchant.menus || [])
      .filter((m) => (keptItems[m.id] || 0) > 0 && !menuHabis(m))
      .map((m) => ({ menu_id: m.id, nama: m.nama, harga: m.harga, qty: keptItems[m.id] }));
    const payment = PAYMENTS.find((p) => p.id === pay && !p.unavailable) || PAYMENTS[0];
    const body = {
      service_type: SERVICE.id,
      variant: SERVICE.variant,
      pickup_address: fresh.merchant.alamat || fresh.merchant.nama,
      pickup_lat: fresh.merchant.latitude == null ? null : Number(fresh.merchant.latitude),
      pickup_lng: fresh.merchant.longitude == null ? null : Number(fresh.merchant.longitude),
      destination_address: dest.label,
      destination_lat: dest.lat,
      destination_lng: dest.lng,
      stops: [],
      distance_km: Math.round(km * 10) / 10,
      duration_min: route.minutes ?? null,
      payment_method: payment.value,
      guest_name: null,
      guest_phone: null,
      scheduled_at: null,
      package_weight_kg: null,
      store_name: null,
      shopping_list: null,
      goods_estimate: null,
      food_order: {
        merchant_id: fresh.merchant.id,
        items: freshItems,
        note: cartHere.note.trim() ? cartHere.note.trim().slice(0, 200) : null,
        merchant_promo_id: freshBest?.promo?.id || null,
        merchant_promo_discount: freshBest ? freshBest.discount : null,
      },
      promo_id: appliedVoucher?.eligible ? promoId : null,
    };
    // Sidik jari niat (pola QuickOrder): jarak/durasi di luar —
    // hitung ulang rute yang bergetar sedikit bukan niat baru.
    const fingerprint = JSON.stringify({ ...body, distance_km: undefined, duration_min: undefined });
    const intent = idempotencyKeyForIntent(idemRef.current, fingerprint, () =>
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
          }),
    );
    idemRef.current = intent;
    body.idempotency_key = intent.key;

    const res = await apiFetch("/orders", { method: "POST", body });
    if (!res.ok) {
      finish();
      if (res.status === 401) {
        setNeedsLogin(true);
        setErr(tt("tfoodshop.sessionExpired"));
        return;
      }
      if (
        res.data?.code === "PROMO_UNAVAILABLE" ||
        res.data?.code === "MERCHANT_CLOSED" ||
        res.data?.code === "MENU_UNAVAILABLE"
      ) {
        reload();
      }
      setErr(friendlyError(res, tt));
      return;
    }
    if (!res.data?.order?.id) {
      finish();
      setErr(tt("tfoodshop.err.generic"));
      return;
    }
    // Order tercipta: kunci tombol, bersihkan keranjang, JANGAN
    // dispatch (tahap merchant dulu) — langsung ke Aktivitas.
    setCreated(true);
    try { sessionStorage.removeItem(CART_KEY); } catch { /* abaikan */ }
    // Sesudah order: tetap di peta (tahap warung -> cari driver)
    // pola video Andrea 20:05 WIB — BUKAN ke Aktivitas.
    setSearchingOrder({ id: res.data.order.id, total: res.data.order.total_fare ?? grandTotal });
  }

  if (searchingOrder) {
    return (
      <SearchingDriverScreen
        orderId={searchingOrder.id}
        pickup={merchantLat != null && merchantLng != null
          ? { label: merchant?.nama || merchant?.alamat || "", lat: merchantLat, lng: merchantLng }
          : dest}
        destination={dest}
        chipLabel={merchant?.nama ? `T-Food \u00b7 ${merchant.nama}` : "T-Food"}
        vehicleKind="food"
        paymentLabel={pay}
        total={searchingOrder.total}
        appFee={APP_FEE}
        merchantStage
        onAssigned={(o) => { window.location.href = `/dashboard/aktivitas?order=${encodeURIComponent(o.id)}`; }}
        onGoHome={() => { window.location.href = "/beranda"; }}
      />
    );
  }

  if (authed !== true || status === "loading" || cart === null || !destReady) {
    return <main className="tfs-page"><p className="tfs-loading" role="status">{tt("tfoodshop.loading")}</p></main>;
  }
  if (status === "failed") {
    return <main className="tfs-page"><StateBox title={tt("tfoodshop.loadFailed")} body="" tt={tt} onRetry={reload} /></main>;
  }
  if (!merchant) {
    return <main className="tfs-page"><StateBox title={tt("tfoodshop.notFoundTitle")} body={tt("tfoodshop.notFoundBody")} tt={tt} /></main>;
  }
  if (merchantClosed(merchant)) {
    return <main className="tfs-page"><StateBox title={tt("tfoodshop.closedTitle")} body={tt("tfoodshop.closedBody")} tt={tt} /></main>;
  }

  return (
    <main className="tfs-page tfs-page--cart">
      <header className="tfs-cart-head">
        <Link href={`/t-food/${merchantId}`} className="tfs-back tfs-back--inline" aria-label={tt("tfoodshop.back")}>
          <Icon name="back" size={20} />
        </Link>
        <div>
          <h1>{tt("tfoodshop.cartTitle")}</h1>
          <p>{merchant.nama}</p>
        </div>
      </header>

      {cart && !cartHere ? (
        <div className="tfs-state">
          <p>{tt("tfoodshop.cartOtherMerchant")}</p>
          <Link href={`/t-food/${cart.merchantId}/keranjang`} className="tfs-btn">{tt("tfoodshop.cartTitle")}</Link>
          <Link href={`/t-food/${merchantId}`} className="tfs-btn tfs-btn--ghost">{tt("tfoodshop.goToShop")}</Link>
        </div>
      ) : items.length === 0 ? (
        <div className="tfs-state">
          <span className="tfs-state-icon"><Icon name="food" size={30} /></span>
          <h2>{tt("tfoodshop.cartEmptyTitle")}</h2>
          <p>{tt("tfoodshop.cartEmptyBody")}</p>
          <Link href={`/t-food/${merchantId}`} className="tfs-btn">{tt("tfoodshop.goToShop")}</Link>
        </div>
      ) : (
        <>
          <section className="tfs-card">
            {items.map(({ menu, qty }) => (
              <article key={menu.id} className="tfs-cart-item">
                {menu.foto_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={menu.foto_url} alt={menu.nama} loading="lazy" className="tfs-cart-img" />
                ) : (
                  <span className="tfs-item-placeholder tfs-item-placeholder--sm" aria-hidden="true"><Icon name="food" size={20} /></span>
                )}
                <div className="tfs-cart-main">
                  <p className="tfs-item-name">{menu.nama}</p>
                  <p className="tfs-item-price">{rupiah(Number(menu.harga) * qty)}</p>
                </div>
                <Stepper qty={qty} habis={false} name={menu.nama} tt={tt} onChange={(q) => setQty(menu.id, q)} />
                <button
                  type="button"
                  className="tfs-remove"
                  aria-label={tt("tfoodshop.removeItem", { name: menu.nama })}
                  onClick={() => setQty(menu.id, 0)}
                >
                  <Icon name="trash" size={18} />
                </button>
              </article>
            ))}
            <div className="tfs-note tfs-note--cart">
              <label htmlFor="tfs-cart-note">{tt("tfoodshop.noteLabel")}</label>
              <textarea
                id="tfs-cart-note"
                rows={2}
                maxLength={200}
                value={cartHere.note}
                placeholder={tt("tfoodshop.notePlaceholder")}
                onChange={(e) => updateCart({ ...cartHere, note: e.target.value.slice(0, 200) })}
              />
              <small>{tt("tfoodshop.noteHint")} {cartHere.note.length}/200</small>
            </div>
          </section>

          <section className="tfs-card">
            <h2>{tt("tfoodshop.deliverTo")}</h2>
            {dest && !pickerOpen ? (
              <div className="tfs-dest">
                <span className="tfs-dest-icon"><Icon name="pin" size={18} /></span>
                <p>{dest.label}</p>
                <button type="button" className="tfs-change" onClick={() => setPickerOpen(true)}>
                  {tt("tfoodshop.changeDestination")}
                </button>
              </div>
            ) : (
              <>
                {!dest && <p className="tfs-hint">{tt("tfoodshop.pickDestination")}</p>}
                <DestinationPicker tt={tt} onChoose={chooseDestination} />
              </>
            )}
            {dest && (
              <p className="tfs-hint" role="status">
                {!hasMerchantCoords
                  ? tt("tfoodshop.distanceUnknown")
                  : route.status === "loading"
                    ? tt("tfoodshop.distanceLoading")
                    : km == null
                      ? tt("tfoodshop.distanceUnknown")
                      : tooFar
                        ? tt("tfoodshop.distanceTooFar", { max: SERVICE.maxDistanceKm })
                        : route.straight
                          ? tt("tfoodshop.distanceStraight", { km: kmText(km, lang) })
                          : tt("tfoodshop.distanceRoute", { km: kmText(km, lang), minutes: route.minutes ?? "—" })}
              </p>
            )}
          </section>

          <section className="tfs-card">
            <h2>{tt("tfoodshop.voucher")}</h2>
            {promoChecking && <p className="tfs-hint" role="status">{tt("tfoodshop.voucherChecking")}</p>}
            {promoCheck?.error && <p className="tfs-hint">{tt("tfoodshop.voucherCheckFailed")}</p>}
            <button
              type="button"
              className={`tfs-choice${promoId == null ? " tfs-choice--on" : ""}`}
              aria-pressed={promoId == null}
              onClick={() => setPromoId(null)}
            >
              <span className="tfs-choice-main">
                <strong>{tt("tfoodshop.voucherNone")}</strong>
              </span>
              {promoId == null && <Icon name="check" size={18} />}
            </button>
            {voucherItems.map(({ promo, eligible, discount, reason }) => (
              <button
                key={promo.id}
                type="button"
                className={`tfs-choice${promoId === promo.id ? " tfs-choice--on" : ""}`}
                aria-pressed={promoId === promo.id}
                disabled={!eligible}
                onClick={() => setPromoId(promo.id)}
              >
                <span className="tfs-choice-icon"><Icon name="ticket" size={18} /></span>
                <span className="tfs-choice-main">
                  <strong>{lang === "en" && promo.bannerTitle_en ? promo.bannerTitle_en : promo.bannerTitle}</strong>
                  <small>
                    {eligible
                      ? `−${rupiah(discount)}`
                      : reason}
                  </small>
                </span>
                {promoId === promo.id && <Icon name="check" size={18} />}
              </button>
            ))}
          </section>

          <section className="tfs-card">
            <h2>{tt("tfoodshop.payTitle")}</h2>
            {PAYMENTS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`tfs-choice${pay === p.id && !p.unavailable ? " tfs-choice--on" : ""}${p.unavailable ? " tfs-choice--unavailable" : ""}`}
                aria-pressed={pay === p.id && !p.unavailable}
                aria-disabled={p.unavailable || undefined}
                disabled={p.unavailable}
                onClick={() => { if (!p.unavailable) setPay(p.id); }}
              >
                <span className="tfs-choice-icon"><Icon name={p.icon} size={18} /></span>
                <span className="tfs-choice-main">
                  <strong>{tt(p.labelKey)}</strong>
                  <small>{tt(p.hintKey)}</small>
                </span>
                {pay === p.id && !p.unavailable && <Icon name="check" size={18} />}
              </button>
            ))}
          </section>

          <section className="tfs-card">
            <h2>{tt("tfoodshop.summaryTitle")}</h2>
            <dl className="tfs-summary">
              <div><dt>{tt("tfoodshop.foodTotal")}</dt><dd>{rupiah(foodTotal)}</dd></div>
              {merchantDiscount > 0 && (
                <div className="tfs-summary--minus">
                  <dt>{tt("tfoodshop.merchantPromo")}</dt><dd>−{rupiah(merchantDiscount)}</dd>
                </div>
              )}
              <div>
                <dt>{tt("tfoodshop.deliveryFee")}</dt>
                <dd>
                  {ongkir != null
                    ? rupiah(ongkir)
                    : quote.status === "failed"
                      ? "—"
                      : tt("tfoodshop.deliveryFeeLoading")}
                </dd>
              </div>
              {voucherDiscount > 0 && (
                <div className="tfs-summary--minus">
                  <dt>{tt("tfoodshop.voucher")}</dt><dd>−{rupiah(voucherDiscount)}</dd>
                </div>
              )}
              <div><dt>{tt("tfoodshop.appFee")}</dt><dd>{rupiah(APP_FEE)}</dd></div>
              <div className="tfs-summary-total">
                <dt>{tt("tfoodshop.grandTotal")}</dt>
                <dd>{grandTotal == null ? "—" : rupiah(grandTotal)}</dd>
              </div>
            </dl>
            {promoBest && (
              <p className="tfs-hint">{tt("tfoodshop.merchantPromoApplied", { name: promoBest.promo.nama })}</p>
            )}
            {promoMinHint && (
              <p className="tfs-hint">
                {tt("tfoodshop.merchantPromoHint", {
                  amount: rupiah(Number(promoMinHint.min_belanja) - foodTotal),
                  name: promoMinHint.nama,
                })}
              </p>
            )}
            {quote.status === "failed" && <p className="tfs-hint" role="alert">{tt("tfoodshop.deliveryFeeFailed")}</p>}
          </section>

          {err && (
            <p className="tfs-error" role="alert">
              {err}
              {needsLogin && <> <Link href="/dashboard/masuk">{tt("tfoodshop.login")}</Link></>}
            </p>
          )}
          {created && <p className="tfs-hint" role="status">{tt("tfoodshop.orderCreated")}</p>}

          <div className="tfs-cartbar-wrap">
            <button
              type="button"
              className="tfs-order"
              disabled={submitting || created || grandTotal == null || tooFar}
              onClick={submitOrder}
            >
              <span>{submitting ? tt("tfoodshop.ordering") : tt("tfoodshop.orderNow")}</span>
              <strong>{grandTotal == null ? "" : rupiah(grandTotal)}</strong>
            </button>
          </div>
        </>
      )}
    </main>
  );
}

// Pemilih alamat antar ringkas: GPS Lokasiku + cari alamat TomTom +
// alamat tersimpan (API /places lewat savedPlaces).
function DestinationPicker({ tt, onChoose }) {
  const [locating, setLocating] = useState(false);
  const [locateErr, setLocateErr] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [saved, setSaved] = useState([]);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    fetchSavedPlaces().then((r) => {
      if (cancelled || r.status !== "ok") return;
      setSaved(r.places.filter((p) => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng))));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) {
      setResults([]);
      setSearching(false);
      setSearched(false);
      return undefined;
    }
    const seq = ++searchSeqRef.current;
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      geocodeAddress(q, controller.signal)
        .catch(() => [])
        .then((places) => {
          if (searchSeqRef.current !== seq) return;
          setSearching(false);
          setSearched(true);
          setResults(Array.isArray(places) ? places : []);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  async function useMyLocation() {
    setLocating(true);
    setLocateErr("");
    const place = await locateMe().catch(() => null);
    setLocating(false);
    if (!place) {
      setLocateErr(tt("tfoodshop.locateFailed"));
      return;
    }
    onChoose({
      label: place.label && place.label !== "Lokasi saya" ? place.label : tt("tfoodshop.myLocation"),
      lat: place.lat,
      lng: place.lon,
    });
  }

  return (
    <div className="tfs-picker">
      <button type="button" className="tfs-choice" disabled={locating} onClick={useMyLocation}>
        <span className="tfs-choice-icon"><Icon name="target" size={18} /></span>
        <span className="tfs-choice-main">
          <strong>{locating ? tt("tfoodshop.locating") : tt("tfoodshop.useMyLocation")}</strong>
        </span>
      </button>
      {locateErr && <p className="tfs-hint" role="alert">{locateErr}</p>}
      <label className="tfs-search">
        <Icon name="search" size={17} />
        <input
          type="search"
          value={query}
          placeholder={tt("tfoodshop.searchPlaceholder")}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {searching && <p className="tfs-hint" role="status">{tt("tfoodshop.searching")}</p>}
      {!searching && searched && results.length === 0 && (
        <p className="tfs-hint">{tt("tfoodshop.searchEmpty")}</p>
      )}
      {results.map((place, i) => (
        <button
          key={`${place.lat}-${place.lon}-${i}`}
          type="button"
          className="tfs-choice"
          onClick={() => onChoose({ label: place.label || place.short, lat: place.lat, lng: place.lon })}
        >
          <span className="tfs-choice-icon"><Icon name="pin" size={17} /></span>
          <span className="tfs-choice-main"><strong>{place.short || place.label}</strong><small>{place.label}</small></span>
        </button>
      ))}
      {saved.length > 0 && (
        <>
          <h3 className="tfs-picker-title">{tt("tfoodshop.savedAddresses")}</h3>
          {saved.map((place) => (
            <button
              key={place.id}
              type="button"
              className="tfs-choice"
              onClick={() => onChoose({
                label: place.address || place.name,
                lat: Number(place.lat),
                lng: Number(place.lng),
              })}
            >
              <span className="tfs-choice-icon"><Icon name="pin" size={17} /></span>
              <span className="tfs-choice-main">
                <strong>{place.name || place.address}</strong>
                {place.address && place.name && <small>{place.address}</small>}
              </span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
