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
//
// DUA BAHASA (i18n, 10 Des 2026): semua string UI lewat
// t("help.…"); label topik dan tanya/jawab memilih versi Inggris
// (label_en/q_en/a_en) bila bahasa aktif "en" dan field _en
// terisi, bila tidak fallback ke Indonesia. Pencarian mencocokkan
// kedua bahasa supaya hasil tetap ketemu apa pun bahasanya.
"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ServiceIcon from "../components/ServiceIcon";
import { CONTACT_EMAIL, HELP_TOPICS } from "../lib/help-topics";
import { useLanguage } from "../components/LanguageProvider";

// Tone ubin pastel per topik (pola referensi; id dari help-topics).
const TOPIC_TONE = {
  "t-bike": "blue",
  "t-car": "sky",
  "t-delivere": "peach",
  "t-mart": "teal",
  "t-shop": "violet",
  "t-food": "pink",
  "sering-dicari": "yellow",
  keamanan: "blue",
  akun: "violet",
  "masalah-aplikasi": "gray",
  saldo: "sky",
  poin: "yellow",
  promo: "pink",
  chat: "teal",
  mitra: "peach",
  tentang: "gray",
};

function matches(text, q) {
  return (text || "").toLowerCase().includes(q);
}

export default function HelpCenter() {
  const router = useRouter();
  const { lang, t } = useLanguage();
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState(null);

  const q = query.trim().toLowerCase();
  const isEn = lang === "en";

  function topicLabel(topic) {
    return isEn && topic.label_en ? topic.label_en : topic.label;
  }
  function faqQ(f) {
    return isEn && f.q_en ? f.q_en : f.q;
  }
  function faqA(f) {
    return isEn && f.a_en ? f.a_en : f.a;
  }

  // Topik yang tampil: label atau salah satu tanya/jawabnya cocok
  // dengan kata kunci (bila tidak ada kata kunci, semua tampil).
  // Pencarian memeriksa kedua bahasa.
  const visibleTopics = useMemo(() => {
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter((topic) => {
      if (matches(topic.label, q) || matches(topic.label_en, q)) return true;
      return (topic.faqs || []).some(
        (f) =>
          matches(f.q, q) ||
          matches(f.q_en, q) ||
          matches(f.a, q) ||
          matches(f.a_en, q)
      );
    });
  }, [q]);

  const active = HELP_TOPICS.find((topic) => topic.id === activeId) || null;

  // Pertanyaan topik aktif yang cocok dengan kata kunci.
  const activeFaqs = useMemo(() => {
    if (!active) return [];
    const faqs = active.faqs || [];
    if (!q) return faqs;
    return faqs.filter(
      (f) =>
        matches(f.q, q) ||
        matches(f.q_en, q) ||
        matches(f.a, q) ||
        matches(f.a_en, q)
    );
  }, [active, q]);

  function openTopic(topic) {
    if (topic.href) return; // Baris tautan (Mitra Driver) — Link yang menangani.
    // Pencarian daftar TIDAK ikut menyaring detail topik (di detail
    // tidak ada kolom pencarian untuk membersihkannya) — reset di
    // sini supaya semua pertanyaan topik tampil.
    setQuery("");
    setActiveId(topic.id);
  }

  // Kembali dari daftar Bantuan: hanya router.back() bila memang
  // datang dari halaman Tinulung sendiri; tamu dari tautan luar
  // (atau tab baru) diarahkan ke Beranda, bukan keluar situs.
  function goBack() {
    let fromOwnSite = false;
    try {
      fromOwnSite = Boolean(document.referrer)
        && new URL(document.referrer).origin === window.location.origin
        && window.history.length > 1;
    } catch { fromOwnSite = false; }
    if (fromOwnSite) router.back();
    else router.push("/");
  }

  // ---- Tampilan detail topik ----
  if (active) {
    return (
      <div className="hl-page">
        <div className="hl-head">
          <button
            type="button"
            className="hl-back"
            aria-label={t("help.backToHelpList")}
            onClick={() => setActiveId(null)}
          >
            <ServiceIcon name="back" size={24} />
          </button>
          <h1 className="hl-title">{topicLabel(active)}</h1>
        </div>

        {activeFaqs.length === 0 ? (
          <p className="hl-empty">
            {q ? (
              <>
                {t("help.noMatchPrefix")} &ldquo;{query.trim()}&rdquo;{" "}
                {t("help.noMatchSuffix")}
              </>
            ) : (
              t("help.noQuestions")
            )}
          </p>
        ) : (
          <div className="up-faq">
            {activeFaqs.map((f) => (
              <details key={f.q}>
                <summary>{faqQ(f)}</summary>
                <p>{faqA(f)}</p>
              </details>
            ))}
          </div>
        )}

        <p className="hl-contact">
          {t("help.stillNeedHelp")}{" "}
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
          aria-label={t("help.back")}
          onClick={goBack}
        >
          <ServiceIcon name="back" size={24} />
        </button>
        <h1 className="hl-title">{t("help.title")}</h1>
        <Link href="/tanya-jawab/laporan" className="hl-report">
          <ServiceIcon name="help" size={20} />
          <span>{t("help.myReports")}</span>
        </Link>
      </div>

      <div className="ui-card ui-card--flush up-history-card">
        <Link href="/dashboard/aktivitas" className="ui-row">
          <span className="ui-tile ui-tile--blue" aria-hidden="true">
            <ServiceIcon name="receipt" size={22} />
          </span>
          <span className="ui-row-main">
            <span className="ui-row-title">{t("help.history")}</span>
          </span>
          <span className="ui-row-chevron" aria-hidden="true">
            <ServiceIcon name="chevron" size={20} />
          </span>
        </Link>
      </div>

      <h2 className="ui-section-title up-title-spaced">{t("help.searchTitle")}</h2>
      <div className="hl-search">
        <ServiceIcon name="search" size={20} className="hl-search-icon" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("help.searchPlaceholder")}
          aria-label={t("help.searchTitle")}
        />
        {query && (
          <button type="button" className="hl-clear-search" onClick={() => setQuery("")}>
            {t("help.clearSearch")}
          </button>
        )}
      </div>

      {visibleTopics.length === 0 ? (
        <p className="hl-empty">
          {t("help.noResultsPrefix")} &ldquo;{query.trim()}&rdquo;.
        </p>
      ) : (
        <div className="ui-card ui-card--flush">
          <ul className="up-topics ui-list">
            {visibleTopics.map((topic) => {
              const row = (
                <>
                  <span className={`ui-tile ui-tile--${TOPIC_TONE[topic.id] || "gray"}`} aria-hidden="true">
                    <ServiceIcon name={topic.icon} size={22} />
                  </span>
                  <span className="ui-row-main">
                    <span className="ui-row-title">{topicLabel(topic)}</span>
                  </span>
                  {topic.soon && <span className="ui-chip up-soon">{t("help.soon")}</span>}
                  <span className="ui-row-chevron" aria-hidden="true">
                    <ServiceIcon name="chevron" size={20} />
                  </span>
                </>
              );
              return (
                <li key={topic.id}>
                  {topic.href ? (
                    <Link href={topic.href} className="ui-row">
                      {row}
                    </Link>
                  ) : (
                    <button type="button" className="ui-row" onClick={() => openTopic(topic)}>
                      {row}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
