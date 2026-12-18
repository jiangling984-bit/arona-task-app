/* アロナのタスク service worker
   版を上げると古いキャッシュを捨てて新しい版に切り替わります。
   アプリを更新したら CACHE_VERSION を上げてください。 */
const CACHE_VERSION = "v138";
const CACHE_NAME = "arona-task-" + CACHE_VERSION;
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

// 怒り通知をタップしたらアプリを開く（開いていれば前面へ）
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "./";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // 外部API（ブクログ・openBD等）はキャッシュせず素通し
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    // ページ本体は新しい版を優先し、オフライン時はキャッシュで開く
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => {
          if (!res.ok) {
            // 公開を閉じている時（404等）は保存済みの版で開く
            return caches.match("./index.html", { ignoreSearch: true }).then((cached) => cached || res);
          }
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html", { ignoreSearch: true }))
    );
    return;
  }

  // アイコン等の静的ファイルはキャッシュ優先＋裏で更新
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
