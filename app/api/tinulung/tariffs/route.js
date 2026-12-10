// GET /api/tinulung/tariffs — publik.
// Daftar tarif aktif: hanya label layanan + total contoh jarak 5 km.
// base_fare / per_km_rate TIDAK PERNAH dikirim ke pelanggan.
import { ok } from "../../../lib/tinulung-helpers.js";
import { listTariffs, publicTariffView, SURGE_MULTIPLIER } from "../../../lib/tinulung-fare.js";

export async function GET() {
  const tariffs = await listTariffs();
  return ok({
    tariffs: tariffs
      .filter((t) => t.is_active !== false)
      .map((t) => publicTariffView(t)),
    surge_multiplier: SURGE_MULTIPLIER,
    note: "Total contoh untuk jarak 5 km. Total pasti dihitung saat order dibuat.",
  });
}
