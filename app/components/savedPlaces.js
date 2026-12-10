// Alamat tersimpan pelanggan — SATU tempat untuk pemakaian ulang di
// frontend (halaman /dashboard/alamat + saran langkah 1 QuickOrder).
// BUKAN backend: tidak menyentuh db/**, app/api/**, atau app/lib/**.
//
// Kontrak server (agen backend paralel, migrasi 014, 10 Des 2026):
//   GET /api/tinulung/places -> { ok:true, places:[{ id,
//     type:'PERSONAL'|'BUSINESS', name, address, lat, lng, category,
//     created_at, updated_at }] } (milik pengguna yang masuk saja;
//     tanpa sesi -> 401; tabel belum ada -> 503 PLACES_NOT_AVAILABLE).
//   POST /places { type, name, address, lat, lng, category } -> 201
//     { ok:true, place }; PATCH /places/[id] sebagian -> { ok:true,
//     place }; DELETE /places/[id] -> { ok:true }.
// Respons lewat apiFetch: envelope dibuka, jadi data = isi mentah
// ({ ok, places } / { ok, place }); 503 -> error "not-configured".
import { apiFetch } from "../lib/tinulung-api";

// Kategori alamat — SATU pilihan per alamat (chip di form tambah/ubah).
// Dipilih karena ini kategori tempat yang paling umum disimpan
// pelanggan ojek (rumah, kantor, hotel) + "Lainnya" sebagai penampung
// sisanya, tanpa mengarang taksonomi panjang yang belum diminta.
// Nilai disimpan apa adanya sebagai string `category` di server.
export const PLACE_CATEGORIES = ["Rumah", "Kantor", "Hotel", "Lainnya"];

// Ambil alamat tersimpan milik pengguna yang masuk.
// Mengembalikan { status, places } — status: "ok" | "unavailable"
// (503, tabel belum ada) | "unauthorized" (401) | "error" (lainnya).
// Pemanggil yang menampilkan saran (QuickOrder) diam saja bila bukan
// "ok": saran Google Places tetap jalan normal.
export async function fetchSavedPlaces() {
  const r = await apiFetch("/places");
  if (r.ok) {
    const places = Array.isArray(r.data?.places) ? r.data.places : [];
    return { status: "ok", places };
  }
  if (r.status === 503) return { status: "unavailable", places: [] };
  if (r.status === 401) return { status: "unauthorized", places: [] };
  return { status: "error", places: [] };
}
