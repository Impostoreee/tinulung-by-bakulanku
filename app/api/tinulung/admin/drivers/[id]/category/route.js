// POST /api/tinulung/admin/drivers/[id]/category — admin only.
// Ubah kelas/kategori kendaraan driver yang SUDAH terdaftar
// (Paket 4, 11 Des 2026, Andrea): driver tidak bisa mengubah kelas
// mobilnya sendiri dari Edit Profil (aturan Andrea — Edit Profil hanya
// email/password/nomor HP), jadi perubahan kelas dilakukan admin dari
// halaman /admin/drivers. Body: { vehicle_category }.
// Validasi (pola yang sama seperti POST /drivers):
//   - vehicle_category harus standard | comfort | xl
//   - comfort HANYA untuk MOTOR, xl HANYA untuk MOBIL
//   - jenis lain (PICKUP/VAN/BOX/ENGKEL/CDD/FUSO) hanya standard
// Perubahan langsung berlaku untuk dispatch berikutnya: dispatch
// membaca d.vehicle_category dari DB setiap kali mencari driver
// (tinulung-dispatch.js), tanpa cache. Tidak perlu migrasi — kolom
// vehicle_category sudah ada (migrasi 026).
import { ok, fail, readJson, serializeDriver, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";

const VEHICLE_CATEGORIES = ["standard", "comfort", "xl"];

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const vehicleCategory = String(body.vehicle_category ?? "").trim().toLowerCase();
  if (!VEHICLE_CATEGORIES.includes(vehicleCategory)) {
    return fail(serverErr(lang, "srv.driver.vehicle_category"), 400, "INVALID_VEHICLE");
  }
  try {
    const existing = await query(
      "SELECT id, vehicle_type FROM tinulung_drivers WHERE id = $1 LIMIT 1",
      [id],
    );
    if (!existing.rows.length) {
      return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");
    }
    const vehicleType = existing.rows[0].vehicle_type;
    if (vehicleCategory === "comfort" && vehicleType !== "MOTOR") {
      return fail(serverErr(lang, "srv.driver.comfort_motor_only"), 400, "INVALID_VEHICLE");
    }
    if (vehicleCategory === "xl" && vehicleType !== "MOBIL") {
      return fail(serverErr(lang, "srv.driver.xl_car_only"), 400, "INVALID_VEHICLE");
    }
    const { rows } = await query(
      `UPDATE tinulung_drivers
          SET vehicle_category = $2, updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id, vehicleCategory],
    );
    return ok({ driver: serializeDriver(rows[0], { selfOrAdmin: true }) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
