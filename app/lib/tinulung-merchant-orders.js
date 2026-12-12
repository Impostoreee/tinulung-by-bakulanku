// Order masuk merchant T-Food (Batch C, 11 Des 2026): tahap
// persetujuan warung sebelum order dicarikan driver.
//
// Order T-Food dibuat dengan merchant_status PENDING; warung punya
// MERCHANT_RESPONSE_MINUTES (5) menit untuk menerima (dengan
// perkiraan waktu masak) atau menolak (dengan alasan). Diterima ->
// ACCEPTED -> PREPARING -> READY, dan HANYA saat READY dispatch
// driver boleh jalan (gerbang di POST /api/tinulung/dispatch).
// Ditolak / tidak direspons sampai deadline -> order dibatalkan
// (cancelOrderInTx: refund Saldo + voucher kembali, idempoten).
//
// Order terjadwal: deadline = scheduled_at + 5 menit, dan warung
// baru boleh merespons mulai 30 menit sebelum scheduled_at (sebelum
// itu order tampil sebagai terjadwal, belum bisa diterima/ditolak).
//
// Kolom `status` order TIDAK disentuh tahap ini (state machine +
// trigger DB utuh); semua tahap merchant di kolom merchant_*
// (migrasi 036). Logika murni (transisi, deadline, jendela respons,
// serialisasi) dipisah dari query DB supaya bisa diuji unit tanpa DB.
import { cancelOrderInTx } from "./tinulung-helpers.js";
import { orderMerchantMoney } from "./tinulung-merchant-money.js";

export const MERCHANT_RESPONSE_MINUTES = 5;
// Jendela respons order terjadwal dibuka sekian menit sebelum
// scheduled_at.
export const MERCHANT_SCHEDULED_WINDOW_MINUTES = 30;
export const MERCHANT_PREP_MIN_MINUTES = 5;
export const MERCHANT_PREP_MAX_MINUTES = 120;
// Pilihan cepat UI; nilai lain 5..120 tetap diterima API.
export const MERCHANT_PREP_CHOICES = [10, 15, 20, 30];

export const MERCHANT_ORDER_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "REJECTED",
  "EXPIRED",
];

// Alasan penolakan yang boleh dipilih warung. TIMEOUT bukan pilihan
// warung — diisi sistem saat deadline lewat tanpa respons.
export const MERCHANT_REJECT_REASONS = [
  "MENU_HABIS",
  "WARUNG_TUTUP",
  "TERLALU_RAMAI",
  "LAINNYA",
];
export const MERCHANT_TIMEOUT_REASON = "TIMEOUT";

// Transisi sah per aksi portal merchant. reject HANYA dari PENDING
// (keputusan Batch C): order yang sudah diterima tidak bisa
// dibatalkan warung sepihak — pelanggan/admin yang membatalkan.
export const MERCHANT_ACTION_TRANSITIONS = {
  accept: { from: ["PENDING"], to: "ACCEPTED" },
  preparing: { from: ["ACCEPTED"], to: "PREPARING" },
  ready: { from: ["ACCEPTED", "PREPARING"], to: "READY" },
  reject: { from: ["PENDING"], to: "REJECTED" },
};

export function isValidMerchantAction(action) {
  return Object.prototype.hasOwnProperty.call(
    MERCHANT_ACTION_TRANSITIONS,
    action,
  );
}

// Status merchant berikutnya untuk (status sekarang, aksi), atau
// null bila transisi tidak sah.
export function nextMerchantStatus(currentStatus, action) {
  const t = MERCHANT_ACTION_TRANSITIONS[action];
  if (!t || !t.from.includes(currentStatus)) return null;
  return t.to;
}

export function isValidMerchantTransition(currentStatus, action) {
  return nextMerchantStatus(currentStatus, action) != null;
}

export function isValidRejectReason(reason) {
  return MERCHANT_REJECT_REASONS.includes(reason);
}

// prep_minutes sah: bilangan bulat 5..120. Mengembalikan angka
// ternormalisasi atau null.
export function validatePrepMinutes(value) {
  const n = Number(value);
  if (!Number.isInteger(n)) return null;
  if (n < MERCHANT_PREP_MIN_MINUTES || n > MERCHANT_PREP_MAX_MINUTES) {
    return null;
  }
  return n;
}

