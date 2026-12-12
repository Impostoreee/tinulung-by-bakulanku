"use client";

import { LanguageProvider } from "./LanguageProvider";
import { customerIdDict } from "../lib/i18n/customer-id";

// Provider bahasa kamus pelanggan (auth/home/order/dashboard/help/
// tfood/tdelivere/tbike/common). Hanya diimpor dinamis oleh
// AppShell untuk rute pelanggan supaya portal driver/merchant/
// admin tidak mengunduh kamus ini (performa, 12 Des 2026).
// Kamus English TIDAK ikut bundle awal: dimuat dinamis hanya bila
// pelanggan memilih English (chunk terpisah, tidak di-preload);
// selama belum termuat teks Indonesia tampil, persis kilas awal
// sebelumnya. Perilaku t() sama: en -> fallback id -> key.
const loadEn = () =>
  import("../lib/i18n/customer-en").then((m) => m.customerEnDict);

export default function FullLanguageProvider({ children }) {
  return (
    <LanguageProvider idDict={customerIdDict} loadEn={loadEn}>
      {children}
    </LanguageProvider>
  );
}
