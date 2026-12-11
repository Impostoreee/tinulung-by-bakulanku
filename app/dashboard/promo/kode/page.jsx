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
    <div className="pr-code-page">
      <Link href="/dashboard/promo" className="pr-code-back" aria-label={t("dash.promocode.back")}>
        <ServiceIcon name="back" size={24} />
      </Link>

      <div className="pr-empty">
        <p className="pr-empty-title">{t("dash.promocode.emptyTitle")}</p>
        <p className="pr-empty-sub">{t("dash.promocode.emptySub")}</p>
        <Link href="/dashboard/promo" className="btn">
          {t("dash.promocode.seeVouchers")}
        </Link>
      </div>
    </div>
  );
}
