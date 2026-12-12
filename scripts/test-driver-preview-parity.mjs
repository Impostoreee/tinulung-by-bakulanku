// Uji paritas pratinjau portal driver (audit 12 Des 2026):
// struktur sheet tawaran/trip, hero Masuk/Daftar, SOS bottom
// sheet, ikon menu bawah, dan paritas kunci i18n baru id/en
// harus tetap sama dengan artifact pratinjau-home-driver.
import { readFileSync } from "node:fs";

let fail = 0;
function check(name, ok) {
  console.log(`${ok ? "OK  " : "GAGAL"} ${name}`);
  if (!ok) fail++;
}
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const offer = read("app/components/DriverOfferCard.jsx");
check("DriverSheet punya slot head/foot", offer.includes("head = null, foot = null"));
check("sheet snap berbasis tinggi (bukan translateY)", offer.includes("height: fullHeight > 0") && !offer.includes("translateY(${translate}"));
const headIdx = offer.indexOf("drv2-share-amount");
const routeIdx = offer.indexOf("drv2-route\"", headIdx);
const footIdx = offer.indexOf("drv2-btn-reject");
check("urutan tawaran: tarif -> rute -> Tolak/Terima di kaki", headIdx > 0 && routeIdx > headIdx && footIdx > 0 && footIdx < routeIdx);
check("catatan potongan sesudah chip layanan", offer.indexOf("drv2-offer-wallet") > offer.indexOf("drv2-chips"));

const dash = read("app/driver/dashboard/page.jsx");
check("trip: baris penumpang + sub pembayaran di kepala", dash.includes("drv2-customer-sub") && dash.includes("drv.trip.passengerPay"));
check("trip: kaki Navigasi + tombol tahap", dash.includes('className="drv2-btn-navy"') && dash.includes("drv2-done-gain"));
check("SOS: ikon + judul + deskripsi pratinjau", dash.includes("drv2-sos-ic") && dash.includes("drv.sos.title"));
// Menu bawah kini komponen bersama DriverBottomNav (12 Des 19:31 WIB:
// salinan Dokumen beda ikon) — ikon pratinjau diperiksa di sana, dan
// dashboard + Dokumen wajib memakai komponen yang sama.
const bottomNav = read("app/components/DriverBottomNav.jsx");
check("menu bawah ikon pratinjau (chat bergaris)", bottomNav.includes("M8.5 11h7M8.5 14h4")
  && dash.includes("<DriverBottomNav")
  && read("app/driver/dokumen/page.jsx").includes("<DriverBottomNav"));

for (const p of ["app/driver/masuk/page.jsx", "app/driver/daftar/page.jsx"]) {
  const s = read(p);
  check(`${p}: hero gradasi + badan`, s.includes("drv2-auth-hero") && s.includes("drv2-auth-body"));
}
check("daftar: tombol kembali lingkaran", read("app/driver/daftar/page.jsx").includes("drv2-auth-back"));

const css = read("app/features.css");
check("CSS: animasi sheet pratinjau", css.includes("transition: height .34s cubic-bezier(.32, .72, .28, 1)"));
check("CSS: SOS bottom sheet radius 26", css.includes(".drv2-sos-card { border-radius: 26px 26px 0 0;"));
check("CSS: hero auth gradasi 135deg", css.includes(".drv2-auth-hero { background: linear-gradient(135deg,"));

const dict = read("app/lib/i18n/driver.js");
for (const key of ["drv.trip.passengerPay", "drv.sos.title", "drv.sos.desc", "drv.register.backToLogin"]) {
  const count = dict.split(`"${key}"`).length - 1;
  check(`i18n ${key} ada id+en`, count === 2);
}
check("judul tahap Mengantar penumpang (pratinjau)", dict.includes('"drv.trip.onTrip": "Mengantar penumpang"'));
check("judul daftar Daftar jadi mitra (pratinjau)", dict.includes('"drv.register.title": "Daftar jadi mitra"'));

console.log(fail === 0 ? "\nSEMUA LULUS" : `\n${fail} GAGAL`);
process.exit(fail === 0 ? 0 : 1);
