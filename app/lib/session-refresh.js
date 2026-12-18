// Refresh sesi BERSAMA (18 Des 2026): panggilan paralel yang
// sama-sama 401 berbagi satu POST /auth/refresh yang sama.
// Wajib karena rotasi refresh token di server atomik
// (tinulung-auth.js refreshSession): dua refresh bersamaan dengan
// token yang sama, hanya satu menang, yang kalah menerima 401 —
// dan kekalahan itu BUKAN bukti sesi berakhir. Sebelumnya tiap
// 401 di apiFetch me-refresh sendiri-sendiri; yang kalah lalu
// mengarahkan pelanggan sah ke /masuk (klik lonceng Beranda
// sesudah access kedaluwarsa >60 menit).
//
// Modul kecil terpisah supaya tinulung-api.js dan dashboard.js
// (sinkronisasi sesi) berbagi refresh yang sama tanpa impor
// melingkar dan tanpa menarik seluruh klien API ke portal.
// Hasil: "ok" | "unauthorized" (refresh ditolak server) |
// "unavailable" (jaringan/5xx/timeout — jangan usir pelanggan).
let refreshInFlight = null;

export function refreshSessionShared(timeoutMs = 30000) {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      let signal;
      let timer = null;
      if (timeoutMs > 0 && typeof AbortController !== "undefined") {
        const controller = new AbortController();
        signal = controller.signal;
        timer = setTimeout(() => controller.abort(), timeoutMs);
      }
      try {
        const res = await fetch("/api/tinulung/auth/refresh", {
          method: "POST",
          credentials: "include",
          ...(signal ? { signal } : {}),
        });
        if (res.ok) return "ok";
        return res.status === 401 ? "unauthorized" : "unavailable";
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      return "unavailable";
    }
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}
