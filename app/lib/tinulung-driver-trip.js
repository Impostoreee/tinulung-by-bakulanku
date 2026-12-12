// Logika murni trip/sheet driver (klaster TRIP/TAMPILAN audit T Driver
// 4, 6, 8 — 12 Des 2026). Dipisah dari komponen supaya bisa diuji node
// tanpa browser/DB (scripts/test-driver-trip-audit.mjs).

// Status order yang berarti driver sedang memegang trip.
export const TRIP_ACTIVE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

export function isTripActiveStatus(status) {
  return TRIP_ACTIVE_STATUSES.includes(String(status || "").toUpperCase());
}

// Temuan 4: selama trip hanya OFFLINE yang dilarang. Dulu ketukan power
// saat trip SELALU ditolak ("Selesaikan perjalanan dulu") — driver yang
// ter-OFFLINE di tengah trip (auto-offline server/perangkat lain) tidak
// bisa ONLINE lagi sampai trip selesai. Sekarang:
//  - online + trip  -> "blocked-offline" (bubble jujur, tidak berubah)
//  - offline + trip -> "go-online" (menyalakan ONLINE lagi)
//  - tanpa trip     -> toggle biasa
export function powerAction({ online, hasTrip }) {
  if (hasTrip && online) return "blocked-offline";
  return online ? "go-offline" : "go-online";
}

// Temuan 8: cap tinggi sheet terhadap viewport VISUAL (Safari: toolbar/
// keyboard mengecilkan visualViewport tanpa mengubah layout viewport).
// Cadangan atas 82px = bilah avatar/chip/power; cadangan bawah 68px =
// menu bawah driver (--drv2-nav-h tanpa safe-area; safe-area membuat cap
// sedikit lebih longgar, tidak pernah lebih sempit dari layar).
export const SHEET_TOP_RESERVE_PX = 82;
export const SHEET_NAV_RESERVE_PX = 68;

export function sheetCapPx(visualHeight) {
  const vh = Number(visualHeight);
  if (!Number.isFinite(vh) || vh <= 0) return Infinity;
  return Math.max(0, Math.floor(vh - SHEET_TOP_RESERVE_PX - SHEET_NAV_RESERVE_PX));
}

// Tinggi sheet efektif: tidak pernah melewati cap viewport visual dan
// tidak pernah di bawah peek efektif (peek ikut menyusut bila cap kecil,
// mis. landscape/keyboard — badan sheet yang menggulir, kaki tetap ada).
export function clampSheetHeight({ height, peek, cap }) {
  const capPx = Number.isFinite(cap) ? Math.max(0, cap) : Infinity;
  const peekEff = Math.min(Math.max(0, Number(peek) || 0), capPx);
  const h = Number(height);
  if (!Number.isFinite(h)) return peekEff;
  return Math.min(Math.max(h, peekEff), capPx);
}

// Posisi bawah tombol melayang (bulan/target/SOS/bubble) yang mengikuti
// sheet: diinginkan sheetVisible + celah, tapi dijepit supaya tombol
// tidak keluar layar atas (di bawah bilah atas) walau sheet sangat
// tinggi. containerHeight = tinggi area peta (viewport visual - menu
// bawah); ownHeight = tinggi tombol/kolom itu sendiri.
export function clampFloatingBottom({ desired, containerHeight, ownHeight, topReserve = 76 }) {
  const want = Math.max(0, Number(desired) || 0);
  const ch = Number(containerHeight);
  const own = Math.max(0, Number(ownHeight) || 0);
  if (!Number.isFinite(ch) || ch <= 0) return want;
  const maxBottom = Math.max(0, ch - own - topReserve);
  return Math.min(want, maxBottom);
}

function textOrNull(value) {
  const s = value == null ? "" : String(value).trim();
  return s ? s : null;
}

function numberOrNull(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// Temuan 6: detail pekerjaan satu order/tawaran, dinormalisasi dari
// bentuk payload tawaran (dispatch/offers) maupun order penuh
// (serializeOrder) — keduanya memakai nama field yang sama.
// Yang TIDAK pernah ikut: nomor HP pelanggan/guest (sebelum accept
// hanya nama guest yang boleh tampil; nomor lengkap hanya lewat
// endpoint request-call selama trip aktif).
export function workDetail(order) {
  const o = order || {};
  const food = o.food_order && typeof o.food_order === "object" ? o.food_order : null;
  const items = (Array.isArray(food?.items) ? food.items : [])
    .map((it) => {
      const nama = textOrNull(it?.nama ?? it?.name);
      if (!nama) return null;
      const qtyRaw = numberOrNull(it?.qty ?? it?.quantity);
      return {
        nama,
        qty: qtyRaw != null && qtyRaw > 0 ? Math.round(qtyRaw) : 1,
        harga: numberOrNull(it?.harga ?? it?.price),
        subtotal: numberOrNull(it?.subtotal),
      };
    })
    .filter(Boolean);
  const pay = String(o.payment_method || "").trim().toLowerCase();
  const isCash = pay === "tunai" || pay === "cash";
  const netAmount = numberOrNull(o.merchant_net_amount);
  return {
    storeName: textOrNull(o.store_name),
    shoppingList: textOrNull(o.shopping_list),
    goodsEstimate: numberOrNull(o.goods_estimate),
    goodsActual: numberOrNull(o.goods_actual),
    packageWeightKg: numberOrNull(o.package_weight_kg),
    guestName: textOrNull(o.guest_name),
    scheduledAt: textOrNull(o.scheduled_at),
    merchantName: textOrNull(food?.merchant_nama ?? food?.merchant_name),
    foodItems: items,
    foodNote: textOrNull(food?.note),
    foodTotal: numberOrNull(food?.total ?? o.food_total ?? o.merchant_food_total),
    // Talangan T-Food Tunai: hanya order makanan Tunai dengan angka
    // bersih dari server; metode lain tidak ada talangan.
    cashAdvance: isCash && netAmount != null && netAmount > 0 ? netAmount : null,
  };
}

export function hasWorkDetail(detail) {
  if (!detail) return false;
  return Boolean(
    detail.storeName ||
      detail.shoppingList ||
      detail.goodsEstimate != null ||
      detail.goodsActual != null ||
      detail.packageWeightKg != null ||
      detail.guestName ||
      detail.scheduledAt ||
      detail.merchantName ||
      detail.foodItems.length > 0 ||
      detail.foodNote ||
      detail.cashAdvance != null,
  );
}
