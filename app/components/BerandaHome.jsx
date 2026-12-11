"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AddressInput from "./AddressInput";
import ServiceIcon, { PastelServiceIcon } from "./ServiceIcon";
import { fetchSavedPlaces } from "./savedPlaces";
import { getSession, getAccount, getBalance } from "../lib/dashboard";
import { useLanguage } from "./LanguageProvider";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { rupiah, SERVICES } from "../lib/fares";
import { PROMOS } from "../lib/promos";
import { locateMe } from "../lib/tomtom";

// Tarif dasar ASLI T-Food untuk label "ongkir mulai" kartu merchant
// (konstanta tarif klien yang sama seperti kalkulator/wizard).
const FOOD_BASE = SERVICES.find((s) => s.id === "tfood")?.base ?? 3000;
// Banner promo: voucher ASLI pertama (Diskon Rp5.000) dari data
// voucher app/lib/promos.js — bukan teks karangan.
const PROMO = PROMOS.find((p) => p.id === "diskon-5000") || PROMOS[0];

// Grid layanan 4×2 (Figma 11 Des 2026): ikon pastel per layanan,
// semua menaut ke tujuan nyata yang sudah ada.
const SERVICE_GRID = [
  { key: "bike", label: "T-Bike", icon: "motor", tone: "blue", href: "/pesan-cepat?service=motor", aria: "home.bookBike" },
  { key: "car", label: "T-Car", icon: "car", tone: "sky", href: "/pesan-cepat?service=hemat", aria: "home.bookCar" },
  { key: "delivere", label: "T-Delivere", icon: "box", tone: "violet", href: "/pesan-cepat?service=dmotor", aria: "home.bookDelivere" },
  { key: "food", label: "T-Food", icon: "food", tone: "peach", href: "/pesan-cepat?service=tfood", aria: "home.bookFood" },
  { key: "mart", label: "T-Mart", icon: "store", tone: "teal", href: "/pesan-cepat?service=tmart", aria: "home.bookMart" },
  { key: "shop", label: "T-Shop", icon: "bag", tone: "pink", href: "/pesan-cepat?service=tshop", aria: "home.bookShop" },
  { key: "promo", labelKey: "home.promoTile", icon: "percent", tone: "yellow", href: "/dashboard/promo", aria: "home.promoTile" },
  { key: "more", labelKey: "home.more", icon: "grid", tone: "gray", href: "/dashboard/layanan", aria: "home.more" },
];

