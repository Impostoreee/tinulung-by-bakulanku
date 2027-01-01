// Logika tombol "Pasang aplikasi" PWA customer Tinulung
// (Diioskyy 1 Jan 2027). Murni + penangkap event global:
// beforeinstallprompt ditangkap sedini mungkin di shell customer
// supaya event tidak hilang sebelum tombol di Beranda/Profil tampil.

export const INSTALL_DISMISS_KEY = "tinulung-install-dismissed-at";
export const INSTALL_DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

export function isStandaloneDisplay({ displayModeStandalone = false, navigatorStandalone = false } = {}) {
  return Boolean(displayModeStandalone || navigatorStandalone);
}

export function isIosDevice({ userAgent = "", platform = "", maxTouchPoints = 0 } = {}) {
  if (/iPad|iPhone|iPod/i.test(userAgent)) return true;
  // iPadOS modern menyamar sebagai Mac dengan sentuhan.
  return platform === "MacIntel" && maxTouchPoints > 1;
}

export function dismissalActive(dismissedAt, now = Date.now()) {
  const at = Number(dismissedAt);
  if (!Number.isFinite(at) || at <= 0) return false;
  return now - at < INSTALL_DISMISS_COOLDOWN_MS;
}

// Keputusan tampil tombol:
// - sudah terpasang/standalone -> sembunyi selalu.
// - manual (Profil): tampil bila ada prompt asli atau iOS,
//   tanpa peduli jeda penolakan kartu Beranda.
// - kartu Beranda: sama, tetapi hormati jeda 14 hari sesudah
//   ditutup/ditolak supaya tidak nagging.
// - browser lain tanpa prompt dan bukan iOS -> sembunyi
//   (tidak ada tombol mati).
export function shouldShowInstall({ standalone = false, hasPrompt = false, ios = false, dismissedAt = null, now = Date.now(), manual = false } = {}) {
  if (standalone) return false;
  if (!hasPrompt && !ios) return false;
  if (!manual && dismissalActive(dismissedAt, now)) return false;
  return true;
}

let deferredPrompt = null;
let installed = false;
let captureStarted = false;
const listeners = new Set();

function notify() {
  for (const fn of listeners) {
    try { fn(); } catch { /* pendengar rusak tidak boleh menjatuhkan shell */ }
  }
}

export function getInstallState() {
  return { hasPrompt: Boolean(deferredPrompt), installed };
}

export function subscribeInstallState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Dipanggil sekali dari shell customer. Mendaftarkan service
// worker customer (/sw.js, fetch pass-through tanpa cache) supaya
// syarat installability Chrome terpenuhi, dan menangkap
// beforeinstallprompt/appinstalled secara global.
export function initPwaInstallCapture() {
  if (typeof window === "undefined" || captureStarted) return;
  captureStarted = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferredPrompt = null;
    notify();
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* SW gagal (mis. dev tanpa HTTPS): tombol iOS tetap jalan,
         prompt Chrome memang tidak akan datang. */
    });
  }
}

// Memanggil prompt asli Chrome. Mengembalikan "accepted",
// "dismissed", atau null bila tidak ada prompt tersimpan.
export async function promptInstall() {
  if (!deferredPrompt) return null;
  const event = deferredPrompt;
  deferredPrompt = null;
  notify();
  try {
    await event.prompt();
    const choice = await event.userChoice;
    return choice && choice.outcome === "accepted" ? "accepted" : "dismissed";
  } catch {
    return "dismissed";
  }
}

export function readDismissedAt(storage) {
  try {
    const raw = (storage || window.localStorage).getItem(INSTALL_DISMISS_KEY);
    const at = Number(raw);
    return Number.isFinite(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}

export function rememberDismissal(storage, now = Date.now()) {
  try {
    (storage || window.localStorage).setItem(INSTALL_DISMISS_KEY, String(now));
  } catch { /* localStorage penuh/diblokir: tombol tetap bisa ditutup sesi ini */ }
}
