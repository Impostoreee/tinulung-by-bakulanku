// Pusat Bantuan Tinulung — pola tata letak halaman "Bantuan"
// aplikasi ojek referensi (header kembali + judul + "Laporan saya";
// baris "Riwayat transaksi"; kolom pencarian; daftar topik berikon
// dengan chevron), identitas biru Tinulung, tanpa merek/warna/
// teks/logo/aset aplikasi lain.
//
// URL TETAP /tanya-jawab (menggantikan isi FAQ lama); semua tombol
// "Bantuan" yang sudah ada tetap menaut ke sini. Topik + jawaban
// berasal dari app/lib/help-topics.js — jawaban FAQ lama dipakai
// ulang dengan angka tarif dikoreksi ke tarif live; topik tanpa
// jawaban FAQ lama mendapat penjelasan jujur singkat + tautan
// "Hubungi kami" (cs@bakulanku.web.id).
"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ServiceIcon from "../components/ServiceIcon";
import { CONTACT_EMAIL, HELP_TOPICS } from "../lib/help-topics";

function matches(text, q) {
  return text.toLowerCase().includes(q);
}

export default function HelpCenter() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState(null);

  const q = query.trim().toLowerCase();

  // Topik yang tampil: label atau salah satu tanya/jawabnya cocok
  // dengan kata kunci (bila tidak ada kata kunci, semua tampil).
  const visibleTopics = useMemo(() => {
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter((t) => {
      if (matches(t.label, q)) return true;
      return (t.faqs || []).some((f) => matches(f.q, q) || matches(f.a, q));
    });
  }, [q]);

  const active = HELP_TOPICS.find((t) => t.id === activeId) || null;

  // Pertanyaan topik aktif yang cocok dengan kata kunci.
  const activeFaqs = useMemo(() => {
    if (!active) return [];
    const faqs = active.faqs || [];
    if (!q) return faqs;
    return faqs.filter((f) => matches(f.q, q) || matches(f.a, q));
  }, [active, q]);

  function openTopic(topic) {
    if (topic.href) return; // Baris tautan (Mitra Driver) — Link yang menangani.
    setActiveId(topic.id);
  }

  // ---- Tampilan detail topik ----
  if (active) {
    return (
      <div className="hl-page">
        <div className="hl-head">
          <button
            type="button"
            className="hl-back"
            aria-label="Kembali ke daftar Bantuan"
            onClick={() => setActiveId(null)}
          >
            <ServiceIcon name="back" size={24} />
          </button>
          <h1 className="hl-title">{active.label}</h1>
        </div>

        {activeFaqs.length === 0 ? (
          <p className="hl-empty">
            {q
              ? `Tidak ada pertanyaan yang cocok dengan “${query.trim()}” di topik ini.`
              : "Belum ada pertanyaan di topik ini."}
          </p>
        ) : (
          <div className="faq">
            {activeFaqs.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        )}

        <p className="hl-contact">
          Masih butuh bantuan? Hubungi kami di{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </div>
    );
  }

  // ---- Tampilan daftar topik ----
  return (
    <div className="hl-page">
      <div className="hl-head">
        <button
          type="button"
          className="hl-back"
          aria-label="Kembali"
          onClick={() => router.back()}
        >
          <ServiceIcon name="back" size={24} />
        </button>
        <h1 className="hl-title">Bantuan</h1>
        <Link href="/tanya-jawab/laporan" className="hl-report">
          <ServiceIcon name="help" size={20} />
          <span>Laporan saya</span>
        </Link>
      </div>

      <Link href="/dashboard/aktivitas" className="hl-row">
        <span className="hl-row-icon" aria-hidden="true">
          <ServiceIcon name="receipt" size={24} />
        </span>
        <span className="hl-row-label">Riwayat transaksi</span>
        <ServiceIcon name="chevron" size={20} className="hl-row-chevron" />
      </Link>

      <h2 className="hl-section-title">Cari masalah yang lagi kamu alami</h2>
      <div className="hl-search">
        <ServiceIcon name="search" size={20} className="hl-search-icon" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ada masalah soal..."
          aria-label="Cari masalah yang lagi kamu alami"
        />
      </div>

      {visibleTopics.length === 0 ? (
        <p className="hl-empty">Tidak ada hasil untuk “{query.trim()}”.</p>
      ) : (
        <ul className="hl-topics">
          {visibleTopics.map((t) => {
            const row = (
              <>
                <span className="hl-row-icon" aria-hidden="true">
                  <ServiceIcon name={t.icon} size={24} />
                </span>
                <span className="hl-row-label">
                  {t.label}
                  {t.soon && <span className="hl-soon">Segera</span>}
                </span>
                <ServiceIcon name="chevron" size={20} className="hl-row-chevron" />
              </>
            );
            return (
              <li key={t.id} className="hl-topic">
                {t.href ? (
                  <Link href={t.href} className="hl-row">
                    {row}
                  </Link>
                ) : (
                  <button type="button" className="hl-row" onClick={() => openTopic(t)}>
                    {row}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