// Beranda gaya Figma (penyelarasan 11 Des 2026, Kelompok A —
// persetujuan Andrea 17:37 WIB; yang ditiru komposisi/gaya desain,
// identitas gradasi biru Tinulung tetap, tanpa aset/merek lain,
// tanpa angka karangan):
//   1. header gradasi biru: sapaan (nama sesi lokal bila masuk) +
//      lokasi + avatar (inisial, pola pf-avatar) + pill pencarian
//      putih. Pill TETAP AddressInput yang ada (saran TomTom +
//      alamat tersimpan -> /pesan-cepat dengan tujuan terisi;
//      Enter -> /pesan-cepat) — tidak ada mesin pencarian baru.
//   2. kartu saldo tumpang tindih di bawah header: "Saldo
//      Tinulung" + saldo ASLI (GET /wallet, pola Dompet: gagal ->
//      saldo perangkat + catatan jujur; belum masuk -> ajakan
//      masuk) + Poin ASLI (GET /points, pola Dompet/Profil: gagal
//      -> tidak menampilkan angka) + aksi Bayar / Top Up / Poin
//      ke bagian Dompet yang sesuai.
//   3. grid layanan 4 kolom × 2 baris ikon pastel.
//   4. banner promo gradasi biru dari voucher asli (PROMOS).
//   5. "Jelajahi T-Food" HANYA bila GET /food/merchants
//      mengembalikan merchant aktif (publik: APPROVED + aktif);
//      kosong/gagal -> bagian ini tidak tampil sama sekali.
// Menu bawah floating yang ada tetap (BottomNav di AppShell).
export default function BerandaHome() {
  const router = useRouter();
  const { lang, t } = useLanguage();

  // --- Sapaan + avatar: nama dari sesi lokal/akun perangkat yang
  // sudah ada (pola Profil); belum masuk -> sapaan umum. ---
  const [firstName, setFirstName] = useState("");
  const [greetingKey, setGreetingKey] = useState("home.greetMorning");
  useEffect(() => {
    const name = getAccount()?.name || getSession()?.name || "";
    setFirstName(String(name).trim().split(/\s+/)[0] || "");
    const h = new Date().getHours();
    setGreetingKey(
      h < 11 ? "home.greetMorning" : h < 15 ? "home.greetAfternoon" : h < 19 ? "home.greetEvening" : "home.greetNight"
    );
  }, []);

  // --- Lokasi header: wilayah layanan sebagai bawaan jujur; bila
  // izin geolokasi SUDAH diberikan, label lokasi asli dari
  // locateMe() (TomTom, fungsi yang sama seperti wizard). Ketuk
  // lokasi meminta lokasi saat itu juga (gestur pengguna) — tidak
  // ada prompt izin otomatis saat Beranda dibuka. ---
  const [locationLabel, setLocationLabel] = useState("");
  useEffect(() => {
    let cancelled = false;
    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "geolocation" })
        .then((st) => {
          if (cancelled || st.state !== "granted") return;
          locateMe().then((p) => {
            if (!cancelled && p?.short) setLocationLabel(p.short);
          });
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);
  function onLocationTap() {
    locateMe().then((p) => {
      if (p?.short) setLocationLabel(p.short);
    });
  }

  // --- Pill pencarian: tujuan (AddressInput yang ada) ---
  const [query, setQuery] = useState("");
  const [savedPlaces, setSavedPlaces] = useState([]);
  useEffect(() => {
    if (!getSession()) return;
    let cancelled = false;
    fetchSavedPlaces().then((r) => {
      if (cancelled) return;
      if (r.status === "ok") {
        setSavedPlaces(
          r.places.filter((p) => typeof p.lat === "number" && typeof p.lng === "number")
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function goWithDest(label, lat, lon) {
    const q = `dest=${encodeURIComponent(label)}&dest_lat=${lat}&dest_lng=${lon}`;
    router.push(`/pesan-cepat?${q}`);
  }
  function onPickSuggestion(s) {
    if (s && Number.isFinite(s.lat) && Number.isFinite(s.lon)) {
      goWithDest(s.short || s.label, s.lat, s.lon);
    }
  }
  function onPickSaved(p) {
    if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
      goWithDest(p.address || p.name, p.lat, p.lng);
    }
  }
  function onSearchSubmit(e) {
    e.preventDefault();
    router.push("/pesan-cepat");
  }

  // --- Kartu saldo + poin ASLI (pola Dompet/Profil) ---
  const [walletLoading, setWalletLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [balance, setBalance] = useState(0);
  const [synced, setSynced] = useState(false);
  // null = poin belum termuat/gagal -> jangan tampilkan angka.
  const [points, setPoints] = useState(null);
  useEffect(() => {
    if (!getSession()) {
      setWalletLoading(false);
      setLoggedIn(false);
      return;
    }
    setLoggedIn(true);
    let cancelled = false;
    apiFetch("/wallet", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setWalletLoading(false);
      if (r.ok) {
        const d = r.data || {};
        const v = d.balance ?? d.saldo;
        if (typeof v === "number" && v >= 0) {
          setBalance(v);
          setSynced(true);
          return;
        }
      }
      setBalance(getBalance());
      setSynced(false);
    });
    apiFetch("/points", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      if (r.ok && typeof r.data?.points_balance === "number") {
        setPoints(r.data.points_balance);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // --- Jelajahi T-Food: hanya merchant aktif dari API publik ---
  const [merchants, setMerchants] = useState([]);
  useEffect(() => {
    let cancelled = false;
    apiFetch("/food/merchants").then((r) => {
      if (cancelled) return;
      if (r.ok && Array.isArray(r.data?.merchants)) {
        setMerchants(r.data.merchants.filter((m) => m && m.aktif !== false));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const promoTitle = lang === "en" ? PROMO.bannerTitle_en || PROMO.bannerTitle : PROMO.bannerTitle;
  const promoTerms =
    lang === "en" ? PROMO.terms_en?.[1] || PROMO.terms[1] : PROMO.terms[1];
  const promoService =
    lang === "en" ? PROMO.serviceLabel_en || PROMO.serviceLabel : PROMO.serviceLabel;

  return (
    <>
      {/* 1. Header gradasi biru + pill pencarian. */}
      <section className="hb-head" aria-label={t("home.heroAria")}>
        <div className="hb-head-row">
          <div className="hb-head-text">
            <p className="hb-greet">
              {firstName
                ? t(greetingKey).replace("{name}", firstName)
                : t("home.greetGuest")}
            </p>
            <button type="button" className="hb-location" onClick={onLocationTap} aria-label={t("home.locationAria")}>
              <ServiceIcon name="pin" size={16} />
              <span>{locationLabel || t("home.locationDefault")}</span>
              <ServiceIcon name="chevron" size={14} />
            </button>
          </div>
          <Link
            className="hb-avatar"
            href={loggedIn ? "/dashboard/profil" : "/masuk"}
            aria-label={t("home.profileAria")}
          >
            {firstName ? (
              <span aria-hidden="true">{firstName.charAt(0).toUpperCase()}</span>
            ) : (
              <ServiceIcon name="user" size={22} />
            )}
          </Link>
        </div>
        <form className="hb-search hb-head-search" onSubmit={onSearchSubmit} role="search">
          <span className="hb-search-icon" aria-hidden="true">
            <ServiceIcon name="search" size={20} />
          </span>
          <AddressInput
            label={t("home.searchPill")}
            ariaLabel={t("home.searchPill")}
            value={query}
            onChange={setQuery}
            onSelect={onPickSuggestion}
            placeholder={t("home.searchPill")}
            saved={savedPlaces}
            onSavedSelect={onPickSaved}
          />
        </form>
      </section>

      {/* 2. Kartu saldo tumpang tindih di bawah header. */}
      <section className="hb-wallet2" aria-label={t("home.walletTitle")}>
        <div className="hb-wallet2-top">
          <div className="hb-wallet2-main">
            <p className="hb-wallet2-label">
              <ServiceIcon name="wallet" size={18} /> {t("home.walletTitle")}
            </p>
            {walletLoading && (
              <p className="hb-wallet2-balance hb-wallet2-balance--text">{t("home.walletLoading")}</p>
            )}
            {!walletLoading && !loggedIn && (
              <>
                <p className="hb-wallet2-balance hb-wallet2-balance--text">{t("home.walletLogin")}</p>
                <p className="hb-wallet2-note">
                  <Link href="/masuk">{t("home.walletLoginCta")}</Link> {t("home.walletLoginSuffix")}
                </p>
              </>
            )}
            {!walletLoading && loggedIn && (
              <>
                <p className="hb-wallet2-balance">{rupiah(balance)}</p>
                {!synced && <p className="hb-wallet2-note">{t("home.walletNotSynced")}</p>}
              </>
            )}
          </div>
          {loggedIn && points !== null && (
            <Link className="hb-points" href="/dashboard/dompet#tukar-poin">
              <span className="hb-points-value">
                <ServiceIcon name="star" size={16} />
                {points.toLocaleString(lang === "en" ? "en-US" : "id-ID")}
              </span>
              <span className="hb-points-label">{t("home.pointsLabel")}</span>
            </Link>
          )}
        </div>
        <div className="hb-wallet2-divider" aria-hidden="true" />
        <div className="hb-wallet2-actions">
          <Link className="hb-wallet2-action" href="/dashboard/dompet">
            <span className="hb-wallet2-circle"><ServiceIcon name="scan" size={22} /></span>
            <span>{t("home.pay")}</span>
          </Link>
          <Link className="hb-wallet2-action" href="/dashboard/dompet#topup">
            <span className="hb-wallet2-circle"><ServiceIcon name="plus" size={22} /></span>
            <span>{t("home.topUpTile")}</span>
          </Link>
          <Link className="hb-wallet2-action" href="/dashboard/dompet#tukar-poin">
            <span className="hb-wallet2-circle"><ServiceIcon name="star" size={22} /></span>
            <span>{t("home.pointsLabel")}</span>
          </Link>
        </div>
      </section>

      {/* 3. Grid layanan 4×2 ikon pastel. */}
      <nav className="hb-grid" aria-label={t("home.services")}>
        {SERVICE_GRID.map((s) => (
          <Link key={s.key} className="hb-tile" href={s.href} aria-label={t(s.aria)}>
            <PastelServiceIcon name={s.icon} tone={s.tone} size={28} />
            <span className="hb-tile-name">{s.label || t(s.labelKey)}</span>
          </Link>
        ))}
      </nav>

      {/* 4. Banner promo gradasi biru — voucher asli PROMOS. */}
      <Link className="hb-promo" href="/dashboard/promo" aria-label={`${promoTitle} — ${promoService}`}>
        <span className="hb-promo-icon" aria-hidden="true">
          <ServiceIcon name="percent" size={30} />
        </span>
        <span className="hb-promo-text">
          <strong>{promoTitle}</strong>
          <small>
            {promoService} · {promoTerms}
          </small>
        </span>
        <span className="hb-promo-cta">{t("home.promoCta")}</span>
      </Link>

      {/* 5. Jelajahi T-Food — hanya bila ada merchant aktif. */}
      {merchants.length > 0 && (
        <section className="hb-food" aria-label={t("home.exploreFood")}>
          <div className="hb-food-head">
            <h2>{t("home.exploreFood")}</h2>
            <Link href="/pesan-cepat?service=tfood">{t("home.promoSeeAll")}</Link>
          </div>
          <div className="hb-food-row">
            {merchants.map((m) => {
              const rating = [m.rating, m.avg_rating, m.average_rating].find(
                (v) => typeof v === "number" && v > 0
              );
              return (
                <Link key={m.id} className="hb-merchant" href="/pesan-cepat?service=tfood">
                  {m.foto_url ? (
                    // Foto merchant asli dari API (bukan aset contoh).
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="hb-merchant-img" src={m.foto_url} alt="" loading="lazy" />
                  ) : (
                    <span className="hb-merchant-img hb-merchant-img--empty" aria-hidden="true">
                      <ServiceIcon name="food" size={30} />
                    </span>
                  )}
                  <span className="hb-merchant-name">{m.nama}</span>
                  <span className="hb-merchant-meta">
                    {rating !== undefined && (
                      <span className="hb-merchant-rating">
                        <ServiceIcon name="star" size={13} />
                        {rating.toLocaleString(lang === "en" ? "en-US" : "id-ID", {
                          maximumFractionDigits: 1,
                        })}
                      </span>
                    )}
                    <span>
                      {t("home.deliveryFrom")} {rupiah(FOOD_BASE)}
                    </span>
                  </span>
                  {m.is_open === false && (
                    <span className="hb-merchant-closed">{t("home.merchantClosed")}</span>
                  )}
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}
