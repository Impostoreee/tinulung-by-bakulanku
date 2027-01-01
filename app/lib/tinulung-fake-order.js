// Anti fake-order Tinulung HYBRID (keputusan Diioskyy 1 Jan 2027
// 22.00 WIB, menggantikan blokir langsung 11 Des 2026).
// Laporan pertama: trip diakhiri, akun customer dibatasi sementara
// membuat order baru (maks 7 hari, terangkat otomatis sesudahnya)
// dan laporan masuk antrean review admin; login tetap boleh.
// Laporan kedua dari driver BERBEDA (laporan sebelumnya tidak
// ditolak admin) atau konfirmasi admin: blokir permanen otomatis —
// login ditolak, sesi dicabut, device_id + fingerprint masuk daftar
// blokir supaya tidak bisa daftar ulang dari perangkat yang sama.
// Laporan berulang dari driver yang sama tidak sendirian memicu
// blokir permanen; masuk review/eskalasi admin.
// IP cocok SAJA tidak menolak pendaftaran/login (IP bersama/NAT
// operator seluler Indonesia bisa memblokir orang tak bersalah) —
// IP hanya dicatat/ditandai untuk admin.
// Bila migrasi 054 belum jalan, jalur lama (blokir langsung) tetap
// dipakai supaya deployment tidak rusak urutan.
import { query, withTransaction } from "./tinulung-db.js";
import { clientIp } from "./tinulung-auth-rate-limit.js";
import { cancelOrderInTx } from "./tinulung-helpers.js";

export const FAKE_ORDER_REASONS = [
  "UNREACHABLE",
  "ADDRESS_NOT_FOUND",
  "REFUSED_PAY",
  "OTHER",
];

export const FAKE_ORDER_RESTRICTION_DAYS = 7;

// Keputusan murni hybrid dari laporan-laporan SEBELUMNYA terhadap
// customer yang sama. Laporan DISMISSED tidak dihitung. Ada laporan
// terhitung dari driver berbeda -> BLOCK (permanen). Hanya dari
// driver yang sama -> ESCALATE (review admin, batasan diperbarui).
// Belum ada laporan terhitung -> REVIEW (batasan sementara).
export function decideFakeOrderAction(priorReports = [], driverId) {
  const counted = (priorReports || []).filter(
    (r) => r && String(r.review_status ?? "PENDING").toUpperCase() !== "DISMISSED",
  );
  if (counted.some((r) => String(r.driver_id) !== String(driverId))) return "BLOCK";
  if (counted.length > 0) return "ESCALATE";
  return "REVIEW";
}

export function restrictionUntilFrom(now = new Date()) {
  return new Date(now.getTime() + FAKE_ORDER_RESTRICTION_DAYS * 24 * 60 * 60 * 1000);
}

