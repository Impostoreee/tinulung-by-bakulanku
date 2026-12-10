"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import AddressInput from "./AddressInput";
import ServiceIcon from "./ServiceIcon";
import { fetchSavedPlaces } from "./savedPlaces";
import { getSession, getBalance } from "../lib/dashboard";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { rupiah } from "../lib/fares";

// Bagian interaktif Beranda (10 Des 2026, mengikuti screenshot
// Andrea 17:34 WIB — yang ditiru hanya TATA LETAK & ALURNYA,
// warna tetap biru Bakulanku, tanpa aset/merek ojek lain):
//   1. kolom pencarian pill "Mau diantar ke mana?" (AddressInput,
//      saran Nominatim + alamat tersimpan) — pilih saran membuka
//      /pesan-cepat dengan tujuan terisi (dest-only, lihat
//      parseRoute di app/pesan-cepat/page.jsx);
//   2. kartu hero biru muda: judul + tiga foto lingkaran lokal
//      (public/hero-motor.jpg, hero-mobil.jpg, hero-makanan.jpg)
//      + "Tarif jelas dari awal" + tombol "Pesan sekarang";
//   3. baris 3 ubin putih: T-Bike, T-Car, T-Food (Segera, tidak
//      bisa diklik, lingkaran ikon kuning pucat);
//   4. kartu baris kedua: 5 ikon bundar — T-Delivere, T-Mart,
//      T-Shop, Cek tarif, Lainnya (bottom sheet, pola .qo-overlay /
//      .qo-dialog yang sama seperti dialog penumpang QuickOrder);
//   5. kartu Saldo: saldo ASLI dari GET /api/tinulung/wallet
//      (pola yang sama seperti halaman Dompet: gagal -> saldo
//      perangkat getBalance() + catatan jujur; belum masuk ->
//      ajakan masuk, bukan angka contoh).
// File ini client component; app/beranda/page.jsx tetap server
// (metadata) dan me-render komponen ini + bagian statis.
export default function BerandaHome() {
  const router = useRouter();

  // --- Kolom pencarian: tujuan ---
  const [query, setQuery] = useState("");
  const [savedPlaces, setSavedPlaces] = useState([]);
  // Alamat tersimpan untuk saran — HANYA bila ada sesi lokal,
  // pola yang sama seperti QuickOrder. Gagal: diam saja, saran
  // Nominatim tetap jalan.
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
  // Saran Nominatim dipilih: label yang tampil di kolom adalah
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
      {/* 1. Kolom pencarian pill putih "Mau diantar ke mana?" */}
      <form className="hb-search" onSubmit={onSearchSubmit} role="search">
        <AddressInput
          label="Mau diantar ke mana?"
          ariaLabel="Mau diantar ke mana?"
          value={query}
          onChange={setQuery}
          onSelect={onPickSuggestion}
          placeholder="Mau diantar ke mana?"
          icon="pin"
          saved={savedPlaces}
          onSavedSelect={onPickSaved}
        />
      </form>

      {/* 2. Kartu hero biru muda + tiga foto lingkaran. */}
      <section className="hb-hero" aria-label="Tinulung antar ke mana saja">
        <h1>Ke mana aja, ada Tinulung yang antar.</h1>
        <div className="hb-hero-photos">
          <Image
            src="/hero-motor.jpg"
            alt="Pengendara motor di jalan kota"
            width={176}
            height={176}
            className="hb-hero-photo"
          />
          <Image
            src="/hero-mobil.jpg"
            alt="Mobil di jalan berpohon"
            width={176}
            height={176}
            className="hb-hero-photo"
          />
          <Image
            src="/hero-makanan.jpg"
            alt="Aneka hidangan antar"
            width={176}
            height={176}
            className="hb-hero-photo"
          />
        </div>
        <div className="hb-hero-foot">
          <p>Tarif jelas dari awal</p>
          <Link className="btn" href="/pesan-cepat">Pesan sekarang</Link>
        </div>
      </section>

      {/* 3. Baris ubin: T-Bike, T-Car, T-Food (Segera, tidak bisa diklik). */}
      <div className="hb-tiles">
        <Link className="hb-tile" href="/pesan-cepat?service=motor" aria-label="Pesan T-Bike">
          <span className="hb-tile-icon"><ServiceIcon name="motor" size={30} /></span>
          <span className="hb-tile-name">T-Bike</span>
          <span className="hb-tile-sub">Naik motor</span>
        </Link>
        <Link className="hb-tile" href="/pesan-cepat?service=hemat" aria-label="Pesan T-Car">
          <span className="hb-tile-icon"><ServiceIcon name="car" size={30} /></span>
          <span className="hb-tile-name">T-Car</span>
          <span className="hb-tile-sub">Naik mobil</span>
        </Link>
        <div className="hb-tile disabled" aria-disabled="true">
          <span className="hb-tile-icon hb-tile-icon-soon"><ServiceIcon name="food" size={30} /></span>
          <span className="hb-tile-name">T-Food</span>
          <span className="hb-tile-sub">Segera</span>
        </div>
      </div>

      {/* 4. Kartu baris kedua: 5 ikon bundar. */}
      <div className="hb-row2">
        <Link className="hb-mini" href="/pesan-cepat?service=dmotor" aria-label="Pesan T-Delivere">
          <span className="hb-mini-icon"><ServiceIcon name="box" size={26} /></span>
          <span className="hb-mini-name">T-Delivere</span>
        </Link>
        <Link className="hb-mini" href="/pesan-cepat?service=tmart" aria-label="Pesan T-Mart">
          <span className="hb-mini-icon"><ServiceIcon name="home" size={26} /></span>
          <span className="hb-mini-name">T-Mart</span>
        </Link>
        <Link className="hb-mini" href="/pesan-cepat?service=tshop" aria-label="Pesan T-Shop">
          <span className="hb-mini-icon"><ServiceIcon name="tag" size={26} /></span>
          <span className="hb-mini-name">T-Shop</span>
        </Link>
        <Link className="hb-mini" href="/kalkulator-tarif" aria-label="Cek tarif">
          <span className="hb-mini-icon"><ServiceIcon name="receipt" size={26} /></span>
          <span className="hb-mini-name">Cek tarif</span>
        </Link>
        <button type="button" className="hb-mini" onClick={() => setSheetOpen(true)} aria-label="Lainnya" aria-haspopup="dialog">
          <span className="hb-mini-icon"><ServiceIcon name="dots" size={26} /></span>
          <span className="hb-mini-name">Lainnya</span>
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
            aria-label="Lainnya"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="qo-sheet-handle" aria-hidden="true" />
            <button type="button" className="qo-dialog-x" onClick={closeSheet} aria-label="Tutup">✕</button>
            <h2 className="qo-sheet-title">Lainnya</h2>
            <div className="hb-sheet-links">
              <Link href="/layanan" onClick={closeSheet}>
                <span>Layanan</span>
                <ServiceIcon name="chevron" size={20} />
              </Link>
              <Link href="/wilayah-layanan" onClick={closeSheet}>
                <span>Wilayah layanan</span>
                <ServiceIcon name="chevron" size={20} />
              </Link>
              <Link href="/cara-pesan" onClick={closeSheet}>
                <span>Cara pesan</span>
                <ServiceIcon name="chevron" size={20} />
              </Link>
              <Link href="/tanya-jawab" onClick={closeSheet}>
                <span>Tanya jawab</span>
                <ServiceIcon name="chevron" size={20} />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* 5. Kartu Saldo (putih): saldo asli, bukan angka contoh. */}
      <section className="hb-wallet" aria-label="Saldo Bakulanku">
        <p className="hb-wallet-label">
          <ServiceIcon name="wallet" size={22} /> Saldo Bakulanku
        </p>
        {walletLoading && <p className="hb-wallet-balance">Memuat saldo…</p>}
        {!walletLoading && !loggedIn && (
          <>
            <p className="hb-wallet-balance">Masuk untuk melihat saldo</p>
            <p className="hb-wallet-note">
              <Link href="/masuk">Masuk</Link> untuk melihat saldo dan riwayat dompetmu.
            </p>
          </>
        )}
        {!walletLoading && loggedIn && (
          <>
            <p className="hb-wallet-balance">{rupiah(balance)}</p>
            {!synced && (
              <p className="hb-wallet-note">Saldo perangkat, belum tersinkron dengan server.</p>
            )}
          </>
        )}
        <div className="hb-wallet-actions">
          <Link className="btn" href="/dashboard/dompet#topup">
            <ServiceIcon name="plus" size={18} /> Isi saldo
          </Link>
          <Link className="btn btn-ghost" href="/dashboard/dompet#riwayat">
            <ServiceIcon name="history" size={18} /> Riwayat
          </Link>
        </div>
      </section>
    </>
  );
}
