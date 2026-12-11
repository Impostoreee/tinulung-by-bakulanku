// Laporan penjualan merchant T-Food (Batch F Fase 3, 11 Des 2026):
// ringkasan per outlet untuk MANAGER+ (izin reports.view; STAFF
// ditolak 403 di route) — hari ini / 7 hari / 30 hari Asia/Jakarta.
//
// Angka SELALU dari snapshot order fase 2 lewat orderMerchantMoney
// (tinulung-merchant-money.js), bukan hitung ulang dari menu/persen
// sekarang:
//   food_total_before_discount = total menu sebelum diskon warung
//   discount_amount            = diskon promo warung (ditanggung warung)
//   food_total                 = dibayar pelanggan sesudah diskon
//   commission_amount          = komisi dari sesudah diskon
//   net_amount                 = bersih = dibayar - komisi
// Hanya order COMPLETED outlet itu. Tanggal order = tanggal selesai
// Asia/Jakarta dengan definisi yang sama seperti statement saldo
// (tinulung-merchant-payouts.js): Tunai memakai updated_at, selain
// itu kredit ledger MERCHANT_PAYABLE bila ada, selain itu
// updated_at — supaya laporan dan statement tidak beda hari.
//
// Pembayaran dikelompokkan Tunai vs Saldo (jumlah order + bersih);
// metode lain (QRIS) masuk kelompok "other" tersendiri supaya total
// tetap menjumlah, ditampilkan UI hanya bila ada isinya.
//
// Fungsi agregasi MURNI (aggregateMerchantReport) supaya bisa diuji
// contoh angka di scripts/test-merchant-reviews-reports.mjs tanpa
// DB; buildMerchantReport mengambil baris order asli lalu memakai
// agregasi yang sama. Penanda /*mrep:...*/ untuk fake client uji.
import { orderMerchantMoney } from "./tinulung-merchant-money.js";
import {
  jakartaToday,
  addDays,
  jakartaDateOf,
  merchantPayableAccount,
} from "./tinulung-merchant-payouts.js";

export const MERCHANT_REPORT_RANGES = {
  today: 1,
  "7d": 7,
  "30d": 30,
};

// Rentang laporan inklusif kedua ujung, tanggal Asia/Jakarta:
// today = hari ini saja; 7d = hari ini + 6 hari sebelumnya; dst.
export function merchantReportRange(range, now = new Date()) {
  const days = MERCHANT_REPORT_RANGES[range];
  if (!days) return null;
  const endDate = jakartaToday(now);
  return {
    range,
    days,
    start_date: addDays(endDate, -(days - 1)),
    end_date: endDate,
  };
}

function emptyBucket() {
  return {
    orders: 0,
    food_total_before_discount: 0,
    discount_amount: 0,
    food_total: 0,
    commission_amount: 0,
    net_amount: 0,
  };
}

function addToBucket(bucket, money) {
  bucket.orders += 1;
  bucket.food_total_before_discount += money.foodTotalBeforeDiscount;
  bucket.discount_amount += money.discountAmount;
  bucket.food_total += money.foodTotal;
  bucket.commission_amount += money.commissionAmount;
  bucket.net_amount += money.netAmount;
}

// Kelompok metode bayar laporan: Tunai vs Saldo; sisanya (QRIS
// dsb.) "other" supaya total tetap rekonsiliasi.
export function reportPaymentGroup(paymentMethod) {
  const v = String(paymentMethod ?? "").trim().toLowerCase();
  if (v === "tunai" || v === "cash") return "cash";
  if (v === "saldo" || v === "balance") return "balance";
  return "other";
}

function snapshotItems(row) {
  let snap = row?.fare_snapshot ?? null;
  if (typeof snap === "string") {
    try {
      snap = JSON.parse(snap);
    } catch {
      snap = null;
    }
  }
  const items = snap?.food_order?.items;
  return Array.isArray(items) ? items : [];
}

