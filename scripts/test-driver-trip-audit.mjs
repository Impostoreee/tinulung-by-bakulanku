// Uji klaster TRIP/TAMPILAN temuan audit T Driver 4-8 — tanpa DB/browser.
// Jalankan: node scripts/test-driver-trip-audit.mjs
import { readFileSync } from "node:fs";

const trip = await import("../app/lib/tinulung-driver-trip.js");
const { driverDict } = await import("../app/lib/i18n/driver.js");
const nextConfig = (await import("../next.config.mjs")).default;

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}
const baca = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---------- 4: ONLINE kembali di tengah trip ----------
cek("4a online+trip: OFFLINE dilarang", trip.powerAction({ online: true, hasTrip: true }), "blocked-offline");
cek("4b offline+trip: power menyalakan ONLINE lagi", trip.powerAction({ online: false, hasTrip: true }), "go-online");
cek("4c online tanpa trip: go-offline", trip.powerAction({ online: true, hasTrip: false }), "go-offline");
cek("4d offline tanpa trip: go-online", trip.powerAction({ online: false, hasTrip: false }), "go-online");
cek("4e status trip", ["ASSIGNED", "ARRIVED", "IN_TRIP", "SEARCHING", "COMPLETED"].map(trip.isTripActiveStatus),
  [true, true, true, false, false]);
const dash = baca("app/driver/dashboard/page.jsx");
cek("4f loop lokasi bergantung hasTrip (bukan online)", dash.includes("if (!hasTrip || !driver?.id) return;"), true);
cek("4g loop lokasi tidak mengaku online diam-diam", dash.includes("onlineRef.current,"), true);
cek("4h power visual jujur (online saja)", dash.includes('className={"drv2-power" + (online ? " on" : "")'), true);

// ---------- 5: accept dari respons + pemulihan ----------
cek("5a sheet awal dari respons accept", dash.includes("setActiveOrder({ ...order, status: order.status || \"ASSIGNED\" })"), true);
cek("5b polling pemulihan terbatas sesudah accept", dash.includes("tries < 6") && dash.includes("setTimeout(recover, 5000)"), true);
cek("5c loadAll balapan tidak menghapus order accept baru", dash.includes("Date.now() - acc.at < 120000"), true);
const respond = baca("app/api/tinulung/dispatch/[attemptId]/respond/route.js");
cek("5d respons accept membawa driverMoney (talangan)", respond.includes("serializeOrder(updated.rows[0], { driverMoney: true })"), true);

// ---------- 6: detail pekerjaan ----------
const tawaran = {
  payment_method: "Tunai",
  store_name: "Indomaret Madiun",
  shopping_list: "2x mie instan\n1x telur 1kg",
  goods_estimate: 45000,
  package_weight_kg: "2.5",
  guest_name: "Budi",
  guest_phone: "081234567890",
  customer_phone: "089999999999",
  merchant_net_amount: 27000,
  food_order: {
    merchant_nama: "Warung Sederhana",
    items: [{ nama: "Nasi ayam", qty: 2, harga: 15000, subtotal: 30000 }],
    total: 30000,
    note: "Tidak pedas",
  },
};
const d = trip.workDetail(tawaran);
cek("6a toko+belanja+berat+guest", [d.storeName, d.shoppingList.includes("mie"), d.packageWeightKg, d.guestName],
  ["Indomaret Madiun", true, 2.5, "Budi"]);
cek("6b item+catatan+talangan Tunai", [d.merchantName, d.foodItems, d.foodNote, d.cashAdvance],
  ["Warung Sederhana", [{ nama: "Nasi ayam", qty: 2, harga: 15000, subtotal: 30000 }], "Tidak pedas", 27000]);
