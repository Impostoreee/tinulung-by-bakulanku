// GET /api/tinulung/auth/me — profil sesi saat ini (cookie).
// 401 bila tidak ada sesi / sesi kedaluwarsa. Dipakai header/sidebar
// untuk menampilkan nama + saldo setelah login, menggantikan baca
// localStorage 'tinulung-session'.
import { ok } from "../../../../lib/tinulung-helpers.js";
import { requireAuth, publicUser } from "../../../../lib/tinulung-auth.js";

export async function GET(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  return ok({ user: publicUser(auth.user) });
}