function toDate(value) {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Deadline respons warung untuk order yang baru dibuat: order
// langsung = now + 5 menit; terjadwal = scheduled_at + 5 menit.
export function merchantRespondDeadline({ scheduledAt = null, now = new Date() } = {}) {
  const base = toDate(scheduledAt) ?? toDate(now) ?? new Date();
  return new Date(base.getTime() + MERCHANT_RESPONSE_MINUTES * 60 * 1000);
}

// Kapan jendela respons dibuka: order langsung = sejak dibuat
// (created_at, atau null bila tidak diketahui = sudah terbuka);
// terjadwal = scheduled_at - 30 menit.
export function merchantRespondOpensAt(order) {
  const scheduled = toDate(order?.scheduled_at);
  if (scheduled) {
    return new Date(
      scheduled.getTime() - MERCHANT_SCHEDULED_WINDOW_MINUTES * 60 * 1000,
    );
  }
  return toDate(order?.created_at);
}

// Boleh warung menerima/menolak order ini sekarang? Hanya order
// PENDING yang masih SEARCHING/SCHEDULED, jendela respons sudah
// dibuka, dan deadline belum lewat.
export function canMerchantRespond(order, now = new Date()) {
  if (!order || order.merchant_status !== "PENDING") return false;
  if (!["SEARCHING", "SCHEDULED"].includes(order.status)) return false;
  const at = toDate(now) ?? new Date();
  const opens = merchantRespondOpensAt(order);
  if (opens && at < opens) return false;
  const deadline = toDate(order.merchant_respond_deadline);
  if (deadline && at > deadline) return false;
  return true;
}
export const bolehRespons = canMerchantRespond;

// PENDING yang deadline-nya sudah lewat (dan order masih bisa
// dibatalkan) = kandidat expire.
export function isMerchantPendingExpired(order, now = new Date()) {
  if (!order || order.merchant_status !== "PENDING") return false;
  if (!["SEARCHING", "SCHEDULED"].includes(order.status)) return false;
  const deadline = toDate(order.merchant_respond_deadline);
  if (!deadline) return false;
  const at = toDate(now) ?? new Date();
  return at > deadline;
}

// Kelompok antrean portal merchant: "pending" (menunggu respons),
// "active" (diterima/dimasak/siap, termasuk yang sudah diantar
// driver), "history" (ditolak/kedaluwarsa/selesai/batal), atau null
// (bukan order merchant). Penyaringan "hari ini" riwayat dilakukan
// query route, bukan di sini.
export function merchantOrderGroup(order) {
  if (!order || !order.merchant_status) return null;
  if (["REJECTED", "EXPIRED"].includes(order.merchant_status)) {
    return "history";
  }
  if (["COMPLETED", "CANCELLED"].includes(order.status)) return "history";
  if (order.merchant_status === "PENDING") return "pending";
  if (["ACCEPTED", "PREPARING", "READY"].includes(order.merchant_status)) {
    return "active";
  }
  return null;
}

// food_order dari fare_snapshot (objek atau string JSON), atau null.
export function parseFoodOrder(order) {
  let snap = order?.fare_snapshot;
  if (typeof snap === "string") {
    try {
      snap = JSON.parse(snap);
    } catch {
      return null;
    }
  }
  const food = snap?.food_order;
  return food && typeof food === "object" ? food : null;
}

function serializeFoodItems(food) {
  if (!Array.isArray(food?.items)) return [];
  return food.items.map((it) => ({
    menu_id: it?.menu_id ?? null,
    nama: it?.nama ?? null,
    kategori: it?.kategori ?? null,
    harga: it?.harga != null ? Number(it.harga) : null,
    qty: it?.qty != null ? Number(it.qty) : null,
    subtotal: it?.subtotal != null ? Number(it.subtotal) : null,
  }));
}

// Serialisasi order untuk portal merchant. Yang ditampilkan ke
// warung: item + catatan pelanggan + total makanan + cara bayar +
// nama pelanggan. Snapshot uang merchant Batch D (persen/jumlah
// komisi + bersih) dan owner_name HANYA untuk OWNER outlet itu
// (bug 9): MANAGER/STAFF menerima null untuk ketiganya — bersih
// pun tidak, karena bersih + total makanan membocorkan komisi.
// accessRole tidak dikirim = bukan OWNER (aman secara bawaan);
// pemanggil WAJIB meneruskan peran sesi dari tinulung-merchant-
// access. TIDAK PERNAH: nomor HP/email pelanggan, alamat tujuan,
// ongkir/total order. Nama pelanggan = guest_name bila order untuk
// orang lain, selain itu customer_name.
export function serializeMerchantOrder(
  order,
  { now = new Date(), accessRole = null } = {},
) {
  if (!order) return null;
  const food = parseFoodOrder(order);
  const opens = merchantRespondOpensAt(order);
  const money = orderMerchantMoney(order);
  const isOwner = accessRole === "OWNER";
  return {
    id: order.id,
    merchant_id: order.merchant_id ?? food?.merchant_id ?? null,
    merchant_nama: food?.merchant_nama ?? null,
    status: order.status ?? null,
    merchant_status: order.merchant_status ?? null,
    merchant_prep_minutes:
      order.merchant_prep_minutes != null
        ? Number(order.merchant_prep_minutes)
        : null,
    merchant_respond_deadline: order.merchant_respond_deadline ?? null,
    merchant_accepted_at: order.merchant_accepted_at ?? null,
    merchant_preparing_at: order.merchant_preparing_at ?? null,
    merchant_ready_at: order.merchant_ready_at ?? null,
    merchant_rejected_at: order.merchant_rejected_at ?? null,
    merchant_reject_reason: order.merchant_reject_reason ?? null,
    // Jendela respons (hitung mundur UI memakai server_now respons
    // daftar + merchant_respond_deadline di sini).
    can_respond: canMerchantRespond(order, now),
    respond_opens_at: opens ? opens.toISOString() : null,
    is_scheduled: Boolean(order.scheduled_at),
    scheduled_at: order.scheduled_at ?? null,
    customer_name: order.guest_name ?? order.customer_name ?? null,
    items: serializeFoodItems(food),
    note: food?.note ?? null,
    food_total: food?.total != null ? Number(food.total) : 0,
    // Snapshot uang Batch D (kolom 037; order lama diturunkan dari
    // snapshot makanan + persen bawaan oleh orderMerchantMoney).
    // Total makanan boleh untuk semua peran; komisi + bersih
    // khusus OWNER (lihat catatan fungsi).
    merchant_food_total: money?.foodTotal ?? null,
    merchant_commission_percent: isOwner
      ? money?.commissionPercent ?? null
      : null,
    merchant_commission_amount: isOwner
      ? money?.commissionAmount ?? null
      : null,
    merchant_net_amount: isOwner ? money?.netAmount ?? null : null,
    owner_name: isOwner ? order.owner_name ?? null : null,
    // Promo warung (Batch F Fase 2): total sebelum diskon + diskon
    // yang ditanggung warung + promo yang dipakai (snapshot).
    // merchant_food_total di atas tetap sesudah diskon (dasar
    // komisi), jadi sebelum - diskon = merchant_food_total.
    merchant_food_total_before_discount: money?.foodTotalBeforeDiscount ?? null,
    merchant_discount_amount: money?.discountAmount ?? 0,
    merchant_promo_id: money?.promoId ?? null,
    merchant_promo: food?.merchant_promo
      ? {
          id: food.merchant_promo.id ?? null,
          nama: food.merchant_promo.nama ?? null,
          persen_diskon:
            food.merchant_promo.persen_diskon != null
              ? Number(food.merchant_promo.persen_diskon)
              : null,
          discount_amount: money?.discountAmount ?? 0,
        }
      : null,
    payment_method: order.payment_method ?? null,
    version: order.version ?? null,
    created_at: order.created_at ?? null,
    updated_at: order.updated_at ?? null,
  };
}

// Expire order PENDING yang deadline responsnya lewat: batalkan
// order (refund Saldo + voucher kembali via cancelOrderInTx) dan
// tandai merchant_status EXPIRED + alasan TIMEOUT.
//
// `client` WAJIB klien transaksi (withTransaction) — fungsi ini
// mengunci baris FOR UPDATE SKIP LOCKED lalu memeriksa ulang status
// di dalam transaksi yang sama, jadi balapan dengan accept/reject
// warung aman: yang mengunci duluan menang, yang lain melihat status
// terbaru dan melewati. Filter opsional: { merchantId } (antrean
// satu warung), { orderId } (satu order, mis. gerbang dispatch),
// tanpa filter = semua (cron). Mengembalikan
// { expired: [{ id, merchant_id, refunded, promo_released, order }],
//   count }.
export async function expireMerchantPending(
  client,
  { merchantId = null, orderId = null, limit = 100, now = new Date() } = {},
) {
  const where = [
    "merchant_status = 'PENDING'",
    "status IN ('SEARCHING', 'SCHEDULED')",
    "merchant_respond_deadline IS NOT NULL",
    "merchant_respond_deadline < $1",
  ];
  const values = [(toDate(now) ?? new Date()).toISOString()];
  if (merchantId) {
    values.push(merchantId);
    where.push(`merchant_id = $${values.length}`);
  }
  if (orderId) {
    values.push(orderId);
    where.push(`id = $${values.length}`);
  }
  values.push(Math.max(1, Math.min(500, Number(limit) || 100)));
  const { rows } = await client.query(
    `SELECT * FROM tinulung_orders
      WHERE ${where.join(" AND ")}
      ORDER BY merchant_respond_deadline ASC
      LIMIT $${values.length}
      FOR UPDATE SKIP LOCKED`,
    values,
  );
  const expired = [];
  for (const order of rows) {
    // Cek ulang dengan logika murni (baris sudah terkunci; status
    // tidak bisa berubah di bawah kita, tapi deadline/jam dicek
    // konsisten dengan aturan yang sama seperti unit test).
    if (!isMerchantPendingExpired(order, now)) continue;
    const { order: cancelled, refunded, promo_released } =
      await cancelOrderInTx(client, order, { id: null, role: "SYSTEM" });
    const { rows: updatedRows } = await client.query(
      `UPDATE tinulung_orders
          SET merchant_status = 'EXPIRED',
              merchant_reject_reason = $2,
              merchant_rejected_at = now(),
              updated_at = now()
        WHERE id = $1 AND merchant_status = 'PENDING'
        RETURNING *`,
      [order.id, MERCHANT_TIMEOUT_REASON],
    );
    expired.push({
      id: order.id,
      merchant_id: order.merchant_id ?? null,
      refunded,
      promo_released,
      order: updatedRows[0] ?? cancelled,
    });
  }
  return { expired, count: expired.length };
}