cek("6c nomor tidak pernah ikut detail", JSON.stringify(d).includes("081234567890") || JSON.stringify(d).includes("089999999999"), false);
cek("6d talangan hanya Tunai", trip.workDetail({ ...tawaran, payment_method: "Saldo" }).cashAdvance, null);
cek("6e order penumpang biasa tanpa detail", trip.hasWorkDetail(trip.workDetail({ payment_method: "Saldo" })), false);
const offers = baca("app/api/tinulung/dispatch/offers/route.js");
cek("6f payload tawaran membawa detail pekerjaan",
  ["o.store_name", "o.shopping_list", "o.package_weight_kg", "o.guest_name", "guest_name: r.guest_name"].every((x) => offers.includes(x)), true);
cek("6g payload tawaran tanpa nomor HP", offers.includes("customer_phone") || offers.includes("guest_phone"), false);
const card = baca("app/components/DriverOfferCard.jsx");
cek("6h kartu tawaran ringkasan + sheet trip lengkap",
  card.includes("<WorkDetailBlock order={o} td={td} lang={lang} compact />") &&
    dash.includes("<WorkDetailBlock order={sheetOrder} td={td} lang={lang} showCashAdvance={false} />"), true);

// ---------- 7: header anti-cache rute driver ----------
const headers = await nextConfig.headers();
const noCache = new Set(
  headers
    .filter((h) => h.headers.some((x) => x.key === "Cache-Control" && x.value === "no-cache, must-revalidate"))
    .map((h) => h.source),
);
cek("7a rute host driver no-cache",
  ["/dashboard", "/dokumen", "/masuk", "/daftar"].every((s) => noCache.has(s)), true);
cek("7b rute /driver/* host utama no-cache", noCache.has("/driver") && noCache.has("/driver/:path*"), true);
cek("7c rute existing tetap", noCache.has("/t-bike") && noCache.has("/beranda") && noCache.has("/sw.js"), true);

// ---------- 8: cap viewport visual + state terpisah ----------
cek("8a cap 844px", trip.sheetCapPx(844), 844 - 82 - 68);
cek("8b cap keyboard/landscape 360px", trip.sheetCapPx(360), 210);
cek("8c tinggi sheet dijepit cap", trip.clampSheetHeight({ height: 900, peek: 214, cap: 694 }), 694);
cek("8d peek menyusut ikut cap kecil", trip.clampSheetHeight({ height: 214, peek: 214, cap: 180 }), 180);
cek("8e drag di antara peek-cap utuh", trip.clampSheetHeight({ height: 400, peek: 214, cap: 694 }), 400);
cek("8f tombol melayang tidak keluar atas",
  trip.clampFloatingBottom({ desired: 706, containerHeight: 776, ownHeight: 108 }), 776 - 108 - 76);
cek("8g tombol melayang normal tidak berubah",
  trip.clampFloatingBottom({ desired: 226, containerHeight: 776, ownHeight: 48 }), 226);
cek("8h state tinggi terpisah per sheet",
  dash.includes("const [tripSheetVisible, setTripSheetVisible]") &&
    dash.includes("const [offerSheetVisible, setOfferSheetVisible]") &&
    dash.includes("Math.max(tripSheetVisible, offerSheetVisible)"), true);
cek("8i sheet membaca visualViewport", card.includes("window.visualViewport?.height"), true);

// ---------- i18n paritas ----------
const idKeys = Object.keys(driverDict.id).sort();
const enKeys = Object.keys(driverDict.en).sort();
cek("i18n paritas id/en (selisih kunci)",
  idKeys.filter((k) => !enKeys.includes(k)).concat(enKeys.filter((k) => !idKeys.includes(k))), []);
cek("i18n kunci detail pekerjaan ada dua bahasa",
  ["drv.work.title", "drv.work.store", "drv.work.shoppingList", "drv.work.packageWeight",
   "drv.work.guest", "drv.work.foodNote", "drv.work.cashAdvance"]
    .every((k) => driverDict.id[k] && driverDict.en[k]), true);

console.log(gagal ? `\n${gagal} GAGAL` : "\nSemua lolos.");
process.exit(gagal ? 1 : 0);
