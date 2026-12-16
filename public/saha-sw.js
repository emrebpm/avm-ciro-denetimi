/*
 * Denetçi saha formu (/saha) için service worker. Yalnız /saha kapsamındaki sayfayı ve uygulama
 * dosyalarını önbelleğe alır; kayıtlar IndexedDB kuyruğunda durur, gönderimi sayfa yapar.
 * Sayfa: önce ağ, ağ yoksa önbellek. Derlenmiş dosyalar (/_next/static): önce önbellek.
 */
const CACHE = "saha-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("saha-") && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/saha-icon") || url.pathname === "/saha.webmanifest") {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate" && (url.pathname === "/saha" || url.pathname.startsWith("/saha/"))) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Oturum düşmüşse giriş sayfasına yönlendirilen yanıtı önbelleğe yazma.
          if (res.ok && !res.redirected) caches.open(CACHE).then((c) => c.put("/saha", res.clone()));
          return res;
        })
        .catch(async () => (await caches.match("/saha")) || new Response("Çevrimdışı: saha formu bu cihazda henüz açılmadı.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })),
    );
  }
});
