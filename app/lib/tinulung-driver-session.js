// Pemulihan sesi driver (12 Des 2026): sumber kebenaran sesi adalah
// cookie server (GET /auth/me -> user.driver_id + driver_code);
// cache localStorage 'tinulung-driver' hanya tampilan supaya halaman
// tampil seketika tanpa kedip. Keputusan murni di sini supaya bisa
// diuji node; halaman dashboard/dokumen yang menjalankan efeknya
// (tulis/hapus cache, arahkan ke /masuk).
//
// Keadaan:
//  - "ready"   ada driver (dari server, atau cache saat server
//              tidak terjangkau — jangan mengusir driver sah hanya
//              karena jaringan/server sesaat gagal).
//  - "none"    benar-benar tidak ada sesi driver: server menjawab
//              401, atau sesi ada tapi bukan driver (tanpa
//              driver_id). Halaman mengarahkan ke /masuk — BUKAN
//              form ketik ID manual (jalur lama, sudah dihapus).
//  - "unknown" server tidak terjangkau (jaringan/5xx) dan cache
//              kosong: tampilkan coba lagi, jangan simpulkan tamu.
export function driverSessionFromServerUser(user, cache = null) {
  if (!user?.driver_id) return null;
  return {
    id: user.driver_id,
    name: user.name || cache?.name || null,
    phone: user.phone || cache?.phone || null,
    driver_code: user.driver_code || cache?.driver_code || null,
  };
}

export function resolveDriverSession({ cache = null, serverUser = null, serverStatus = null } = {}) {
  const fromServer = driverSessionFromServerUser(serverUser, cache);
  if (fromServer) {
    const changed =
      !cache?.id ||
      cache.id !== fromServer.id ||
      (fromServer.driver_code && cache.driver_code !== fromServer.driver_code) ||
      (fromServer.name && cache.name !== fromServer.name);
    return { state: "ready", driver: fromServer, writeCache: changed ? fromServer : null, clearCache: false };
  }
  // Sesi server ada tapi bukan driver, atau 401 tegas: tidak ada
  // sesi driver. Cache lama (driver lain/sesi berakhir) dibersihkan.
  if (serverUser || serverStatus === 401) {
    return { state: "none", driver: null, writeCache: null, clearCache: Boolean(cache?.id) };
  }
  // Server tidak terjangkau: cache sah dipakai apa adanya.
  if (cache?.id) {
    return { state: "ready", driver: cache, writeCache: null, clearCache: false };
  }
  return { state: "unknown", driver: null, writeCache: null, clearCache: false };
}
