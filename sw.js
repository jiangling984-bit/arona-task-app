/* アロナのタスク service worker
   版を上げると古いキャッシュを捨てて新しい版に切り替わります。
   アプリを更新したら CACHE_VERSION を上げてください。 */
const CACHE_VERSION = "v148";
// 全衣装アニメーション動画の保存先。アプリ版キャッシュと分けてあり、アプリ更新でも消えない。
// 動画ファイル自体を差し替える時は、この版番号とindex.html側のARONA_ANIM_CACHEを両方上げること。
const ANIM_CACHE = "arona-anim-v1";
const CACHE_NAME = "arona-task-" + CACHE_VERSION;
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./anim/parka-tank6.webp?v=146",
  "./anim/tshirt.webp?v=146",
  "./anim/tshirt-black.webp?v=146",
  "./anim/tshirt-black-shorter.webp?v=146",
  "./anim/shorts-tshirt-short-sleeve.webp?v=146",
  "./anim/shorts-tanktop.webp?v=146",
  "./anim/shorts-tanktop-black.webp?v=146"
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
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== ANIM_CACHE).map((k) => caches.delete(k))))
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
  // アニメーション動画: 端末に保存済みならキャッシュからRange応答する(公開停止中・オフラインでも再生できる)。
  // 未保存ならネットワークへ素通しし、アプリ側の先読みが全ファイルを保存する。
  // 保存もネットワークもだめな時は動画がエラーになり、アプリが静止画表示へフォールバックする。
  if (url.pathname.endsWith(".webm")) {
    event.respondWith((async () => {
      const cache = await caches.open(ANIM_CACHE);
      const cached = await cache.match(req, { ignoreSearch: true });
      if (!cached) return fetch(req);
      const range = req.headers.get("range");
      if (!range) return cached;
      const blob = await cached.blob();
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      if (!m || (m[1] === "" && m[2] === "")) return cached;
      let start, end;
      if (m[1] === "") { start = Math.max(0, blob.size - (+m[2] || 0)); end = blob.size - 1; }
      else { start = +m[1]; end = m[2] === "" ? blob.size - 1 : Math.min(+m[2], blob.size - 1); }
      if (start > end || start >= blob.size) {
        return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + blob.size } });
      }
      const part = blob.slice(start, end + 1);
      return new Response(part, {
        status: 206,
        headers: {
          "Content-Type": blob.type || "video/webm",
          "Content-Range": "bytes " + start + "-" + end + "/" + blob.size,
          "Accept-Ranges": "bytes",
          "Content-Length": String(part.size)
        }
      });
    })());
    return;
  }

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
