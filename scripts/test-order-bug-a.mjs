// Uji Jalur A perbaikan bug T-Merchant (12 Des 2026) — tanpa DB.
// Jalankan: node scripts/test-order-bug-a.mjs
// Mencakup logika murni: #1 QRIS order ditolak, #2 koordinat
// checklist/tampil, #3 batal sesudah warung menerima (keputusan
// Andrea 12 Des 2026), #8 spam + batas item/qty/total, dan
// paritas kunci i18n baru id/en. Validasi transaksi insert
// (#14) di rute orders memakai fungsi-fungsi ini + FOR UPDATE;
// tidak diuji di sini karena butuh Postgres.
delete process.env.DATABASE_URL;

const guard = await import("../app/lib/tinulung-order-guard.js");
const hours = await import("../app/lib/tinulung-merchant-hours.js");
const { serverErrorDict } = await import("../app/lib/i18n/server-errors.js");
const { merchantDict } = await import("../app/lib/i18n/merchant.js");
const { tfoodShopDict } = await import("../app/lib/i18n/tfood-shop.js");
const { orderDict } = await import("../app/lib/i18n/order.js");
const { dashboardDict } = await import("../app/lib/i18n/dashboard.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---------- #1 QRIS order ----------
cek("QRIS order ditolak", guard.checkOrderPaymentMethod("QRIS"), { ok: false, reason: "QRIS_UNAVAILABLE" });
cek("Tunai boleh", guard.checkOrderPaymentMethod("Tunai"), { ok: true });
cek("Saldo boleh", guard.checkOrderPaymentMethod("Saldo"), { ok: true });
cek("metode asing invalid", guard.checkOrderPaymentMethod("OVO"), { ok: false, reason: "INVALID" });
cek("metode tersedia tanpa QRIS", guard.ORDER_PAYMENT_METHODS_AVAILABLE, ["Tunai", "Saldo"]);

// ---------- #2 koordinat checklist + tampil ----------
const menuBerfoto = [{ aktif: true, foto_url: "https://contoh/menu.jpg" }];
const jam = { 1: { buka: "00:00", tutup: "00:00" }, 2: { buka: "00:00", tutup: "00:00" }, 3: { buka: "00:00", tutup: "00:00" }, 4: { buka: "00:00", tutup: "00:00" }, 5: { buka: "00:00", tutup: "00:00" }, 6: { buka: "00:00", tutup: "00:00" }, 7: { buka: "00:00", tutup: "00:00" } };
const warungLengkap = {
  owner_user_id: "owner-1", status: "APPROVED", aktif: true, is_open: true,
  foto_url: "https://contoh/outlet.jpg", jam_operasional: jam,
  latitude: -7.6298, longitude: 111.5239,
};
cek("koordinat valid", hours.merchantHasValidCoords(warungLengkap), true);
cek("koordinat string DB valid", hours.merchantHasValidCoords({ latitude: "-7.6298", longitude: "111.5239" }), true);
cek("tanpa koordinat", hours.merchantHasValidCoords({ latitude: null, longitude: null }), false);
cek("koordinat separuh", hours.merchantHasValidCoords({ latitude: -7.6, longitude: null }), false);
cek("koordinat di luar bumi", hours.merchantHasValidCoords({ latitude: -91, longitude: 111 }), false);
cek("checklist lengkap dengan koordinat", hours.syaratAktivasi(warungLengkap, menuBerfoto).lengkap, true);
const tanpaKoordinat = { ...warungLengkap, latitude: null, longitude: null };
cek("checklist koordinat false", hours.syaratAktivasi(tanpaKoordinat, menuBerfoto).koordinat, false);
cek("checklist tidak lengkap tanpa koordinat", hours.syaratAktivasi(tanpaKoordinat, menuBerfoto).lengkap, false);
cek("tampil dengan koordinat", hours.tampilKePelanggan(warungLengkap, menuBerfoto), true);
cek("tidak tampil tanpa koordinat", hours.tampilKePelanggan(tanpaKoordinat, menuBerfoto), false);
// Merchant admin lama (owner NULL): grandfather foto/jam/menu,
// TAPI koordinat tetap wajib.
const warungAdmin = { owner_user_id: null, status: "APPROVED", aktif: true, is_open: true, foto_url: null, jam_operasional: null, latitude: null, longitude: null };
cek("admin lama tanpa koordinat tidak lengkap", hours.syaratAktivasi(warungAdmin, []).lengkap, false);
cek("admin lama tanpa koordinat tidak tampil", hours.tampilKePelanggan(warungAdmin, []), false);
cek("admin lama dengan koordinat tampil", hours.tampilKePelanggan({ ...warungAdmin, latitude: -7.6, longitude: 111.5 }, []), true);
cek("statusEfektif tanpa koordinat BELUM_LENGKAP", hours.statusEfektif(tanpaKoordinat, new Date(), menuBerfoto), { buka: false, alasan: "BELUM_LENGKAP" });

// ---------- #3 batal sesudah warung menerima ----------
for (const st of ["ACCEPTED", "PREPARING", "READY"]) {
  cek(`pelanggan terblokir batal ${st}`, guard.customerCancelBlockedByMerchant({ merchant_status: st }), true);
}
for (const st of ["PENDING", "REJECTED", "EXPIRED", null, undefined]) {
  cek(`pelanggan boleh batal ${st}`, guard.customerCancelBlockedByMerchant({ merchant_status: st }), false);
}
cek("order non-food boleh batal", guard.customerCancelBlockedByMerchant({}), false);

// ---------- #8 spam ----------
cek("di bawah batas boleh", guard.checkOrderSpam({ activeCount: 4, recentCount: 9 }), { ok: true });
cek("batas aktif", guard.checkOrderSpam({ activeCount: 5, recentCount: 0 }), { ok: false, reason: "ACTIVE_LIMIT" });
cek("batas laju", guard.checkOrderSpam({ activeCount: 0, recentCount: 10 }), { ok: false, reason: "RATE_LIMIT" });
cek("aktif didahulukan", guard.checkOrderSpam({ activeCount: 9, recentCount: 99 }), { ok: false, reason: "ACTIVE_LIMIT" });

// ---------- #8 item/qty/total ----------
cek("item normal", guard.normalizeFoodItems([{ menu_id: "a", qty: 2 }]), { ok: true, items: [{ menu_id: "a", qty: 2 }] });
cek("duplikat digabung", guard.normalizeFoodItems([{ menu_id: "a", qty: 40 }, { menu_id: "a", qty: 40 }]), { ok: true, items: [{ menu_id: "a", qty: 80 }] });
cek("duplikat melewati 99 ditolak", guard.normalizeFoodItems([{ menu_id: "a", qty: 60 }, { menu_id: "a", qty: 60 }]), { ok: false, reason: "QTY_TOO_LARGE" });
cek("qty 100 ditolak", guard.normalizeFoodItems([{ menu_id: "a", qty: 100 }]), { ok: false, reason: "QTY_TOO_LARGE" });
cek("qty pecahan ditolak", guard.normalizeFoodItems([{ menu_id: "a", qty: 1.5 }]), { ok: false, reason: "ITEM_INVALID" });
cek("qty nol ditolak", guard.normalizeFoodItems([{ menu_id: "a", qty: 0 }]), { ok: false, reason: "ITEM_INVALID" });
cek("item kosong ditolak", guard.normalizeFoodItems([]), { ok: false, reason: "ITEMS_REQUIRED" });
cek("51 menu ditolak", guard.normalizeFoodItems(Array.from({ length: 51 }, (_, i) => ({ menu_id: `m${i}`, qty: 1 }))), { ok: false, reason: "TOO_MANY_ITEMS" });
cek("total qty 501 ditolak", guard.normalizeFoodItems(Array.from({ length: 6 }, (_, i) => ({ menu_id: `m${i}`, qty: 99 }))), { ok: false, reason: "QTY_TOO_LARGE" });
cek("total qty 500 boleh", guard.normalizeFoodItems([{ menu_id: "a", qty: 99 }, { menu_id: "b", qty: 99 }, { menu_id: "c", qty: 99 }, { menu_id: "d", qty: 99 }, { menu_id: "e", qty: 99 }, { menu_id: "f", qty: 5 }]).ok, true);
cek("total aman int", guard.isSafeOrderTotalRupiah(1_000_000_000), true);
cek("total di atas plafon", guard.isSafeOrderTotalRupiah(1_000_000_001), false);
cek("total overflow int ditolak", guard.isSafeOrderTotalRupiah(2_147_483_648), false);
cek("total negatif ditolak", guard.isSafeOrderTotalRupiah(-1), false);
cek("total NaN ditolak", guard.isSafeOrderTotalRupiah(NaN), false);

// ---------- paritas i18n kunci baru ----------
function paritas(nama, dict, keys) {
  for (const k of keys) {
    cek(`${nama} id ${k}`, typeof dict.id?.[k] === "string" && dict.id[k].length > 0, true);
    cek(`${nama} en ${k}`, typeof dict.en?.[k] === "string" && dict.en[k].length > 0, true);
  }
}
paritas("server", serverErrorDict, [
  "srv.order.qris_unavailable",
  "srv.order.active_limit",
  "srv.order.rate_limited",
  "srv.order.total_too_large",
  "srv.order.duration_invalid",
  "srv.order.cannot_cancel_merchant_accepted",
  "srv.food.order_items_too_many",
  "srv.food.order_qty_too_large",
  "srv.food.order_stops_not_allowed",
]);
paritas("merchant", merchantDict, [
  "mrc.dash.check.coords",
  "mrc.register.locationTitle",
  "mrc.register.locationText",
  "mrc.register.useMyLocation",
  "mrc.register.locating",
  "mrc.register.locationFailed",
  "mrc.register.locationDone",
]);
paritas("tfoodshop", tfoodShopDict, ["tfoodshop.payQrisUnavailable"]);
paritas("order", orderDict, ["order.payQrisUnavailable"]);
paritas("dashboard", dashboardDict, ["dash.act.cancelMerchantAccepted"]);

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
