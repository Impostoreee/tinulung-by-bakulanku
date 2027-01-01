// Uji footer tahun berjalan + hint Comfort portal Driver/Merchant
// (1 Jan 2027, Diioskyy) — tanpa DB.
// Jalankan: node scripts/test-driver-landing-footer-comfort.mjs
import { readFileSync } from "node:fs";

const { driverDict } = await import("../app/lib/i18n/driver.js");
const { merchantDict } = await import("../app/lib/i18n/merchant.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}
function cekBenar(nama, kondisi) {
  cek(nama, Boolean(kondisi), true);
}

// Sapaan landing driver Bahasa Indonesia "Halo", Inggris tetap "Hi".
cek("sapaan driver id", driverDict.id["drv.landing.welcome.title"], "Halo, Mitra Driver! Siap narik?");
cek("sapaan driver en", driverDict.en["drv.landing.welcome.title"], "Hi, Driver-partner! Ready to hit the road?");

// Footer memakai placeholder {year}, bukan tahun hardcode.
for (const lang of ["id", "en"]) {
  cek(`footer driver ${lang}`, driverDict[lang]["drv.landing.welcome.rights"], "© {year} Tinulung.");
  cek(`footer merchant ${lang}`, merchantDict[lang]["mrc.landing.rights"], "© {year} Tinulung.");
}

// Landing menghitung tahun Asia/Jakarta dan mengisi placeholder.
for (const path of ["app/driver/page.jsx", "app/merchant/page.jsx"]) {
  const src = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  cekBenar(`${path} tahun Asia/Jakarta`, src.includes('timeZone: "Asia/Jakarta"') && src.includes('year: "numeric"'));
  cekBenar(`${path} isi {year}`, src.includes('.replace("{year}", year)'));
  cekBenar(`${path} tanpa © 2026`, !src.includes("© 2026"));
}
for (const path of ["app/lib/i18n/driver.js", "app/lib/i18n/merchant.js"]) {
  const src = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  cekBenar(`${path} tanpa © 2026`, !src.includes("© 2026"));
}

// Hint Comfort utuh (tidak terpotong) ID+EN.
cek(
  "comfortHint id",
  driverDict.id["drv.register.comfortHint"],
  "Motor besar (NMAX, PCX, Aerox, ADV, Vario 160, sekelasnya) bisa mengambil order T-Bike Comfort.",
);
cek(
  "comfortHint en",
  driverDict.en["drv.register.comfortHint"],
  "Big motorbikes (NMAX, PCX, Aerox, ADV, Vario 160, and similar) can take T-Bike Comfort orders.",
);
cekBenar("carClassHint id utuh", driverDict.id["drv.register.carClassHint"].endsWith("hanya Mobil Hemat."));
cekBenar("carClassHint en utuh", driverDict.en["drv.register.carClassHint"].endsWith("only Mobil Hemat."));

// Hint tampil sebagai blok yang membungkus, bukan ellipsis/nowrap.
const daftar = readFileSync(new URL("../app/driver/daftar/page.jsx", import.meta.url), "utf8");
cekBenar("hint display block", daftar.includes('display: "block"'));
cekBenar("hint overflowWrap", daftar.includes('overflowWrap: "break-word"'));
cekBenar("hint whiteSpace normal", daftar.includes('whiteSpace: "normal"'));
cekBenar("hint comfort memakai style blok", daftar.includes('<small style={VEHICLE_HINT_STYLE}>{td("drv.register.comfortHint")}</small>'));
cekBenar("hint mobil memakai style blok", daftar.includes('<small style={VEHICLE_HINT_STYLE}>{td("drv.register.carClassHint")}</small>'));

if (gagal) {
  console.error(`\n${gagal} cek GAGAL`);
  process.exit(1);
}
console.log("\nSEMUA LULUS");
