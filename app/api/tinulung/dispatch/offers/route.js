// GET /api/tinulung/dispatch/offers — tawaran order yang sedang menunggu
// jawaban driver ini (status OFFERED, belum kedaluwarsa).
// Dipakai kartu tawaran di dashboard driver (pola Kemana: dialog tawaran
// menampilkan nama penumpang, tarif, jarak, jemput & tujuan, Terima/Tolak).
// Hanya driver yang bersangkutan (sesi DRIVER). Tawaran kedaluwarsa
// ditandai TIMEOUT di sini supaya tidak muncul lagi; tawaran yang sudah
// dijawab tidak dikembalikan. Nomor HP penumpang TIDAK disertakan —
// driver hanya melihat nama (chat dibuka setelah order diterima).
// Order T-Food (Batch C): food_order ringkas { merchant_nama,
// items: [{ nama, qty }], total, note } + merchant_status ikut
// dikirim supaya kartu tawaran bisa menampilkan nama warung + isi
// pesanan — tanpa data pelanggan tambahan.
// Detail pekerjaan (temuan audit 6): store_name, shopping_list,
// goods_estimate, package_weight_kg, guest_name (nama saja — nomor
// guest/pelanggan TIDAK dikirim sebelum accept), duration_min, dan
// merchant_net_amount (talangan T-Food Tunai) ikut supaya driver
// tahu persis pekerjaannya sebelum menerima.
// Saldo driver (11 Des 2026): tiap tawaran menyertakan commission_due
// (total potongan ke Tinulung order itu), driver_wallet, driver_bonus,
// can_accept, shortfall — gerbang yang sama ditegakkan server saat
// accept (402 INSUFFICIENT_DRIVER_BALANCE bila kurang). Reserve payout
// (klaster D): driver_payout_reserve = total REQUESTED tertahan,
// driver_effective_wallet = dompet - reserve; gerbang memakai saldo
// efektif + bonus, bukan dompet mentah.
import {
  ok,
  fail,
  dbErrorResponse,
  driverBalanceSnapshot,
  orderAppFee,
} from "../../../../lib/tinulung-helpers.js";
import { getCommissionPercent, resolveServiceKey } from "../../../../lib/tinulung-fare.js";
import {
  commissionDueForOrder,
  driverBalanceGate,
} from "../../../../lib/tinulung-driver-balance.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireDriver } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { OFFER_TIMEOUT_SECONDS } from "../../../../lib/tinulung-dispatch.js";
import { parseFoodOrder } from "../../../../lib/tinulung-merchant-orders.js";
import { maybeSweepSearching } from "../../../../lib/tinulung-searching-sweep.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  try {
    // Sweep SEARCHING oportunistik (temuan kritis 2, ter-throttle
    // ±20 detik/instance, best-effort): tawaran yang timeout tanpa
    // penolakan diteruskan ke kandidat berikut — termasuk mungkin
    // driver ini — sebelum daftar tawaran dibaca di bawah.
    await maybeSweepSearching();
    // Bersihkan tawaran kedaluwarsa milik driver ini (best-effort).
    await query(
      `UPDATE tinulung_dispatch_attempts
          SET status = 'TIMEOUT', responded_at = now()
        WHERE driver_id = $1 AND status = 'OFFERED'
          AND COALESCE(expires_at, offered_at + interval '30 seconds') < now()`,
      [driverId],
    );
    const { rows } = await query(
      `SELECT a.id AS attempt_id, a.expires_at, a.offered_at,
              o.id AS order_id, o.customer_name, o.guest_name,
              o.service_type, o.variant,
              o.pickup_address, o.destination_address,
              o.distance_km, o.duration_min, o.total_fare, o.payment_method, o.stops,
              o.store_name, o.shopping_list, o.goods_estimate,
              o.package_weight_kg, o.scheduled_at,
              o.fare_snapshot, o.merchant_status, o.merchant_net_amount,
              o.merchant_id, o.merchant_food_total,
              o.merchant_commission_percent, o.merchant_commission_amount,
              o.merchant_discount_amount,
              o.merchant_food_total_before_discount, o.merchant_promo_id,
              o.created_at AS order_created_at
         FROM tinulung_dispatch_attempts a
         JOIN tinulung_orders o ON o.id = a.order_id
        WHERE a.driver_id = $1
          AND a.status = 'OFFERED'
          AND o.status = 'SEARCHING'
          AND COALESCE(a.expires_at, a.offered_at + interval '30 seconds') > now()
        ORDER BY a.offered_at ASC`,
      [driverId],
    );
    const now = Date.now();
    // Saldo driver (dua kantong) + potongan tiap tawaran: driver tahu
    // sebelum menerima apakah dompet+bonus cukup. Hanya sesi driver
    // ini — pelanggan tidak pernah menerima info saldo driver.
    const balances = await driverBalanceSnapshot(query, driverId);
    const commissionPctByService = new Map();
    const offers = [];
    for (const r of rows) {
      const food = parseFoodOrder(r);
      const serviceKey = resolveServiceKey(r.service_type, r.variant);
      if (!commissionPctByService.has(serviceKey)) {
        commissionPctByService.set(serviceKey, await getCommissionPercent(serviceKey));
      }
      const due = commissionDueForOrder(
        { ...r, id: r.order_id },
        {
          commissionPct: commissionPctByService.get(serviceKey),
          appFee: orderAppFee({ ...r, id: r.order_id }),
        },
      );
      const gate = driverBalanceGate({
        wallet: balances.wallet,
        bonus: balances.bonus,
        payoutReserve: balances.payout_reserve,
        required: due.amount,
      });
      offers.push({
        attempt_id: r.attempt_id,
        order_id: r.order_id,
        customer_name: r.customer_name ?? "Penumpang",
        // Nama guest boleh sebelum accept; nomornya tidak pernah.
        guest_name: r.guest_name ?? null,
        store_name: r.store_name ?? null,
        shopping_list: r.shopping_list ?? null,
        goods_estimate: r.goods_estimate != null ? Number(r.goods_estimate) : null,
        package_weight_kg:
          r.package_weight_kg != null ? Number(r.package_weight_kg) : null,
        scheduled_at: r.scheduled_at ?? null,
        duration_min: r.duration_min != null ? Number(r.duration_min) : null,
        service_type: r.service_type ?? null,
        variant: r.variant ?? null,
        pickup_address: r.pickup_address ?? null,
        destination_address: r.destination_address ?? null,
        stops: Array.isArray(r.stops) ? r.stops : [],
        distance_km: r.distance_km != null ? Number(r.distance_km) : null,
        total_fare: r.total_fare ?? null,
        payment_method: r.payment_method ?? null,
        offered_at: r.offered_at,
        expires_at: r.expires_at,
        seconds_left: Math.max(
          0,
          Math.ceil((new Date(r.expires_at).getTime() - now) / 1000),
        ),
        offer_timeout_seconds: OFFER_TIMEOUT_SECONDS,
        merchant_status: r.merchant_status ?? null,
        // Talangan bersih Tunai (Batch D) — hanya untuk driver penerima tawaran.
        merchant_net_amount: r.merchant_net_amount != null ? Number(r.merchant_net_amount) : null,
        food_order: food
          ? {
              merchant_nama: food.merchant_nama ?? null,
              items: Array.isArray(food.items)
                ? food.items.map((it) => ({
                    nama: it?.nama ?? null,
                    qty: it?.qty != null ? Number(it.qty) : null,
                  }))
                : [],
              total: food.total != null ? Number(food.total) : null,
              note: food.note ?? null,
            }
          : null,
        commission_due: gate.required,
        driver_wallet: balances.wallet,
        driver_bonus: balances.bonus,
        driver_payout_reserve: balances.payout_reserve,
        driver_effective_wallet: balances.effective_wallet,
        can_accept: gate.can_accept,
        shortfall: gate.shortfall,
      });
    }
    return ok({ offers });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
