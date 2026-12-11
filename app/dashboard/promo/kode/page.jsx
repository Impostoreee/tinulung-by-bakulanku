"use client";
import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession } from "../../../lib/dashboard";
import ServiceIcon from "../../../components/ServiceIcon";
import { useLanguage } from "../../../components/LanguageProvider";

// Halaman kode promo — KEADAAN KOSONG YANG JUJUR (ITEM 17, 11 Des
// 2026). Tinulung BELUM PUNYA satu pun kode promo yang berlaku
// (Andrea belum memutuskan kode apa pun; jangan karang kode), jadi
// pintu masuknya disembunyikan dari halaman promo dan sheet voucher
// checkout. Halaman ini tetap ada hanya untuk tautan lama/bookmark:
// tanpa kolom input dan tanpa tombol validasi yang menyiratkan ada
// kode yang bisa dicoba — voucher yang ada dipakai langsung lewat
// tombol "Pakai" di /dashboard/promo. Bila Andrea memutuskan kode
// promo pertama, halaman ini yang diganti formulir + API sungguhan.

export default function DashboardPromoKode() {
  const { t } = useLanguage();
  const router = useRouter();

  useEffect(() => {
    if (!getSession()) {
      router.replace("/dashboard/masuk");
    }
  }, [router]);

  return (
    <div className="prx-code-page">
      <div className="prx-code-head">
        <Link href="/dashboard/promo" className="pr-code-back prx-code-back" aria-label={t("dash.promocode.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="prx-code-title">{t("dash.promocode.title")}</h1>
      </div>

      {/* Keadaan kosong jujur gaya kartu referensi UI — tanpa kolom
          input, tanpa tombol validasi (belum ada kode yang berlaku). */}
      <div className="ui-card ui-card--flat prx-empty">
        <span className="ui-tile ui-tile--blue"><ServiceIcon name="tag" size={22} /></span>
        <p className="prx-empty-title">{t("dash.promocode.emptyTitle")}</p>
        <p className="ui-meta prx-empty-sub">{t("dash.promocode.emptySub")}</p>
        <Link href="/dashboard/promo" className="ui-cta">
          <span className="ui-cta-main">
            <span className="ui-cta-label">{t("dash.promocode.seeVouchers")}</span>
          </span>
          <span className="ui-cta-arrow"><ServiceIcon name="chevron" size={20} /></span>
        </Link>
      </div>
    </div>
  );
}
