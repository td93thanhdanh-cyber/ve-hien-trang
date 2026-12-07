// Lưu sẵn các file của app trong iPad để mở được khi mất mạng.
// Mỗi lần sửa app, tăng số bản ở đây (và VERSION trong js/app.js) để iPad tải bản mới.
const CACHE = 've-hien-trang-0.3.0';
const FILES = [
  './',
  './index.html',
  './app.css',
  './walls.js',
  './app.js',
  './manifest.webmanifest',
  './icon-180.png',
  './icon-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' = luôn tải bản mới từ mạng, không lấy bản cũ trình duyệt còn giữ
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

// Lấy từ bộ nhớ máy trước; không có thì mới lên mạng
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request))
  );
});
