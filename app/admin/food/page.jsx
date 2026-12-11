// Admin — T-Food: halaman indeks (tautan ke kelola merchant + menu).
// Tautan sidebar AdminShell BELUM ditambahkan (AdminShell sedang
// dikerjakan room lain) — halaman ini dicapai langsung via /admin/food.
// Kamus lokal id/en di file ini (bukan app/lib/i18n/admin.js).
"use client";
import Link from "next/link";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";

const DICT = {
  id: {
    title: "T-Food",
    lead: "Kelola merchant dan menu makanan. Pelanggan memesan lewat wizard Pesan Cepat (layanan T-Food).",
    merchants: "Kelola merchant",
    merchantsSub: "Tambah warung, resto, atau kafe — nama, alamat, jam buka.",
    menus: "Kelola menu",
    menusSub: "Tambah dan ubah harga menu per merchant.",
    commissionTitle: "Komisi merchant: 0 (belum diputuskan)",
    commissionBody: "Merchant dibayar penuh harga menu. Komisi merchant BELUM diputuskan Andrea — jangan janjikan potongan apa pun ke merchant sebelum ada keputusan.",
    deliveryNote: "Ongkir T-Food: dasar Rp3.000 + Rp1.800/km (Rp1.600/km setelah 10 km) + biaya jasa aplikasi Rp2.000. Bagi hasil ongkir ke driver 95% / Tinulung 5% seperti layanan lain.",
  },
  en: {
    title: "T-Food",
    lead: "Manage food merchants and menus. Customers order via the Quick Order wizard (T-Food service).",
    merchants: "Manage merchants",
    merchantsSub: "Add stalls, restaurants, or cafés — name, address, opening hours.",
    menus: "Manage menus",
    menusSub: "Add and edit menu prices per merchant.",
    commissionTitle: "Merchant commission: 0 (not yet decided)",
    commissionBody: "Merchants are paid the full menu price. The merchant commission has NOT been decided by Andrea yet — do not promise any cut to merchants until there is a decision.",
    deliveryNote: "T-Food delivery fee: base Rp3,000 + Rp1,800/km (Rp1,600/km after 10 km) + Rp2,000 app service fee. Delivery-fee split to the driver is 95% / Tinulung 5%, like other services.",
  },
};

export default function AdminFood() {
  return (
    <AdminShell>
      {() => <FoodBody />}
    </AdminShell>
  );
}

function FoodBody() {
  const { lang } = useLanguage();
  const t = (key) => (DICT[lang] && DICT[lang][key]) || DICT.id[key] || key;
  return (
    <>
      <h1>{t("title")}</h1>
      <p className="lead">{t("lead")}</p>
      <div className="card" style={{ borderColor: "#f5c542", background: "#fffbe6" }}>
        <p style={{ margin: 0 }}><strong>{t("commissionTitle")}</strong> {t("commissionBody")}</p>
      </div>
      <p style={{ color: "#5b6b8c" }}>{t("deliveryNote")}</p>
      <div className="card" style={{ marginBottom: "1rem" }}>
        <h3 style={{ marginTop: 0 }}><Link href="/admin/food/merchants">{t("merchants")}</Link></h3>
        <p style={{ marginBottom: 0 }}>{t("merchantsSub")}</p>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}><Link href="/admin/food/menus">{t("menus")}</Link></h3>
        <p style={{ marginBottom: 0 }}>{t("menusSub")}</p>
      </div>
    </>
  );
}
