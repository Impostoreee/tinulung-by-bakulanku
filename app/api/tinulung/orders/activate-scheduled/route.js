// POST /api/tinulung/orders/activate-scheduled — aktifkan order terjadwal.
// Body: {} (aktifkan SEMUA order terjadwal yang waktunya tiba) atau
// { order_id } (aktifkan satu order). Hanya ADMIN (sesi admin dari PIN,
// requireAdmin) — ini endpoint untuk cron/admin, BUKAN pelanggan biasa.
//
// Logika: UPDATE status SCHEDULED -> SEARCHING bila scheduled_at <= now().
// Trigger DB hanya mengizinkan SCHEDULED -> SEARCHING / CANCELLED, jadi
// aktivasi ini satu-satunya jalan order terjadwal masuk pencarian driver.
// Endpoint ini TIDAK memanggil dispatch — pemanggil (cron) yang kemudian
// memanggil POST /api/tinulung/dispatch per order bila diinginkan.
// TIDAK ada cron/scheduler di repo ini: cron pengaktifnya masih butuh
// dibuat/diaktifkan secara terpisah (mis. cron eksternal tiap beberapa
// menit memanggil endpoint ini). Sampai cron itu ada, order terjadwal
// TIDAK aktif sendiri saat waktunya tiba — admin bisa memanggil endpoint
// ini manual sebagai jalan darurat.
// Respons: { activated: [id, ...], activated_count, note? }.
// Order SCHEDULED yang belum jatuh tempo TIDAK disentuh dispatch
// (dispatch hanya menerima SEARCHING) — perilaku itu dipertahankan.
import {
  ok,
  fail,
  readJson,
  writeStateLog,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../lib/tinulung-realtime.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const orderId = body.order_id != null ? String(body.order_id).trim() : null;

  try {
    const result = await withTransaction(async (client) => {
      let rows;
      if (orderId) {
        const updated = await client.query(
          `UPDATE tinulung_orders
              SET status = 'SEARCHING', version = version + 1, updated_at = now()
            WHERE id = $1 AND status = 'SCHEDULED' AND scheduled_at <= now()
            RETURNING id, version, updated_at`,
          [orderId],
        );
        rows = updated.rows;
        if (rows.length === 0) {
          const existing = await client.query(
            "SELECT id, status, scheduled_at FROM tinulung_orders WHERE id = $1",
            [orderId],
          );
          if (existing.rows.length === 0) {
            return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
          }
          const found = existing.rows[0];
          return {
            data: {
              activated: [],
              activated_count: 0,
              note:
                found.status !== "SCHEDULED"
                  ? serverErr(lang, "srv.order.activate_wrong_status", { status: found.status })
                  : serverErr(lang, "srv.order.activate_too_early"),
            },
          };
        }
      } else {
        const updated = await client.query(
          `UPDATE tinulung_orders
              SET status = 'SEARCHING', version = version + 1, updated_at = now()
            WHERE status = 'SCHEDULED' AND scheduled_at <= now()
            RETURNING id, version, updated_at`,
        );
        rows = updated.rows;
      }
      // Jejak aktivasi per order (trigger juga mencatat otomatis sebagai
      // 'system'; baris ini mencatat aktor ADMIN-nya — pola yang sama
      // dengan writeStateLog manual di POST /orders).
      for (const row of rows) {
        await writeStateLog(client, {
          order_id: row.id,
          from_status: "SCHEDULED",
          to_status: "SEARCHING",
          actor_id: auth.user?.id ?? null,
          actor_role: "ADMIN",
          note: "Order terjadwal diaktifkan (waktu tiba).",
        }).catch(() => {});
      }
      return {
        data: {
          activated: rows.map((r) => r.id),
          activated_count: rows.length,
          activated_rows: rows,
        },
      };
    });
    if (result.error) return result.error;
    const activated = result.data?.activated_rows ?? [];
    // Beri tahu pihak terkait lewat realtime (best-effort; publish gagal
    // tidak membatalkan aktivasi yang sah).
    for (const row of activated) {
      await publishOrderEvent({
        orderId: row.id,
        event: "order:status",
        payload: {
          status: "SEARCHING",
          version: row.version ?? null,
          updated_at: row.updated_at ?? null,
        },
      });
    }
    const { activated_rows: _drop, ...data } = result.data;
    return ok(data);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
