"use client";

import { useState } from "react";
import Link from "next/link";
import BrandLogo from "./BrandLogo";

// Footer Tinulung — GAYA meniru footer Bakulanku (latar navy sangat
// gelap, judul putih tebal, teks abu-abu, garis pemisah tipis, accordion
// satu kolom, baris label-kiri/ikon-kanan), tetapi ISINYA dibuat sendiri
// untuk Tinulung: tidak ada tulisan, alamat, atau kontak Bakulanku yang
// disalin. Accordion tertutup dulu dan hanya satu yang terbuka.
const SECTIONS = [
  {
    title: "Layanan pelanggan",
    links: [
      { href: "/layanan", label: "T-Bike" },
      { href: "/layanan", label: "T-Car" },
      { href: "/layanan", label: "T-Delivere" },
      { href: "/layanan", label: "T-Food" },
      { href: "/cara-pesan", label: "Cara Pesan" },
      { href: "/tanya-jawab", label: "Tanya Jawab" },
      { href: "/tanya-jawab", label: "Syarat & Ketentuan" },
      { href: "/tanya-jawab", label: "Kebijakan Privasi" },
    ],
  },
  {
    title: "Jelajahi Tinulung",
    links: [
      { href: "/beranda", label: "Beranda" },
      { href: "/layanan", label: "Layanan" },
      { href: "/kalkulator-tarif", label: "Kalkulator Tarif" },
      { href: "/wilayah-layanan", label: "Wilayah Layanan" },
      { href: "/cara-pesan", label: "Cara Pesan" },
      { href: "/form-pemesanan", label: "Form Pemesanan" },
    ],
  },
];

export default function SiteFooter() {
  const [open, setOpen] = useState(null);
  return (
    <footer className="site-footer">
      {SECTIONS.map((sec, i) => (
        <div className="ft-acc" key={sec.title}>
          <button
            type="button"
            className="ft-acc-btn"
            aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)}
          >
            <span>{sec.title}</span>
            <span className="ft-chevron" aria-hidden="true">{open === i ? "▴" : "▾"}</span>
          </button>
          {open === i && (
            <ul className="ft-acc-links">
              {sec.links.map((l) => (
                <li key={l.label}>
                  <Link href={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      <div className="ft-row">
        <span className="ft-row-label">Pembayaran</span>
        <span className="ft-pays">
          <span className="ft-pay ft-pay-light">Tunai</span>
          <span className="ft-pay ft-pay-blue">QRIS</span>
          <span className="ft-pay ft-pay-outline">Saldo Bakulanku</span>
        </span>
      </div>

      <div className="ft-row">
        <span className="ft-row-label">Ikuti Kami</span>
        <span className="ft-socials">
          <a
            href="https://www.facebook.com/Bakulan"
            target="_blank"
            rel="noreferrer"
            className="ft-social"
            aria-label="Facebook Bakulanku"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M13.5 21.9v-7.8h2.6l.4-3h-3V9.2c0-.9.3-1.5 1.5-1.5h1.6V5c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.4H8.1v3h2.6v7.8h2.8z" /></svg>
          </a>
          <a
            href="https://x.com/Bakulanku_store"
            target="_blank"
            rel="noreferrer"
            className="ft-social"
            aria-label="X Bakulanku"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M17.7 3H21l-7.3 8.3L22.2 21h-6.7l-5.2-6.3L4.3 21H1l7.8-8.9L1.8 3h6.9l4.7 5.7L17.7 3Zm-1.2 16.1h1.9L7.1 4.9H5.1l11.4 14.1Z" /></svg>
          </a>
        </span>
      </div>

      <div className="ft-block">
        <h3>Layanan Pengaduan Konsumen</h3>
        <p>
          Punya keluhan soal pesanan? Hubungi kami lewat{" "}
          <a href="https://ordertinulung.bakulanku.web.id" target="_blank" rel="noreferrer">
            dashboard pelanggan
          </a>{" "}
          atau email{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>. Nomor
          WhatsApp admin sedang disiapkan dan akan diumumkan di halaman ini.
        </p>
      </div>

      <div className="ft-block ft-brand">
        <div className="ft-brand-logo">
          <BrandLogo variant="dark" />
        </div>
        <p className="ft-tagline">OJEK &amp; ANTAR PAKET LOKAL</p>
        <p>
          Wilayah layanan: Kota Madiun, Kabupaten Madiun, Magetan, Ngawi,
          Ponorogo, Pacitan.
        </p>
      </div>

      <p className="ft-copy">© 2026 Tinulung.</p>
    </footer>
  );
}