// Agregasi murni baris order COMPLETED satu outlet dalam rentang
// [start_date, end_date] (tanggal Jakarta dari completed_at, atau
// updated_at bila completed_at kosong). Baris di luar rentang /
// tanpa uang merchant dilewati. Menu terlaris dari snapshot item
// order selesai (nama + qty + subtotal snapshot, bukan menu kini).
export function aggregateMerchantReport(rows, { start_date, end_date }) {
  const summary = emptyBucket();
  const byPayment = {
    cash: emptyBucket(),
    balance: emptyBucket(),
    other: emptyBucket(),
  };
  const daily = [];
  const dailyByDate = new Map();
  for (let d = start_date; d <= end_date; d = addDays(d, 1)) {
    const bucket = { date: d, ...emptyBucket() };
    daily.push(bucket);
    dailyByDate.set(d, bucket);
  }
  const itemTotals = new Map();

  for (const row of Array.isArray(rows) ? rows : []) {
    const date = jakartaDateOf(row?.completed_at ?? row?.updated_at);
    if (!date || date < start_date || date > end_date) continue;
    const money = orderMerchantMoney(row);
    if (!money) continue;
    addToBucket(summary, money);
    addToBucket(byPayment[reportPaymentGroup(row.payment_method)], money);
    addToBucket(dailyByDate.get(date), money);
    for (const item of snapshotItems(row)) {
      const nama = String(item?.nama ?? "").trim();
      const qty = Math.max(0, Math.round(Number(item?.qty) || 0));
      if (!nama || qty <= 0) continue;
      const harga = Math.max(0, Math.round(Number(item?.harga) || 0));
      const subtotal =
        item?.subtotal != null
          ? Math.max(0, Math.round(Number(item.subtotal) || 0))
          : harga * qty;
      const key = item?.menu_id ? String(item.menu_id) : nama.toLowerCase();
      const entry =
        itemTotals.get(key) ??
        { menu_id: item?.menu_id ?? null, nama, qty: 0, subtotal: 0, orders: 0 };
      entry.qty += qty;
      entry.subtotal += subtotal;
      entry.orders += 1;
      itemTotals.set(key, entry);
    }
  }

  const topItems = [...itemTotals.values()]
    .sort((a, b) => b.qty - a.qty || b.subtotal - a.subtotal || a.nama.localeCompare(b.nama))
    .slice(0, 10);

  return { summary, by_payment: byPayment, daily, top_items: topItems };
}

// Laporan satu outlet dari DB: order COMPLETED dalam rentang
// Jakarta (definisi tanggal selesai sama seperti statement saldo).
export async function buildMerchantReport(
  queryFn,
  merchantId,
  { range = "7d", now = new Date() } = {},
) {
  const period = merchantReportRange(range, now);
  if (!period) return null;
  const { rows } = await queryFn(
    `/*mrep:orders*/ SELECT o.id, o.merchant_id, o.payment_method,
            o.merchant_food_total, o.merchant_commission_percent,
            o.merchant_commission_amount, o.merchant_net_amount,
            o.merchant_promo_id, o.merchant_discount_amount,
            o.merchant_food_total_before_discount,
            o.fare_snapshot, o.created_at, o.updated_at,
            CASE
              WHEN lower(COALESCE(o.payment_method, '')) IN ('tunai', 'cash')
                THEN o.updated_at
              ELSE COALESCE(led.credited_at, o.updated_at)
            END AS completed_at
       FROM tinulung_orders o
       LEFT JOIN (
         SELECT ref_id,
                MIN(created_at) FILTER (WHERE credit > 0) AS credited_at
           FROM tinulung_ledger_entries
          WHERE account = $1 AND ref_type = 'PAYMENT'
          GROUP BY ref_id
       ) led ON led.ref_id = o.id::text
      WHERE o.merchant_id = $2
        AND o.status = 'COMPLETED'
        AND ((CASE
               WHEN lower(COALESCE(o.payment_method, '')) IN ('tunai', 'cash')
                 THEN o.updated_at
               ELSE COALESCE(led.credited_at, o.updated_at)
             END) AT TIME ZONE 'Asia/Jakarta')::date
            BETWEEN $3::date AND $4::date
      ORDER BY completed_at ASC, o.id ASC`,
    [
      merchantPayableAccount(merchantId),
      merchantId,
      period.start_date,
      period.end_date,
    ],
  );
  const aggregated = aggregateMerchantReport(rows, period);
  return {
    merchant_id: merchantId,
    range: period.range,
    days: period.days,
    start_date: period.start_date,
    end_date: period.end_date,
    timezone: "Asia/Jakarta",
    ...aggregated,
  };
}

