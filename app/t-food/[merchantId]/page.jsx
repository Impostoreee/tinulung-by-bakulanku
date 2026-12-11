"use client";

// Halaman warung T-Food /t-food/[merchantId] (Paket B).
// Segmen statis /t-food/terdekat|promo|riwayat|koleksi milik paket
// lain didahulukan Next.js atas [merchantId] — aman.
import { use } from "react";
import { TFoodShop } from "../../components/TFoodShop";

export default function TFoodMerchantPage({ params }) {
  const { merchantId } = use(params);
  return <TFoodShop merchantId={merchantId} />;
}
