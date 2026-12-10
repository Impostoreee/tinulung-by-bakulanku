// Pengaman keluar halaman saat pemesanan berjalan (pola Ayo-Jek:
// Booking.onBackPressed — tekan Back saat order dibuat menampilkan
// peringatan supaya pelanggan tidak sengaja membatalkan/menduplikasi
// order).
//
// Di web, App Router Next.js tidak menyediakan penyadapan navigasi
// antar-halaman; yang bisa diandalkan adalah `beforeunload` — browser
// menampilkan konfirmasi saat pengguna me-refresh, menutup tab, atau
// memakai tombol kembali browser. Dipakai saat form sedang mengirim
// order dan saat detail order berstatus SEARCHING (masih dicarikan
// driver). Ini pengaman, bukan larangan: pengguna tetap bisa pergi
// setelah mengonfirmasi, dan order yang sudah terkirim TIDAK batal
// hanya karena halaman ditinggalkan.
"use client";
import { useEffect } from "react";

export function useLeaveGuard(active, message) {
  useEffect(() => {
    if (!active) return undefined;
    const text =
      message ||
      "Pesanan masih diproses — yakin mau meninggalkan halaman ini?";
    function onBeforeUnload(e) {
      e.preventDefault();
      e.returnValue = text;
      return text;
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [active, message]);
}
