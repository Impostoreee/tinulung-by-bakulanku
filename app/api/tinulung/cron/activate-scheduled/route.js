// GET/POST /api/tinulung/cron/activate-scheduled — cron pengaktif order
// terjadwal (11 Des 2026). Order SCHEDULED yang waktunya sudah tiba
// (scheduled_at <= now()) diubah jadi SEARCHING supaya masuk pencarian
// driver; yang belum jatuh tempo tidak disentuh. Logika sama dengan
// POST /api/tinulung/orders/activate-scheduled (jalur admin manual) —
// bedanya otorisasi di sini pakai secret cron, bukan sesi admin PIN,
// supaya bisa dipanggil penjadwal eksternal tanpa sesi.
//
// Otorisasi: header `Authorization: Bearer <TINULUNG_CRON_SECRET>`.
// Tanpa secret yang cocok -> 401; env TINULUNG_CRON_SECRET belum diisi
// di Vercel -> 503 (cron belum dikonfigurasi — Andrea harus mengisi
// nilai acak yang sama di Vercel Production DAN di penjadwalnya).
// Repo ini TIDAK punya vercel.json / cron Vercel: jadwalkan dari
// penjadwal eksternal (mis. cron-job.org / UptimeRobot / cron VPS)
// tiap 5 menit memanggil endpoint ini. Respons:
// { activated: [id, ...], activated_count }.
// Endpoint ini TIDAK memanggil dispatch — order yang sudah SEARCHING
// masuk antrean dispatch normal seperti order langsung.
import { ok, fail, writeStateLog, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../lib/tinulung-realtime.js";

function authorized(request) {
  const secret = (process.env.TINULUNG_CRON_SECRET || "").trim();
  if (!secret) return { configured: false };
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  return { configured: true, ok: token.length > 0 && token === secret };
}

async function activateScheduled() {
  const result = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE tinulung_orders
          SET status = 'SEARCHING', version = version + 1, updated_at = now()
        WHERE status = 'SCHEDULED' AND scheduled_at <= now()
        RETURNING id, version, updated_at`,
    );
    for (const row of rows) {
      await writeStateLog(client, {
        order_id: row.id,
        from_status: "SCHEDULED",
        to_status: "SEARCHING",
        actor_id: null,
        actor_role: "SYSTEM",
        note: "Order terjadwal diaktifkan cron (waktu tiba).",
      }).catch(() => {});
    }
    return { activated: rows.map((r) => r.id), activated_count: rows.length, rows };
  });
  for (const row of result.rows) {
    await publishOrderEvent({
      orderId: row.id,
      event: "order:status",
      payload: { status: "SEARCHING", version: row.version ?? null, updated_at: row.updated_at ?? null },
    });
  }
  return { activated: result.activated, activated_count: result.activated_count };
}

export async function GET(request) {
  const auth = authorized(request);
  if (!auth.configured) {
    return fail("Cron belum dikonfigurasi (TINULUNG_CRON_SECRET belum diisi).", 503, "CRON_NOT_CONFIGURED");
  }
  if (!auth.ok) return fail("Tidak diizinkan.", 401, "UNAUTHORIZED");
  try {
    return ok(await activateScheduled());
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function POST(request) {
  return GET(request);
}
