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

// ---- Gerbang rute langsung + server (1 Jan 2027, Diioskyy) ----
const {
  COMING_SOON_SERVICE_IDS,
  isComingSoonServiceKey,
  comingSoonServiceName,
  isServiceNameComingSoon,
  pesanCepatComingSoonName,
} = await import("../app/lib/tinulung-coming-soon.js");
const { serverErr } = await import("../app/lib/i18n/server-errors.js");

cek("helper: 12 varian tertutup", COMING_SOON_SERVICE_IDS.size, 12);
for (const id of ["dmotor", "dmobil", "dhemat", "dpickup", "dbox", "dvan",
  "dcde", "dcdd", "dfuso", "tmart", "tshop", "tfood"]) {
  cek(`helper: ${id} tertutup`, isComingSoonServiceKey(id), true);
}
for (const id of ["motor", "motor_hemat", "car_hemat", "bike_comfort", "hemat", "xl"]) {
  cek(`helper: ${id} terbuka`, isComingSoonServiceKey(id), false);
}
cek("helper: nama dpickup", comingSoonServiceName("dpickup"), "T-Delivere");
cek("helper: nama tfood", comingSoonServiceName("tfood"), "T-Food");
cek("helper: segmen T-Delivere tertutup", isServiceNameComingSoon("T-Delivere"), true);
cek("helper: segmen T-Food tertutup", isServiceNameComingSoon("T-Food"), true);
cek("helper: segmen T-Bike terbuka", isServiceNameComingSoon("T-Bike"), false);
cek("helper: segmen T-Car terbuka", isServiceNameComingSoon("T-Car"), false);

// /pesan-cepat: kelompok tertutup vs motor/hemat.
cek("pesan-cepat service=dmotor", pesanCepatComingSoonName({ service: "dmotor" }), "T-Delivere");
cek("pesan-cepat service=tmart", pesanCepatComingSoonName({ service: "tmart" }), "T-Mart");
cek("pesan-cepat service=tshop", pesanCepatComingSoonName({ service: "tshop" }), "T-Shop");
cek("pesan-cepat service=tfood", pesanCepatComingSoonName({ service: "tfood" }), "T-Food");
cek("pesan-cepat svc=dpickup", pesanCepatComingSoonName({ svc: "dpickup" }), "T-Delivere");
cek("pesan-cepat svc=tfood", pesanCepatComingSoonName({ svc: "tfood" }), "T-Food");
cek("pesan-cepat service=motor terbuka", pesanCepatComingSoonName({ service: "motor" }), null);
cek("pesan-cepat service=hemat terbuka", pesanCepatComingSoonName({ service: "hemat" }), null);
cek("pesan-cepat svc=bike_comfort terbuka", pesanCepatComingSoonName({ svc: "bike_comfort" }), null);
cek("pesan-cepat svc=xl terbuka", pesanCepatComingSoonName({ svc: "xl" }), null);
cek("pesan-cepat tanpa param terbuka", pesanCepatComingSoonName({}), null);
cek("pesan-cepat param tak dikenal terbuka", pesanCepatComingSoonName({ service: "xyz" }), null);

// Layout segmen + halaman pesan-cepat memakai gerbang bersama.
const layoutDelivere = read("app/t-delivere/layout.jsx");
cek("layout T-Delivere gerbang", layoutDelivere.includes('isServiceNameComingSoon("T-Delivere")'), true);
cek("layout T-Delivere halaman Coming Soon", layoutDelivere.includes('<ComingSoonService serviceName="T-Delivere" />'), true);
const layoutFood = read("app/t-food/layout.jsx");
cek("layout T-Food gerbang", layoutFood.includes('isServiceNameComingSoon("T-Food")'), true);
cek("layout T-Food halaman Coming Soon", layoutFood.includes('<ComingSoonService serviceName="T-Food" />'), true);
const pesanCepat = read("app/pesan-cepat/page.jsx");
cek("pesan-cepat gerbang", pesanCepat.includes("pesanCepatComingSoonName(sp)"), true);
cek("pesan-cepat halaman Coming Soon", pesanCepat.includes("<ComingSoonService serviceName={comingSoonName} />"), true);

// Komponen halaman: abu-abu, label, tombol Beranda + T-Bike/T-Car.
const gatePage = read("app/components/ComingSoonService.jsx");
cek("halaman gerbang abu-abu", gatePage.includes('className="svc-coming-soon"'), true);
cek("halaman gerbang label", gatePage.includes('t(lang, "home.soon")'), true);
cek("halaman gerbang tombol Beranda", gatePage.includes('href="/beranda"'), true);
cek("halaman gerbang tombol T-Bike", gatePage.includes('href="/t-bike"'), true);
cek("halaman gerbang tombol T-Car", gatePage.includes('href="/t-bike?tab=car"'), true);
cek("i18n body ID", homeId["home.comingSoonBody"].includes("{service} belum dibuka"), true);
cek("i18n body EN", homeEn["home.comingSoonBody"].includes("{service} is not open yet"), true);
cek("i18n kembali ID", homeId["home.comingSoonBack"], "Kembali ke Beranda");
cek("i18n kembali EN", homeEn["home.comingSoonBack"], "Back to Home");

// Server: order Coming Soon ditolak sebelum INSERT/tahan saldo.
const ordersRoute = read("app/api/tinulung/orders/route.js");
const gateAt = ordersRoute.indexOf("isComingSoonServiceKey(serviceKey)");
cek("server gerbang ada", gateAt > -1, true);
cek("server kode SERVICE_COMING_SOON", ordersRoute.includes('"SERVICE_COMING_SOON"'), true);
cek("server gerbang sebelum INSERT", gateAt > -1 && gateAt < ordersRoute.indexOf("INSERT INTO tinulung_orders"), true);
cek("server gerbang sebelum tahan saldo", gateAt > -1 && gateAt < ordersRoute.indexOf("chargeOrderAtBooking("), true);
cek("pesan server ID", serverErr("id", "srv.order.service_coming_soon", { service: "T-Food" }),
  "T-Food masih Coming Soon dan belum bisa dipesan. Saat ini yang tersedia T-Bike dan T-Car.");
cek("pesan server EN", serverErr("en", "srv.order.service_coming_soon", { service: "T-Delivere" }),
  "T-Delivere is still Coming Soon and cannot be booked yet. T-Bike and T-Car are currently available.");

if (gagal) {
  console.error(`${gagal} uji GAGAL`);
  process.exit(1);
}
console.log("Semua uji Coming Soon lulus.");
