// Giúp app mở được khi mất mạng.
// Có mạng: luôn lấy file mới nhất từ GitHub và cất một bản vào iPad.
// Mất mạng (hoặc mạng quá chậm): dùng bản đã cất.
// Mỗi lần sửa app vẫn tăng số bản ở đây (và VERSION trong app.js) cho chắc.
const CACHE = 've-hien-trang-0.4.1';
const FILES = [
  './',
  './index.html',
  './app.css',
  './walls.js',
  './openings.js',
  './app.js',
  './manifest.webmanifest',
  './icon-180.png',
  './icon-512.png',
];
const NET_TIMEOUT = 4000; // ms: mạng chậm quá mức này thì dùng bản đã cất

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cất theo đường dẫn không kèm "?v=..." để lúc mất mạng vẫn tìm thấy
const keyOf = (url) => { const u = new URL(url); return u.origin + u.pathname; };

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([
        fetch(req.url, { cache: 'no-cache' }),   // hỏi GitHub xem file có mới không
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NET_TIMEOUT)),
      ]);
      if (res && res.ok) cache.put(keyOf(req.url), res.clone());
      return res;
    } catch (_) {
      const hit = (await cache.match(keyOf(req.url))) || (await cache.match(req, { ignoreSearch: true }));
      return hit || Response.error();
    }
  })());
});