// ---------- CSV ----------

const CSV_LABELS = {
  id: {
    title: "Laporan penjualan warung",
    period: "Periode",
    summary: "Ringkasan",
    orders: "Order selesai",
    before: "Total makanan sebelum diskon",
    discount: "Diskon promo warung",
    paid: "Total dibayar pelanggan",
    commission: "Komisi Tinulung",
    net: "Bersih warung",
    byPayment: "Per metode pembayaran",
    method: "Metode",
    cash: "Tunai",
    balance: "Saldo",
    other: "Lainnya (QRIS)",
    daily: "Per hari",
    date: "Tanggal",
    topItems: "Menu terlaris",
    menu: "Menu",
    qty: "Terjual",
    subtotal: "Subtotal",
  },
  en: {
    title: "Eatery sales report",
    period: "Period",
    summary: "Summary",
    orders: "Completed orders",
    before: "Food total before discount",
    discount: "Eatery promo discount",
    paid: "Total paid by customers",
    commission: "Tinulung commission",
    net: "Eatery net",
    byPayment: "By payment method",
    method: "Method",
    cash: "Cash",
    balance: "Balance",
    other: "Other (QRIS)",
    daily: "Daily",
    date: "Date",
    topItems: "Best-selling menu items",
    menu: "Menu item",
    qty: "Sold",
    subtotal: "Subtotal",
  },
};

function csvCell(value) {
  const s = String(value ?? "");
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
function csvRow(cells) {
  return cells.map(csvCell).join(",");
}

// CSV laporan (ringkasan + per metode + per hari + menu terlaris).
// Angka rupiah polos tanpa pemisah ribuan supaya bisa diolah lagi.
export function merchantReportToCsv(report, lang = "id") {
  const L = CSV_LABELS[lang] ?? CSV_LABELS.id;
  const s = report.summary;
  const lines = [
    csvRow([L.title]),
    csvRow([L.period, `${report.start_date} - ${report.end_date}`, report.timezone]),
    "",
    csvRow([L.summary]),
    csvRow([L.orders, s.orders]),
    csvRow([L.before, s.food_total_before_discount]),
    csvRow([L.discount, s.discount_amount]),
    csvRow([L.paid, s.food_total]),
    csvRow([L.commission, s.commission_amount]),
    csvRow([L.net, s.net_amount]),
    "",
    csvRow([L.byPayment]),
    csvRow([L.method, L.orders, L.paid, L.net]),
  ];
  for (const group of ["cash", "balance", "other"]) {
    const b = report.by_payment[group];
    if (group === "other" && b.orders === 0) continue;
    lines.push(csvRow([L[group], b.orders, b.food_total, b.net_amount]));
  }
  lines.push(
    "",
    csvRow([L.daily]),
    csvRow([L.date, L.orders, L.before, L.discount, L.paid, L.commission, L.net]),
  );
  for (const d of report.daily) {
    lines.push(
      csvRow([
        d.date,
        d.orders,
        d.food_total_before_discount,
        d.discount_amount,
        d.food_total,
        d.commission_amount,
        d.net_amount,
      ]),
    );
  }
  lines.push("", csvRow([L.topItems]), csvRow([L.menu, L.qty, L.subtotal]));
  for (const item of report.top_items) {
    lines.push(csvRow([item.nama, item.qty, item.subtotal]));
  }
  return lines.join("\n") + "\n";
}