// Batasan sementara aktif hanya sampai waktunya; lewat 7 hari
// terangkat otomatis tanpa perlu admin/cron.
export function isOrderRestricted(restrictedUntil, now = new Date()) {
  if (!restrictedUntil) return false;
  const until = restrictedUntil instanceof Date ? restrictedUntil : new Date(restrictedUntil);
  return Number.isFinite(until.getTime()) && until.getTime() > now.getTime();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINGERPRINT_RE = /^[0-9a-f]{16,64}$/i;

// Normalisasi sinyal perangkat dari body klien. Nilai tak valid
// dibuang (null), bukan error — sinyal bersifat pendukung.
export function normalizeDeviceSignals(body = {}) {
  const deviceId = String(body.device_id ?? "").trim();
  const fingerprint = String(body.device_fingerprint ?? "").trim().toLowerCase();
  return {
    deviceId: UUID_RE.test(deviceId) ? deviceId.toLowerCase() : null,
    fingerprint: FINGERPRINT_RE.test(fingerprint) ? fingerprint : null,
  };
}

// Keputusan blokir murni: device ATAU fingerprint cocok -> tolak;
// IP cocok saja -> tandai saja, TIDAK tolak.
export function blockDecision({ deviceMatch = false, fingerprintMatch = false, ipMatch = false } = {}) {
  if (deviceMatch || fingerprintMatch) return { blocked: true, flagged: true };
  return { blocked: false, flagged: Boolean(ipMatch) };
}

export function accountBlockedError() {
  const err = new Error("Akun tidak dapat digunakan. Hubungi CS Tinulung.");
  err.code = "ACCOUNT_BLOCKED";
  err.status = 403;
  return err;
}

function runner(client) {
  return client
    ? (text, params) => client.query(text, params)
    : (text, params) => query(text, params);
}

function isMissingTable(err) {
  return err && (err.code === "42P01" || err.code === "42703");
}

// Migrasi 054 sudah jalan? Probe dalam savepoint supaya transaksi
// tidak rusak bila kolom hybrid belum ada (jalur lama tetap aman).
async function hasHybridColumns(q) {
  await q("SAVEPOINT fake_order_hybrid_probe");
  try {
    await q(
      `SELECT review_status FROM tinulung_fake_order_reports LIMIT 0`,
    );
    await q(
      `SELECT order_restricted_until FROM tinulung_users LIMIT 0`,
    );
    await q("RELEASE SAVEPOINT fake_order_hybrid_probe");
    return true;
  } catch (err) {
    if (!isMissingTable(err)) throw err;
    await q("ROLLBACK TO SAVEPOINT fake_order_hybrid_probe");
    await q("RELEASE SAVEPOINT fake_order_hybrid_probe");
    return false;
  }
}

// Blokir permanen akun + cabut sesi + daftar blokir perangkat
// (perilaku lama, kini hanya untuk laporan kedua driver berbeda
// atau konfirmasi admin).
async function blockCustomerPermanently(q, { customerId, orderId, reportId, reason, hybrid }) {
  await q(
    hybrid
      ? `UPDATE tinulung_users
            SET blocked_at = COALESCE(blocked_at, now()), blocked_reason = $2,
                order_restricted_until = NULL, order_restriction_reason = NULL
          WHERE id = $1`
      : `UPDATE tinulung_users SET blocked_at = COALESCE(blocked_at, now()), blocked_reason = $2 WHERE id = $1`,
    [customerId, `Fake order ${reason}`],
  );
  await q(
    `UPDATE tinulung_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
    [customerId],
  );
  const { rows: signals } = await q(
    `SELECT device_id, fingerprint, ip_address FROM tinulung_device_signals
      WHERE order_id = $1 OR user_id = $2
      ORDER BY created_at DESC LIMIT 20`,
    [orderId, customerId],
  );
  const deviceIds = [...new Set(signals.map((s) => s.device_id).filter(Boolean))];
  const fingerprints = [...new Set(signals.map((s) => s.fingerprint).filter(Boolean))];
  const ips = [...new Set(signals.map((s) => s.ip_address).filter(Boolean))];
  const combos = [];
  if (deviceIds.length === 0 && fingerprints.length === 0 && ips.length === 0) {
    combos.push([null, null, null]);
  } else {
    for (const d of deviceIds.length ? deviceIds : [null]) {
      for (const f of fingerprints.length ? fingerprints : [null]) {
        combos.push([d, f, ips[0] ?? null]);
      }
    }
    for (const ip of ips.slice(1)) combos.push([null, null, ip]);
  }
  for (const [d, f, ip] of combos) {
    await q(
      `INSERT INTO tinulung_blocklist (user_id, report_id, device_id, fingerprint, ip_address)
       VALUES ($1,$2,$3,$4,$5)`,
      [customerId, reportId, d, f, ip],
    );
  }
}

// Penegakan server batasan sementara: dipanggil sebelum order baru
// dibuat. Login tidak dibatasi. Migrasi 054 belum jalan -> lolos
// (akun terblokir permanen tetap ditolak jalur auth existing).
export async function assertOrderNotRestricted(customerId, client = null) {
  const q = runner(client);
  let rows;
  try {
    ({ rows } = await q(
      `SELECT order_restricted_until FROM tinulung_users WHERE id = $1 LIMIT 1`,
      [customerId],
    ));
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
  const until = rows[0]?.order_restricted_until ?? null;
  if (isOrderRestricted(until)) {
    const err = new Error("Akun sementara dibatasi membuat pesanan.");
    err.code = "ORDER_RESTRICTED";
    err.status = 403;
    err.restrictedUntil = until;
    throw err;
  }
  return null;
}

// Cek daftar blokir untuk sinyal perangkat. Tabel belum ada
// (migrasi 044 belum jalan) -> tidak memblokir siapa pun.
export async function checkDeviceBlocklist({ deviceId = null, fingerprint = null, ip = null } = {}, client = null) {
  if (!deviceId && !fingerprint && !ip) return { blocked: false, flagged: false };
  const q = runner(client);
  try {
    const { rows } = await q(
      `SELECT
         bool_or(device_id IS NOT NULL AND device_id = $1) AS device_match,
         bool_or(fingerprint IS NOT NULL AND fingerprint = $2) AS fingerprint_match,
         bool_or(ip_address IS NOT NULL AND ip_address = $3) AS ip_match
       FROM tinulung_blocklist WHERE active`,
      [deviceId, fingerprint, ip],
    );
    const row = rows[0] || {};
    return blockDecision({
      deviceMatch: Boolean(row.device_match),
      fingerprintMatch: Boolean(row.fingerprint_match),
      ipMatch: Boolean(row.ip_match),
    });
  } catch (err) {
    if (isMissingTable(err)) return { blocked: false, flagged: false };
    throw err;
  }
}

// Lempar ACCOUNT_BLOCKED bila perangkat terblokir. Dipakai sebelum
// pendaftaran akun baru dan sebelum sesi dibuat (login semua jalur).
export async function assertDeviceNotBlocked(request, body = {}) {
  const { deviceId, fingerprint } = normalizeDeviceSignals(body);
  const decision = await checkDeviceBlocklist({
    deviceId,
    fingerprint,
    ip: request ? clientIp(request) : null,
  });
  if (decision.blocked) throw accountBlockedError();
  return { deviceId, fingerprint, flagged: decision.flagged };
}

// Catat sinyal perangkat (daftar/login/order). Best-effort.
export async function recordDeviceSignal({ userId = null, orderId = null, deviceId = null, fingerprint = null, ip = null, context = "login" } = {}, client = null) {
  if (!deviceId && !fingerprint && !ip) return;
  const q = runner(client);
  try {
    await q(
      `INSERT INTO tinulung_device_signals (user_id, order_id, device_id, fingerprint, ip_address, context)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [userId, orderId, deviceId, fingerprint, ip, context],
    );
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }
}

