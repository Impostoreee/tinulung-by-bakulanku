"use client";

import { LanguageProvider } from "./LanguageProvider";
import { t as translate } from "../lib/i18n";

// Provider bahasa kamus LENGKAP pelanggan (auth/home/order/dashboard/
// help/tfood/tdelivere/tbike/common, dua bahasa). Hanya diimpor
// dinamis oleh AppShell untuk rute pelanggan supaya portal
// driver/merchant/admin tidak mengunduh kamus ±300 KB ini
// (performa, 12 Des 2026). Perilaku t() persis seperti sebelumnya.
export default function FullLanguageProvider({ children }) {
  return <LanguageProvider translate={translate}>{children}</LanguageProvider>;
}
