// Pemulihan ChunkLoadError sesudah deploy: tab lama (JS versi lama)
// meminta chunk yang sudah diganti deployment baru -> error boundary.
// Muat ulang penuh sekali mengambil HTML+chunk terbaru. Guard
// sessionStorage mencegah loop bila chunk memang tetap gagal.
export const CHUNK_RELOAD_KEY = "tinulung-chunk-reload-at";
export const CHUNK_RELOAD_WINDOW_MS = 60_000;

const CHUNK_PATTERNS = [
  /ChunkLoadError/i,
  /Loading chunk .+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
];

export function isChunkLoadError(error) {
  if (!error) return false;
  const text = `${error.name || ""} ${error.message || error}`;
  return CHUNK_PATTERNS.some((re) => re.test(text));
}

// true = boleh muat ulang otomatis sekarang (dan catat waktunya).
export function claimChunkReload(storage, now = Date.now()) {
  try {
    const last = Number(storage?.getItem(CHUNK_RELOAD_KEY) || 0);
    if (Number.isFinite(last) && last > 0 && now - last < CHUNK_RELOAD_WINDOW_MS) return false;
    storage?.setItem(CHUNK_RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}