// Laporan fake order oleh driver + keputusan hybrid + MENGAKHIRI
// trip dalam satu transaksi. Order aktif (ASSIGNED/ARRIVED/IN_TRIP —
// fake-order adalah satu-satunya jalur yang boleh membatalkan dari
// IN_TRIP) diakhiri sebagai CANCELLED cancel_reason 'FAKE_ORDER'
// lewat pola batal existing (cancelOrderInTx): refund penuh Saldo
// pelanggan bila sudah bayar di awal, voucher/kuota promo kembali,
// dan TIDAK ADA potongan saldo driver untuk order itu. Driver bebas
// menerima order lagi. Order yang sudah CANCELLED: tidak diubah.
// Order COMPLETED: laporan tetap dicatat, order tidak diubah.
// Idempoten per order+driver: laporan ulang mengembalikan laporan
// yang sama tanpa tindakan ulang — TAPI pengakhiran order tetap
// dicoba. client opsional untuk uji (fake client penanda SQL).
export async function reportFakeOrder({ orderId, driverId, reason, note = null }, client = null) {
  if (!FAKE_ORDER_REASONS.includes(reason)) {
    const err = new Error("Alasan laporan tidak valid.");
    err.code = "INVALID_REASON";
    throw err;
  }
  const run = async (c) => {
    const q = runner(c);
    // Lock baris order: pengakhiran trip tidak balapan dengan
    // transisi status lain (selesai/batal bersamaan).
    const { rows: orders } = await q(
      `SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE`,
      [orderId],
    );
    const order = orders[0];
    if (!order || String(order.driver_id) !== String(driverId)) {
      const err = new Error("Order tidak ditemukan.");
      err.code = "ORDER_NOT_FOUND";
      throw err;
    }
    const hybrid = await hasHybridColumns(q);
    // Lock baris customer: dua laporan bersamaan dari driver berbeda
    // tidak boleh sama-sama terbaca sebagai "laporan pertama".
    await q(`SELECT id FROM tinulung_users WHERE id = $1 FOR UPDATE`, [order.customer_id]);
    let priorReports = [];
    if (hybrid) {
      const { rows } = await q(
        `SELECT driver_id, review_status FROM tinulung_fake_order_reports
          WHERE customer_id = $1 AND NOT (order_id = $2 AND driver_id = $3)`,
        [order.customer_id, orderId, driverId],
      );
      priorReports = rows;
    }
    const action = hybrid ? decideFakeOrderAction(priorReports, driverId) : "BLOCK";
    const restrictedUntil = action === "BLOCK" ? null : restrictionUntilFrom();
    const { rows: inserted } = await q(
      hybrid
        ? `INSERT INTO tinulung_fake_order_reports
             (order_id, driver_id, customer_id, reason, note, review_status, restriction_until,
              reviewed_at, reviewed_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (order_id, driver_id) DO NOTHING
           RETURNING *`
        : `INSERT INTO tinulung_fake_order_reports (order_id, driver_id, customer_id, reason, note)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (order_id, driver_id) DO NOTHING
           RETURNING *`,
      hybrid
        ? [orderId, driverId, order.customer_id, reason, note,
           action === "BLOCK" ? "CONFIRMED" : "PENDING",
           restrictedUntil ? restrictedUntil.toISOString() : null,
           action === "BLOCK" ? new Date().toISOString() : null,
           action === "BLOCK" ? "system:second-report" : null]
        : [orderId, driverId, order.customer_id, reason, note],
    );
    const alreadyReported = inserted.length === 0;
    let report = inserted[0] ?? null;
    if (alreadyReported) {
      const { rows: existing } = await q(
        `SELECT * FROM tinulung_fake_order_reports WHERE order_id = $1 AND driver_id = $2 LIMIT 1`,
        [orderId, driverId],
      );
      report = existing[0];
    }
    if (!alreadyReported) {
      if (action === "BLOCK") {
        await blockCustomerPermanently(q, {
          customerId: order.customer_id, orderId, reportId: report.id, reason, hybrid,
        });
      } else {
        // REVIEW/ESCALATE: batasi sementara membuat order baru,
        // login tetap boleh, sesi tidak dicabut, perangkat tidak
        // masuk daftar blokir. Kedaluwarsa otomatis sesudah 7 hari.
        await q(
          `UPDATE tinulung_users
              SET order_restricted_until = $2, order_restriction_reason = $3
            WHERE id = $1`,
          [order.customer_id, restrictedUntil.toISOString(), `Fake order ${reason} (review)`],
        );
      }
    }

    // Akhiri trip (juga pada laporan ulang — lihat catatan di atas).
    let orderEnded = order.status === "CANCELLED";
    let orderStatus = order.status;
    let refunded = false;
    if (["ASSIGNED", "ARRIVED", "IN_TRIP"].includes(order.status)) {
      // Savepoint: bila migrasi 046 belum diterapkan, trigger transisi
      // lama menolak IN_TRIP -> CANCELLED (check_violation). Laporan +
      // blokir TIDAK boleh ikut gagal karenanya — rollback hanya
      // pengakhiran order dan laporkan order_ended=false apa adanya.
      await q("SAVEPOINT fake_order_end");
      try {
        const cancelled = await cancelOrderInTx(
          c,
          order,
          { id: driverId, role: "DRIVER" },
          {
            allowInTrip: true,
            cancelReason: "FAKE_ORDER",
            note: `Dibatalkan: laporan fake order (${reason}).`,
          },
        );
        await q("RELEASE SAVEPOINT fake_order_end");
        orderEnded = true;
        orderStatus = cancelled.order.status;
        refunded = cancelled.refunded;
        // Tawaran lain yang masih menggantung untuk order ini ditutup;
        // driver dihitung idle mulai sekarang (ranking dispatch jujur).
        await q(
          `UPDATE tinulung_dispatch_attempts
              SET status = 'TIMEOUT', responded_at = now()
            WHERE order_id = $1 AND status = 'OFFERED'`,
          [orderId],
        );
        await q(
          `UPDATE tinulung_drivers SET last_idle_at = now(), updated_at = now()
            WHERE id = $1 AND is_online = true`,
          [driverId],
        );
      } catch (err) {
        if (err.code !== "23514") throw err; // check_violation trigger transisi
        await q("ROLLBACK TO SAVEPOINT fake_order_end");
        await q("RELEASE SAVEPOINT fake_order_end");
        orderEnded = false;
      }
    }
    return {
      report, alreadyReported, orderEnded, orderStatus, refunded,
      action: alreadyReported ? null : action,
      restrictedUntil: alreadyReported ? null : restrictedUntil,
    };
  };
  return client ? run(client) : withTransaction(run);
}

