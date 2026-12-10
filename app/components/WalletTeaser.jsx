// Kartu saldo ala Gojek/GoPay di Beranda: kartu navy gelap di atas
// dengan saldo + tombol aksi pill. Saldo dibaca dari dompet lokal
// (getBalance); bila belum masuk, tampil ajakan masuk, tanpa angka
// saldo contoh yang dikarang.
"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { getSession, getBalance } from "../lib/dashboard";
import { rupiah } from "../lib/fares";
import ServiceIcon from "./ServiceIcon";

export default function WalletTeaser() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(null);
  const [balance, setBalance] = useState(0);

  useEffect(() => {
    setSession(getSession());
    setBalance(getBalance());
    setReady(true);
  }, []);

  if (!ready) return null;

  return (
    <section className="wallet-hero" aria-label="Saldo Bakulanku">
      <div className="wallet-hero-head">
        <img src="/dompet-bakulanku-tinulung.png" alt="" aria-hidden="true" className="wallet-logo" />
        <div>
          <h2 className="wallet-hero-title">Saldo Bakulanku × Tinulung</h2>
          <p className="wallet-hero-sub">Satu dompet untuk toko Bakulanku dan Tinulung.</p>
        </div>
      </div>
      {session ? (
        <>
          <p className="wallet-balance">{rupiah(balance)}</p>
          <div className="wallet-hero-actions">
            <Link className="btn btn-light" href="/dashboard/dompet">Top Up Saldo</Link>
            <Link className="btn btn-outline-light" href="/dashboard/pesan">Pesan Sekarang</Link>
          </div>
        </>
      ) : (
        <>
          <p className="wallet-hero-sub">Masuk untuk melihat saldo dan membayar pesanan dengan Saldo Bakulanku.</p>
          <div className="wallet-hero-actions">
            <Link className="btn btn-light" href="/masuk">Masuk</Link>
            <Link className="btn btn-outline-light" href="/daftar">Daftar</Link>
          </div>
        </>
      )}
      <p className="wallet-hero-note">
        <ServiceIcon name="wallet" size={16} /> Bayar dengan Saldo, Tunai, atau QRIS.
      </p>
    </section>
  );
}
