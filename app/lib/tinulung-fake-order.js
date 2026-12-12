// Anti fake-order Tinulung (keputusan Andrea 11 Des 2026 23:56 WIB).
// Tinulung TIDAK menanggung order palsu. Driver melaporkan fake
// order -> akun pelanggan pelaku diblokir OTOMATIS (tanpa menunggu
// admin): login semua jalur ditolak, sesi aktif dicabut, order baru
// ditolak, dan device_id + fingerprint + IP masuk daftar blokir
// supaya tidak bisa daftar ulang dari perangkat yang sama.
// IP cocok SAJA tidak menolak pendaftaran/login (IP bersama/NAT
// operator seluler Indonesia bisa memblokir orang tak bersalah) —
// IP hanya dicatat/ditandai untuk admin.
import { query, withTransaction } from "./tinulung-db.js";
import { clientIp } from "./tinulung-auth-rate-limit.js";
import { cancelOrderInTx } from "./tinulung-helpers.js";

export const FAKE_ORDER_REASONS = [
  "UNREACHABLE",
  "ADDRESS_NOT_FOUND",
  "REFUSED_PAY",
  "OTHER",
];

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

// Laporan fake order oleh driver + blokir otomatis + MENGAKHIRI trip
// dalam satu transaksi (klaster C poin 11-server, 12 Des 2026):
// order aktif (ASSIGNED/ARRIVED/IN_TRIP — fake-order adalah satu-
// satunya jalur yang boleh membatalkan dari IN_TRIP) diakhiri sebagai
// CANCELLED dengan cancel_reason 'FAKE_ORDER' lewat pola batal
// existing (cancelOrderInTx): refund penuh Saldo pelanggan bila sudah
// bayar di awal, voucher/kuota promo kembali, dan TIDAK ADA potongan
// saldo driver untuk order itu (potongan hanya dicatat saat COMPLETED,
// yang tidak pernah terjadi). Talangan Tunai T-Food dicatat apa adanya
// — tidak ada kredit kompensasi ke driver/merchant. Driver bebas:
// tidak lagi terkunci trip, bisa offline / menerima order lagi.
// Order yang sudah CANCELLED sebelum laporan: tidak diapa-apakan lagi.
// Order COMPLETED: laporan + blokir tetap dicatat, order tidak diubah.
// Idempoten per order+driver: laporan kedua mengembalikan laporan
// yang sama tanpa memblokir ulang — TAPI pengakhiran order tetap
// dicoba (laporan pertama bisa saja masuk sebelum perbaikan ini).
// client opsional untuk uji (fake client dengan penanda SQL).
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
    const { rows: inserted } = await q(
      `INSERT INTO tinulung_fake_order_reports (order_id, driver_id, customer_id, reason, note)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (order_id, driver_id) DO NOTHING
       RETURNING *`,
      [orderId, driverId, order.customer_id, reason, note],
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
      // Blokir akun pelaku + cabut semua sesi aktifnya.
      await q(
        `UPDATE tinulung_users SET blocked_at = COALESCE(blocked_at, now()), blocked_reason = $2 WHERE id = $1`,
        [order.customer_id, `Fake order ${reason}`],
      );
      await q(
        `UPDATE tinulung_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
        [order.customer_id],
      );
      // Sinyal perangkat pelaku: dari order ini + sinyal akun terakhir.
      const { rows: signals } = await q(
        `SELECT device_id, fingerprint, ip_address FROM tinulung_device_signals
          WHERE order_id = $1 OR user_id = $2
          ORDER BY created_at DESC LIMIT 20`,
        [orderId, order.customer_id],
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
          [order.customer_id, report.id, d, f, ip],
        );
      }
    }

    // Akhiri trip (juga pada laporan ulang — lihat catatan di atas).
    let orderEnded = order.status === "CANCELLED";
    let orderStatus = order.status;
    let refunded = false;
    if (["ASSIGNED", "ARRIVED", "IN_TRIP"].includes(order.status)) {
      // Savepoint: bila migrasi 045 belum diterapkan, trigger transisi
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
    return { report, alreadyReported, orderEnded, orderStatus, refunded };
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
      await q(
        `UPDATE tinulung_users SET blocked_at = NULL, blocked_reason = NULL WHERE id = $1`,
        [entry.user_id],
      );
    }
    return { entry, alreadyUnblocked: false };
  };
  return client ? run(client) : withTransaction(run);
}