// Review admin atas laporan PENDING — wajib alasan tercatat.
// CONFIRM: blokir permanen akun + perangkat. DISMISS: batasan
// sementara terangkat (bila tidak ada laporan PENDING lain) dan
// laporan ini tidak dihitung untuk kejadian berikutnya.
export async function reviewFakeOrderReport(
  { reportId, adminLabel, reason, decision }, client = null,
) {
  const clean = String(reason ?? "").trim();
  if (clean.length < 3) {
    const err = new Error("Alasan review wajib diisi.");
    err.code = "INVALID_REASON";
    throw err;
  }
  const normalized = String(decision ?? "").trim().toUpperCase();
  if (!["CONFIRM", "DISMISS"].includes(normalized)) {
    const err = new Error("Keputusan review tidak valid.");
    err.code = "INVALID_DECISION";
    throw err;
  }
  const run = async (c) => {
    const q = runner(c);
    if (!(await hasHybridColumns(q))) {
      const err = new Error("Fitur review belum tersedia.");
      err.code = "FAKE_ORDER_UNAVAILABLE";
      throw err;
    }
    const { rows } = await q(
      `SELECT * FROM tinulung_fake_order_reports WHERE id = $1 FOR UPDATE`,
      [reportId],
    );
    const report = rows[0];
    if (!report) {
      const err = new Error("Laporan tidak ditemukan.");
      err.code = "REPORT_NOT_FOUND";
      throw err;
    }
    if (String(report.review_status).toUpperCase() !== "PENDING") {
      return { report, alreadyReviewed: true };
    }
    await q(`SELECT id FROM tinulung_users WHERE id = $1 FOR UPDATE`, [report.customer_id]);
    const { rows: updated } = await q(
      `UPDATE tinulung_fake_order_reports
          SET review_status = $2, reviewed_at = now(), reviewed_by = $3, review_reason = $4
        WHERE id = $1
        RETURNING *`,
      [reportId, normalized === "CONFIRM" ? "CONFIRMED" : "DISMISSED", adminLabel, clean],
    );
    if (normalized === "CONFIRM") {
      await blockCustomerPermanently(q, {
        customerId: report.customer_id, orderId: report.order_id,
        reportId: report.id, reason: report.reason, hybrid: true,
      });
    } else {
      const { rows: pending } = await q(
        `SELECT id FROM tinulung_fake_order_reports
          WHERE customer_id = $1 AND review_status = 'PENDING' LIMIT 1`,
        [report.customer_id],
      );
      if (pending.length === 0) {
        await q(
          `UPDATE tinulung_users
              SET order_restricted_until = NULL, order_restriction_reason = NULL
            WHERE id = $1 AND blocked_at IS NULL`,
          [report.customer_id],
        );
      }
    }
    return { report: updated[0] ?? report, alreadyReviewed: false };
  };
  return client ? run(client) : withTransaction(run);
}

