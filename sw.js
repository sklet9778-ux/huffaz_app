/* سيرفس ووركر «حُفَّاظ المُتون» — يعمل دون اتصال بعد أول زيارة.
   قاعدة مهمة: قائمة التخزين المسبق تحتوي فقط ملفات ثابتة موجودة فعلًا في dist
   (لا خطوط ولا أيقونات بأسماء متغيرة). ملفات JS/CSS ذات البصمة تُخزَّن وقت التشغيل. */
const VERSION = 'huffaz-v2';
const STATIC_CACHE = `${VERSION}-static`;
const RUNTIME_CACHE = `${VERSION}-runtime`;

// مسارات نسبية لنطاق السيرفس ووركر (/huffaz_app/) — كلها ملفات حقيقية في public/
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './assets/index-BY9pRHLT.css',
  './assets/index-w8r8sFYa.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // التنقّل: الشبكة أولًا، وعند انقطاعها نرجع لنسخة index.html المخزنة
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(() =>
          caches
            .match('./index.html', { ignoreSearch: true })
            .then((cached) => cached || caches.match('./', { ignoreSearch: true })),
        ),
    );
    return;
  }

  // بقية الملفات (JS/CSS/أيقونات): المخزن أولًا ثم الشبكة مع التحديث في الخلفية
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});

