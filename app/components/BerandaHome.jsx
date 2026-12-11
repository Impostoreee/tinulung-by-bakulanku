"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import AddressInput from "./AddressInput";
import ServiceIcon from "./ServiceIcon";
import { fetchSavedPlaces } from "./savedPlaces";
import { getSession, getBalance } from "../lib/dashboard";
import { useLanguage } from "./LanguageProvider";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { rupiah, SERVICES } from "../lib/fares";

// Tarif dasar ASLI untuk badge kartu hero (dari konstanta tarif
// klien yang sama seperti kalkulator — bukan angka promo):
// T-Bike (motor) Rp5.000, T-Car Hemat Rp11.000.
const BIKE_BASE = SERVICES.find((s) => s.id === "motor")?.base ?? 5000;
const CAR_BASE = SERVICES.find((s) => s.id === "hemat")?.base ?? 11000;
const FOOD_BASE = SERVICES.find((s) => s.id === "tfood")?.base ?? 3000;

// Bagian interaktif Beranda (10 Des 2026, hero banner gaya
// screenshot Gojek Andrea 17:45 WIB — yang ditiru hanya KOMPOSISI
// & GAYANYA (ilustrasi latar full-bleed + pencarian menumpuk di
// atas + 3 kartu putih di bawah); ilustrasi banner dari Andrea
// sendiri (public/hero-banner.jpg, 18:24 WIB), tanpa badge
// wordmark di hero (logo tetap ada di header), warna tetap biru
// Bakulanku, tanpa aset/merek ojek lain, tanpa angka promo
// karangan):
//   1. hero banner: ilustrasi latar + kolom pencarian pill
//      menumpuk di atas (AddressInput, saran TomTom + alamat
//      tersimpan — pilih saran membuka /pesan-cepat dengan tujuan
//      terisi, dest-only, lihat parseRoute di
//      app/pesan-cepat/page.jsx) + 3 kartu layanan menumpuk di
//      bawah (T-Bike "Mulai Rp5.000", T-Car "Mulai Rp11.000",
//      T-Food "Mulai Rp3.000" — T-Food live sejak 11 Des 2026,
//      kartu aktif membuka wizard T-Food);
//   2. kartu baris kedua: 5 ikon bundar — T-Delivere, T-Mart,
//      T-Shop, Cek tarif, Lainnya (bottom sheet, pola .qo-overlay /
//      .qo-dialog yang sama seperti dialog penumpang QuickOrder);
//   3. kartu Saldo: saldo ASLI dari GET /api/tinulung/wallet
//      (pola yang sama seperti halaman Dompet: gagal -> saldo
//      perangkat getBalance() + catatan jujur; belum masuk ->
//      ajakan masuk, bukan angka contoh).
// Kartu hero lama (judul + 3 foto lingkaran + "Pesan sekarang") dan
// 3 ubin lama SUDAH DIGANTI hero banner ini (10 Des 2026) — judul
// "Ke mana aja, ada Tinulung yang antar." tidak lagi tampil sebagai
// judul besar hero. Foto hero lama (hero-motor/mobil/makanan.jpg)
// tetap di repo, tidak dipakai lagi di Beranda.
// File ini client component; app/beranda/page.jsx tetap server
// (metadata) dan me-render komponen ini + bagian statis.
export default function BerandaHome() {
  const router = useRouter();
  const { t } = useLanguage();

  // --- Kolom pencarian: tujuan ---
  const [query, setQuery] = useState("");
  const [savedPlaces, setSavedPlaces] = useState([]);
  // Alamat tersimpan untuk saran — HANYA bila ada sesi lokal,
  // pola yang sama seperti QuickOrder. Gagal: diam saja, saran
  // Saran TomTom tetap jalan.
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
  // Saran TomTom dipilih: label yang tampil di kolom adalah
  // s.short, jadi itu yang dipakai sebagai label tujuan.
  function onPickSuggestion(s) {
    if (s && Number.isFinite(s.lat) && Number.isFinite(s.lon)) {
      goWithDest(s.short || s.label, s.lat, s.lon);
    }
  }
  // Alamat tersimpan dipilih: label tujuan = alamatnya (pola yang
  // sama seperti QuickOrder).
  function onPickSaved(p) {
    if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
      goWithDest(p.address || p.name, p.lat, p.lng);
    }
  }
  // Enter tanpa memilih saran: buka /pesan-cepat tanpa prefill
  // (kolom jemput & tujuan kosong seperti biasa).
  function onSearchSubmit(e) {
    e.preventDefault();
    router.push("/pesan-cepat");
  }

  // --- Bottom sheet "Lainnya" ---
  const [sheetOpen, setSheetOpen] = useState(false);
  function closeSheet() {
    setSheetOpen(false);
  }

  // --- Kartu Saldo: saldo ASLI, pola yang sama seperti Dompet ---
  const [walletLoading, setWalletLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [balance, setBalance] = useState(0);
  const [synced, setSynced] = useState(false);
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
      // API gagal / angka tidak valid: saldo perangkat + catatan
      // jujur (sama seperti halaman Dompet) — bukan angka contoh.
      setBalance(getBalance());
      setSynced(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      {/* 1. Hero banner: ilustrasi latar full-bleed + kolom pencarian
          pill putih menumpuk di atas + 3 kartu layanan putih
          menumpuk di bawah banner. Tanpa badge wordmark di hero
          (logo tetap ada di header). */}
      <section className="hb-banner" aria-label={t("home.heroAria")}>
        <div className="hb-banner-media">
          <Image
            src="/hero-banner.jpg"
            alt={t("home.heroImgAlt")}
            fill
            sizes="(max-width: 600px) 100vw, 600px"
            priority
          />
        </div>
        <form className="hb-search hb-banner-search" onSubmit={onSearchSubmit} role="search">
          <AddressInput
            label={t("home.searchLabel")}
            ariaLabel={t("home.searchLabel")}
            value={query}
            onChange={setQuery}
            onSelect={onPickSuggestion}
            placeholder={t("home.searchLabel")}
            icon="pin"
            saved={savedPlaces}
            onSavedSelect={onPickSaved}
          />
        </form>
        <div className="hb-cards">
          <Link className="hb-card" href="/pesan-cepat?service=motor" aria-label={t("home.bookBike")}>
            <span className="hb-card-icon"><ServiceIcon name="motor" size={34} /></span>
            <span className="hb-card-badge">{t("home.from")} {rupiah(BIKE_BASE)}</span>
            <span className="hb-card-name">T-Bike</span>
          </Link>
          <Link className="hb-card" href="/pesan-cepat?service=hemat" aria-label={t("home.bookCar")}>
            <span className="hb-card-icon"><ServiceIcon name="car" size={34} /></span>
            <span className="hb-card-badge">{t("home.from")} {rupiah(CAR_BASE)}</span>
            <span className="hb-card-name">T-Car</span>
          </Link>
          <Link className="hb-card" href="/pesan-cepat?service=tfood" aria-label={t("home.bookFood")}>
            <span className="hb-card-icon"><ServiceIcon name="food" size={34} /></span>
            <span className="hb-card-badge">{t("home.from")} {rupiah(FOOD_BASE)}</span>
            <span className="hb-card-name">T-Food</span>
          </Link>
        </div>
      </section>

      {/* 2. Kartu baris kedua: 5 ikon bundar. */}
      <div className="hb-row2">
        <Link className="hb-mini" href="/pesan-cepat?service=dmotor" aria-label={t("home.bookDelivere")}>
          <span className="hb-mini-icon"><ServiceIcon name="box" size={26} /></span>
          <span className="hb-mini-name">T-Delivere</span>
        </Link>
        <Link className="hb-mini" href="/pesan-cepat?service=tmart" aria-label={t("home.bookMart")}>
          <span className="hb-mini-icon"><ServiceIcon name="home" size={26} /></span>
          <span className="hb-mini-name">T-Mart</span>
        </Link>
        <Link className="hb-mini" href="/pesan-cepat?service=tshop" aria-label={t("home.bookShop")}>
          <span className="hb-mini-icon"><ServiceIcon name="tag" size={26} /></span>
          <span className="hb-mini-name">T-Shop</span>
        </Link>
        <Link className="hb-mini" href="/kalkulator-tarif" aria-label={t("home.checkFares")}>
          <span className="hb-mini-icon"><ServiceIcon name="receipt" size={26} /></span>
          <span className="hb-mini-name">{t("home.checkFares")}</span>
        </Link>
        <button type="button" className="hb-mini" onClick={() => setSheetOpen(true)} aria-label={t("home.more")} aria-haspopup="dialog">
          <span className="hb-mini-icon"><ServiceIcon name="dots" size={26} /></span>
          <span className="hb-mini-name">{t("home.more")}</span>
        </button>
      </div>

      {/* Bottom sheet "Lainnya" — pola .qo-overlay/.qo-dialog yang
          sama seperti dialog penumpang QuickOrder; tutup lewat tombol
          tutup atau ketuk latar. */}
      {sheetOpen && (
        <div className="qo-overlay" onClick={closeSheet}>
          <div
            className="qo-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("home.more")}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="qo-sheet-handle" aria-hidden="true" />
            <button type="button" className="qo-dialog-x" onClick={closeSheet} aria-label={t("common.close")}>✕</button>
            <h2 className="qo-sheet-title">{t("home.more")}</h2>
            <div className="hb-sheet-links">
              <Link href="/layanan" onClick={closeSheet}>
                <span>{t("home.services")}</span>
                <ServiceIcon name="chevron" size={20} />
              </Link>
              <Link href="/wilayah-layanan" onClick={closeSheet}>
                <span>{t("home.serviceArea")}</span>
                <ServiceIcon name="chevron" size={20} />
              </Link>
              <Link href="/cara-pesan" onClick={closeSheet}>
                <span>{t("home.howToOrder")}</span>
                <ServiceIcon name="chevron" size={20} />
              </Link>
              <Link href="/tanya-jawab" onClick={closeSheet}>
                <span>{t("home.faq")}</span>
                <ServiceIcon name="chevron" size={20} />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* 3. Kartu Saldo (putih, satu baris): saldo kiri, aksi bulat kanan. */}
      <section className="hb-wallet" aria-label="Saldo Bakulanku">
        <div className="hb-wallet-left">
          <p className="hb-wallet-label">Saldo Bakulanku</p>
          {walletLoading && <p className="hb-wallet-balance hb-wallet-balance--text">{t("home.walletLoading")}</p>}
          {!walletLoading && !loggedIn && (
            <>
              <p className="hb-wallet-balance hb-wallet-balance--text">{t("home.walletLogin")}</p>
              <p className="hb-wallet-note">
                <Link href="/masuk">{t("home.walletLoginCta")}</Link> {t("home.walletLoginSuffix")}
              </p>
            </>
          )}
          {!walletLoading && loggedIn && (
            <>
              <p className="hb-wallet-balance">{rupiah(balance)}</p>
              {!synced && (
                <p className="hb-wallet-note">{t("home.walletNotSynced")}</p>
              )}
            </>
          )}
        </div>
        <div className="hb-wallet-actions">
          <Link className="hb-wallet-action" href="/dashboard/dompet#topup">
            <span className="hb-wallet-circle"><ServiceIcon name="plus" size={22} /></span>
            <span>{t("home.topUp")}</span>
          </Link>
          <Link className="hb-wallet-action" href="/dashboard/dompet#riwayat">
            <span className="hb-wallet-circle"><ServiceIcon name="history" size={22} /></span>
            <span>{t("home.history")}</span>
          </Link>
        </div>
      </section>
    </>
  );
}
