// POST /api/tinulung/points/redeem — tukar poin jadi Saldo.
//      Body: { points, idempotency_key } (keduanya wajib; idempotency_key
//      string tidak kosong dari klien, unik per percobaan penukaran).
//      Aturan: 100 poin = Rp1.000; min. 100 poin, kelipatan 100.
//      Dalam SATU transaksi: kunci baris user, cek saldo poin, catat
//      entri REDEEM negatif + credit ledger CUSTOMER_WALLET sebesar
//      rupiah. Replay idempotency_key yang sama mengembalikan hasil
//      sebelumnya (duplicate: true) tanpa mengkredit dua kali.
//      Saldo uang tidak pernah negatif lewat jalur ini (hanya credit).
//      Bila tabel poin (migrasi 013) belum ada -> 503
//      POINTS_NOT_AVAILABLE ("Sistem poin belum tersedia.").
import {
  ok,
  fail,
  readJson,
  insertLedger,
  ledgerBalance,
  pointsBalance,
  awardPoints,
  POINTS_REDEEM_UNIT,
  POINTS_REDEEM_VALUE,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../lib/tinulung-gateway.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const points = Number(body.points);
  if (
    !Number.isInteger(points) ||
    points < POINTS_REDEEM_UNIT ||
    points % POINTS_REDEEM_UNIT !== 0
  ) {
    return fail(serverErr(lang, "srv.points.redeem_invalid"), 400, "INVALID_POINTS");
  }
  const clientKey = String(body.idempotency_key ?? "").trim();
  if (!clientKey) {
    return fail(
      serverErr(lang, "srv.points.redeem_key_required"),
      400,
      "INVALID_BODY",
    );
  }
  const userId = auth.customer.id;
  const pointKey = `points:redeem:${userId}:${clientKey}`;
  const walletKey = `points:redeem:wallet:${userId}:${clientKey}`;
  const description = `Tukar ${points} poin jadi saldo Rp${((points / POINTS_REDEEM_UNIT) * POINTS_REDEEM_VALUE).toLocaleString("id-ID")}`;
  try {
    const result = await withTransaction(async (client) => {
      // Kunci baris user: cek saldo + catat dalam satu transaksi.
      await client.query("SELECT id FROM tinulung_users WHERE id = $1 FOR UPDATE", [userId]);
      const existing = await client.query(
        "SELECT * FROM tinulung_point_entries WHERE idempotency_key = $1 LIMIT 1",
        [pointKey],
      );
      if (existing.rows.length > 0) {
        // Sudah pernah ditukar (replay): kembalikan hasil sebelumnya
        // tanpa mengkredit dua kali.
        const prevPoints = -Number(existing.rows[0].points);
        return {
          duplicate: true,
          points: prevPoints,
          rupiah: (prevPoints / POINTS_REDEEM_UNIT) * POINTS_REDEEM_VALUE,
          points_balance: await pointsBalance(client, userId),
          balance: await ledgerBalance(client, `CUSTOMER_WALLET:${userId}`),
        };
      }
      const balanceBefore = await pointsBalance(client, userId);
      if (balanceBefore < points) {
        return { error: fail(serverErr(lang, "srv.points.insufficient"), 409, "INSUFFICIENT_POINTS") };
      }
      const rupiah = (points / POINTS_REDEEM_UNIT) * POINTS_REDEEM_VALUE;
      const entry = await awardPoints(client, {
        userId,
        points: -points,
        entryType: "REDEEM",
        refType: "REDEEM",
        refId: clientKey,
        idempotencyKey: pointKey,
        description,
      });
      if (!entry) {
        // Balapan dengan percobaan yang sama persis: anggap duplikat.
        const again = await client.query(
          "SELECT * FROM tinulung_point_entries WHERE idempotency_key = $1 LIMIT 1",
          [pointKey],
        );
        const prevPoints = again.rows[0] ? -Number(again.rows[0].points) : points;
        return {
          duplicate: true,
          points: prevPoints,
          rupiah: (prevPoints / POINTS_REDEEM_UNIT) * POINTS_REDEEM_VALUE,
          points_balance: await pointsBalance(client, userId),
          balance: await ledgerBalance(client, `CUSTOMER_WALLET:${userId}`),
        };
      }
      await insertLedger(client, {
        account: `CUSTOMER_WALLET:${userId}`,
        ref_type: "POINTS_REDEEM",
        ref_id: clientKey,
        credit: rupiah,
        idempotency_key: walletKey,
        description,
      });
      return {
        duplicate: false,
        points,
        rupiah,
        points_balance: await pointsBalance(client, userId),
        balance: await ledgerBalance(client, `CUSTOMER_WALLET:${userId}`),
      };
    });
    if (result.error) return result.error;
    return ok({
      points: result.points,
      rupiah: result.rupiah,
      points_balance: result.points_balance,
      balance: result.balance,
      duplicate: result.duplicate,
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail(serverErr(lang, "srv.points.unavailable"), 503, "POINTS_NOT_AVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}
