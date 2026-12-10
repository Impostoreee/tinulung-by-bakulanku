"use client";
import { useState } from "react";
import { useLanguage } from "../components/LanguageProvider";
import LanguageSheet from "../components/LanguageSheet";
import ServiceIcon from "../components/ServiceIcon";
import { driverDict } from "../lib/i18n/driver";

// Chip bahasa portal driver (i18n, 10 Des 2026) — pola yang sama dengan
// layar sambutan (DashboardAuth): menampilkan bahasa aktif, membuka
// LanguageSheet yang sama (pilihan tersimpan di cookie 'tinulung-lang'
// sehingga berlaku di seluruh website). Dipakai halaman driver, termasuk
// landing yang berupa Server Component (komponen client boleh di-render
// dari Server Component).
export default function LanguageChip() {
  const { lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const d = driverDict[lang] || driverDict.id;
  return (
    <>
      <button
        type="button"
        className="ao-lang"
        onClick={() => setOpen(true)}
        aria-label={d["drv.lang.choose"]}
      >
        <ServiceIcon name="languages" size={18} />{" "}
        {lang === "en" ? d["drv.lang.en"] : d["drv.lang.id"]}
      </button>
      <LanguageSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
