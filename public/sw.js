// Service worker Tinulung — HANYA untuk notifikasi push tawaran order
// driver. Sengaja TIDAK ada handler `fetch` / cache offline: aplikasi
// tetap dimuat dari jaringan seperti biasa; SW ini tidak mengubah
// pemuatan halaman apa pun.
//   push              -> tampilkan notifikasi (judul + isi dari server,
//                        sudah terenkripsi end-to-end; push service
//                        hanya melihat ciphertext).
//   notificationclick -> fokuskan tab dashboard driver bila sudah
//                        terbuka, atau buka /driver/dashboard.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = data.title || "Tinulung — Tawaran order baru";
  const body = data.body || "Ada tawaran order baru untukmu. Buka dashboard driver.";
  const url = data.url || "/driver/dashboard";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/tinulung-icon-192.png",
      badge: "/tinulung-icon-192.png",
      tag: data.order_id ? `tinulung-offer-${data.order_id}` : "tinulung-offer",
      renotify: true,
      requireInteraction: true,
      data: { url, orderId: data.order_id || null },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/driver/dashboard";
  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of allClients) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.pathname.startsWith("/driver/dashboard")) {
            await client.focus();
            return;
          }
        } catch {
          /* abaikan URL yang tidak bisa diparse */
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
