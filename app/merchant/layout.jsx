// CSS merchant hanya untuk segmen /merchant (performa 12 Des 2026).
import "../ui-merchant.css";

// Kerangka portal merchant gaya pratinjau T Merchant (Andrea
// 11 Des 2026): semua halaman /merchant/** dibungkus .mrc-app
// supaya font SF Pro/sistem, latar abu muda, dan gaya kartu/tombol
// pratinjau hanya berlaku di portal merchant — customer, driver,
// dan admin tidak tersentuh. Gayanya di app/ui-merchant.css.
export default function MerchantLayout({ children }) {
  return <div className="mrc-app">{children}</div>;
}
