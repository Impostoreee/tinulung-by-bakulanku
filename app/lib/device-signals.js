// Sinyal perangkat klien untuk anti fake-order: device id persisten
// (localStorage UUID) + fingerprint ringan (hash userAgent/platform/
// layar/bahasa/timezone). Tanpa library eksternal, tanpa canvas.
const KEY = "tinulung-device-id";

function hashString(input) {
  // FNV-1a 64-bit (dua jalur 32-bit) -> hex 16 karakter.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

export function getDeviceSignals() {
  if (typeof window === "undefined") return {};
  try {
    let deviceId = window.localStorage.getItem(KEY);
    if (!deviceId) {
      deviceId =
        window.crypto?.randomUUID?.() ||
        "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
          const r = (Math.random() * 16) | 0;
          return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16);
        });
      window.localStorage.setItem(KEY, deviceId);
    }
    const fingerprint = hashString(
      [
        navigator.userAgent,
        navigator.platform || "",
        `${window.screen?.width || 0}x${window.screen?.height || 0}`,
        navigator.language || "",
        Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      ].join("|"),
    );
    return { device_id: deviceId, device_fingerprint: fingerprint };
  } catch {
    return {};
  }
}
