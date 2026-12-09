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
            f
          </a>
          <a
            href="https://x.com/Bakulanku_store"
            target="_blank"
            rel="noreferrer"
            className="ft-social"
            aria-label="X Bakulanku"
          >
            𝕏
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
        <p className="ft-brand-name">Tinulung by Bakulanku</p>
        <p>
          Wilayah layanan: Kota Madiun, Kabupaten Madiun, Magetan, Ngawi,
          Ponorogo, Pacitan.
        </p>
      </div>

      <p className="ft-copy">© 2026 Tinulung · by Bakulanku.</p>
    </footer>
  );
}
