"use client";

// Keranjang + checkout T-Food /t-food/[merchantId]/keranjang
// (Paket B) — order sungguhan POST /orders, pola QuickOrder.
import { use } from "react";
import { TFoodCart } from "../../../components/TFoodShop";

export default function TFoodCartPage({ params }) {
  const { merchantId } = use(params);
  return <TFoodCart merchantId={merchantId} />;
}
