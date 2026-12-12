"use client";
import { useEffect, useState } from "react";
import { rupiah } from "../lib/services-public";
import { apiFetch } from "../lib/tinulung-api";
import { useLanguage } from "../components/LanguageProvider";
import { driverDict } from "../lib/i18n/driver";

// Banner promo saldo bonus driver (konsep disetujui Andrea 11 Des
// 2026): kartu kuning krem, chip kecil "•PROMO", judul saja TANPA
// deskripsi. HANYA tampil di halaman Daftar driver (koreksi
// Andrea 11 Des 23:49 WIB — dihapus dari halaman awal dan Masuk).
// Hanya tampil bila GET /drivers/promo-status (publik) menjawab
// active dengan sisa kuota; fetch gagal / kuota habis = sembunyi
// (tidak mengarang promo). Angka kuota + nominal dari respons API.
export default function DriverPromoBanner({ lang: langProp = null, style = undefined }) {
  const { lang: ctxLang } = useLanguage();
  const lang = langProp || ctxLang;
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [promo, setPromo] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await apiFetch("/drivers/promo-status");
      if (cancelled || !r.ok) return;
      const d = r.data || {};
      const remaining = d.remaining == null ? null : Number(d.remaining);
      if (d.active && (remaining == null || remaining > 0)) setPromo(d);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!promo) return null;
  const quota = Number(promo.quota) > 0 ? Number(promo.quota) : 50;
  const amount = Number(promo.amount) > 0 ? Number(promo.amount) : 25000;
  return (
    <div className="drv2-promo-banner" role="note" style={style}>
      <span className="drv2-promo-chip">{td("drv.promo.chip")}</span>
      <p className="drv2-promo-title">
        {td("drv.promo.title", { quota, amount: rupiah(amount) })}
      </p>
    </div>
  );
}