// Buka blokir oleh admin (koreksi laporan keliru) — wajib alasan.
export async function unblockAccount({ blocklistId, adminLabel, reason }, client = null) {
  const clean = String(reason ?? "").trim();
  if (clean.length < 3) {
    const err = new Error("Alasan membuka blokir wajib diisi.");
    err.code = "INVALID_REASON";
    throw err;
  }
  const run = async (c) => {
    const q = runner(c);
    const { rows } = await q(
      `SELECT * FROM tinulung_blocklist WHERE id = $1 LIMIT 1`,
      [blocklistId],
    );
    const entry = rows[0];
    if (!entry) {
      const err = new Error("Data blokir tidak ditemukan.");
      err.code = "BLOCKLIST_NOT_FOUND";
      throw err;
    }
    if (!entry.active) return { entry, alreadyUnblocked: true };
    // Nonaktifkan semua entri aktif milik akun yang sama (satu laporan
    // bisa menghasilkan beberapa baris device/fingerprint/IP).
    await q(
      `UPDATE tinulung_blocklist
          SET active = false, unblocked_at = now(), unblocked_by = $2, unblock_reason = $3
        WHERE active AND (id = $1 OR (user_id IS NOT NULL AND user_id = $4))`,
      [blocklistId, adminLabel, clean, entry.user_id],
    );
    if (entry.user_id) {
      const hybrid = await hasHybridColumns(q);
      await q(
        hybrid
          ? `UPDATE tinulung_users
                SET blocked_at = NULL, blocked_reason = NULL,
                    order_restricted_until = NULL, order_restriction_reason = NULL
              WHERE id = $1`
          : `UPDATE tinulung_users SET blocked_at = NULL, blocked_reason = NULL WHERE id = $1`,
        [entry.user_id],
      );
    }
    return { entry, alreadyUnblocked: false };
  };
  return client ? run(client) : withTransaction(run);
}
