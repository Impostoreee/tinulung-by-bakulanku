// Form pemesanan lama DIHAPUS (Andrea, 10 Des 2026 14:59 WIB): satu
// halaman panjang dengan semuanya sekaligus. Pemesanan kini lewat alur
// bertahap di /pesan-cepat — halaman ini dialihkan ke sana supaya
// tautan lama tidak 404.
import { redirect } from "next/navigation";
export default function FormPemesananLama() {
  redirect("/pesan-cepat");
}
