import OrderForm from "../components/OrderForm";
export const metadata = { title: "Form Pemesanan — Tinulung" };
export default function FormPemesanan() {
  return (
    <>
      <h1>Form Pemesanan</h1>
      <p className="lead">Susun ringkasan pesanan. Pemesanan utama lewat dashboard pelanggan Tinulung. Form di bawah tetap bisa dipakai untuk menyusun ringkasan pesanan dan total tarifnya — siap disalin dan dikirim.</p>
      <OrderForm />
    </>
  );
}
