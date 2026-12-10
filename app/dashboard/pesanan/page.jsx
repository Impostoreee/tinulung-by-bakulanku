import { redirect } from "next/navigation";

// /dashboard/pesanan dialihkan ke /dashboard/aktivitas (10 Des 2026):
// menu bawah "Pesanan" dihapus, riwayat order kini di Aktivitas.
export default function PesananRedirect() {
  redirect("/dashboard/aktivitas");
}
