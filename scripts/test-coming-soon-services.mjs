// Uji layanan Coming Soon customer (1 Jan 2027, Diioskyy) — tanpa DB.
// Fokus sementara hanya T-Bike/T-Car: semua varian T-Delivere,
// T-Food, T-Mart, T-Shop berflag comingSoon (abu-abu, label
// "Coming Soon", tidak bisa dipesan dari UI), T-Bike/T-Car aktif.
// Jalankan: node scripts/test-coming-soon-services.mjs
import { readFileSync } from "node:fs";

const { SERVICES_PUBLIC } = await import("../app/lib/services-public.js");
const { homeId } = await import("../app/lib/i18n/home-id.js");
const { homeEn } = await import("../app/lib/i18n/home-en.js");
const { orderId } = await import("../app/lib/i18n/order-id.js");
const { orderEn } = await import("../app/lib/i18n/order-en.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}
// Hanya varian T-Bike/T-Car yang aktif.
const aktif = SERVICES_PUBLIC.filter((s) => !s.comingSoon).map((s) => s.id);
cek("layanan aktif hanya T-Bike/T-Car", aktif,
  ["motor", "motor_hemat", "car_hemat", "bike_comfort", "hemat", "xl"]);
cek("nama layanan aktif", [...new Set(SERVICES_PUBLIC.filter((s) => !s.comingSoon).map((s) => s.name))],
  ["T-Bike", "T-Car"]);

// Semua varian lain Coming Soon, tidak ada yang tertinggal.
const soon = SERVICES_PUBLIC.filter((s) => s.comingSoon);
cek("jumlah varian Coming Soon", soon.length, 12);
cek("nama layanan Coming Soon", [...new Set(soon.map((s) => s.name))],
  ["T-Delivere", "T-Food", "T-Mart", "T-Shop"].sort((a, b) =>
    soon.findIndex((s) => s.name === a) - soon.findIndex((s) => s.name === b)));
for (const id of ["dmotor", "dmobil", "dhemat", "dpickup", "dbox", "dvan",
  "dcde", "dcdd", "dfuso", "tmart", "tshop", "tfood"]) {
  cek(`${id} comingSoon`, SERVICES_PUBLIC.find((s) => s.id === id)?.comingSoon, true);
}
// T-Bike Comfort + Mobil Hemat/XL tetap aktif.
for (const id of ["motor", "bike_comfort", "hemat", "xl"]) {
  cek(`${id} aktif`, Boolean(SERVICES_PUBLIC.find((s) => s.id === id)?.comingSoon), false);
}

// Label tampil persis "Coming Soon" di ID dan EN.
cek("home.soon ID", homeId["home.soon"], "Coming Soon");
cek("home.soon EN", homeEn["home.soon"], "Coming Soon");
cek("order.soonFare ID", orderId["order.soonFare"], "Coming Soon");
cek("order.soonFare EN", orderEn["order.soonFare"], "Coming Soon");

// Permukaan customer memakai kelas abu-abu + aria-disabled, dan
// ubin Coming Soon bukan tautan.
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const beranda = read("app/components/BerandaHome.jsx");
cek("Beranda ubin comingSoon abu-abu", beranda.includes('className="rb-tile svc-coming-soon"'), true);
cek("Beranda ubin comingSoon aria-disabled", beranda.includes('aria-disabled="true"'), true);
cek("Beranda label Coming Soon", beranda.includes('className="svc-soon-label"'), true);

const semua = read("app/dashboard/layanan/page.jsx");
cek("Semua Layanan ubin abu-abu", semua.includes("hb-tile wz-all-tile svc-coming-soon"), true);
cek("Semua Layanan baris abu-abu", semua.includes("wz-all-row svc-coming-soon"), true);
cek("Promo tetap tautan", semua.includes('{ key: "promo"'), true);
cek("Kalkulator baris tetap tautan", semua.includes('href: "/kalkulator-tarif"'), true);

const katalog = read("app/layanan/page.jsx");
cek("Katalog kartu abu-abu", katalog.includes("svc-coming-soon"), true);

const dash = read("app/dashboard/page.jsx");
cek("Dashboard baris abu-abu", dash.includes("svc-row svc-coming-soon"), true);

const calc = read("app/components/Calculator.jsx");
cek("Kalkulator chip nonaktif", calc.includes("disabled={Boolean(s.comingSoon)}"), true);
cek("Kalkulator chip abu-abu", calc.includes("svc-coming-soon"), true);

const tarif = read("app/kalkulator-tarif/page.jsx");
cek("Tabel tarif abu-abu", tarif.includes("svc-coming-soon"), true);

const wizard = read("app/components/QuickOrder.jsx");
cek("Wizard kartu abu-abu", wizard.includes("svc-coming-soon"), true);
cek("Wizard kartu comingSoon disabled", wizard.includes("disabled={unavailable}"), true);

const css = read("app/globals.css");
cek("CSS grayscale", css.includes(".svc-coming-soon") && css.includes("grayscale(1)"), true);
cek("CSS label", css.includes(".svc-soon-label"), true);

if (gagal) {
  console.error(`${gagal} uji GAGAL`);
  process.exit(1);
}
console.log("Semua uji Coming Soon lulus.");
