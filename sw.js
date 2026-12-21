/* سيرفس ووركر «حُفَّاظ المُتون» — يعمل دون اتصال بعد أول زيارة.
   قاعدة مهمة: قائمة التخزين المسبق تحتوي فقط ملفات ثابتة موجودة فعلًا في dist
   (لا خطوط ولا أيقونات بأسماء متغيرة). ملفات JS/CSS ذات البصمة تُخزَّن وقت التشغيل. */
const VERSION = 'huffaz-v11';
const STATIC_CACHE = `${VERSION}-static`;
const RUNTIME_CACHE = `${VERSION}-runtime`;

// مسارات نسبية لنطاق السيرفس ووركر (/huffaz_app/) — كلها ملفات حقيقية في public/
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './assets/index-BSDJuGaT.css',
  './assets/index-C-bcqe8U.js',
  './audio/bayt-01.txt',
  './audio/bayt-02.txt',
  './audio/bayt-03.txt',
  './audio/bayt-04.txt',
  './audio/bayt-05.txt',
  './audio/bayt-06.txt',
  './audio/bayt-07.txt',
  './audio/bayt-08.txt',
  './audio/bayt-09.txt',
  './audio/bayt-10.txt',
  './audio/bayt-11.txt',
  './audio/bayt-12.txt',
  './audio/bayt-13.txt',
  './audio/bayt-14.txt',
  './audio/bayt-15.txt',
  './audio/bayt-16.txt',
  './audio/bayt-17.txt',
  './audio/bayt-18.txt',
  './audio/bayt-19.txt',
  './audio/bayt-20.txt',
  './audio/bayt-21.txt',
  './audio/bayt-22.txt',
  './audio/bayt-23.txt',
  './audio/bayt-24.txt',
  './audio/bayt-25.txt',
  './audio/bayt-26.txt',
  './audio/bayt-27.txt',
  './audio/bayt-28.txt',
  './audio/bayt-29.txt',
  './audio/bayt-30.txt',
  './audio/bayt-31.txt',
  './audio/bayt-32.txt',
  './audio/bayt-33.txt',
  './audio/bayt-34.txt',
  './audio/bayt-35.txt',
  './audio/bayt-36.txt',
  './audio/bayt-37.txt',
  './audio/bayt-38.txt',
  './audio/bayt-39.txt',
  './audio/bayt-40.txt',
  './audio/bayt-41.txt',
  './audio/bayt-42.txt',
  './audio/bayt-43.txt',
  './audio/bayt-44.txt',
  './audio/bayt-45.txt',
  './audio/bayt-46.txt',
  './audio/bayt-47.txt',
  './audio/bayt-48.txt',
  './audio/bayt-49.txt',
  './audio/bayt-50.txt',
  './audio/bayt-51.txt',
  './audio/bayt-52.txt',
  './audio/bayt-53.txt',
  './audio/bayt-54.txt',
  './audio/bayt-55.txt',
  './audio/bayt-56.txt',
  './audio/bayt-57.txt',
  './audio/bayt-58.txt',
  './audio/bayt-59.txt',
  './audio/bayt-60.txt',
  './audio/bayt-61.txt',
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
            .filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE && key !== 'huffaz-reminders')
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
  if (url.pathname.endsWith('/version.json')) return; // ملف الإصدار دائماً من الشبكة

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


// ── التذكيرات ──────────────────────────────────────────────────────────────
// النقر على الإشعار يفتح التطبيق أو يركّز عليه إن كان مفتوحاً.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow('./');
    }),
  );
});

// Periodic Background Sync (إن دعمها المتصفح وثُبّت التطبيق): نفحص الإعدادات
// التي حفظتها الصفحة في الكاش، ونرسل المستحق فقط. المتصفح يقرر التوقيت الفعلي.
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== 'huffaz-reminders') return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open('huffaz-reminders');
      const res = await cache.match('reminder-settings.json');
      if (!res) return;
      const r = await res.json();
      const now = new Date();
      const mins = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
      const t = now.getHours() * 60 + now.getMinutes();
      const quiet = r.quietEnabled && (() => {
        const from = mins(r.quietFrom), to = mins(r.quietTo);
        if (from === to) return false;
        return from < to ? (t >= from && t < to) : (t >= from || t < to);
      })();
      if (quiet) return;
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      let changed = false;
      if (r.dailyEnabled && r.lastDailyFired !== day && t >= mins(r.dailyTime)) {
        await self.registration.showNotification('📖 حُفَّاظ المُتون — وقت الحفظ', {
          body: `واصل من المستوى ${r.currentLevel || 1} في تحفة الأطفال${r.streak ? `، سلسلتك ${r.streak} يوم 🔥 لا تقطعها` : ''}. بيتان فقط اليوم!`,
          tag: 'huffaz-daily', dir: 'rtl', lang: 'ar', icon: 'icons/icon.svg', badge: 'icons/icon.svg',
        });
        r.lastDailyFired = day; changed = true;
      }
      const pool = Array.isArray(r.pool) ? r.pool : [];
      const interval = Math.min(1440, Math.max(5, r.intervalMin || 60)) * 60000;
      if (r.adhkarEnabled && pool.length && (!r.lastAdhkarAt || now.getTime() - r.lastAdhkarAt >= interval)) {
        const d = pool[((r.adhkarIndex || 0) % pool.length + pool.length) % pool.length];
        await self.registration.showNotification(`📿 ${d.cat}`, {
          body: `${d.text}\n${d.virtue} (${d.source})`,
          tag: 'huffaz-dhikr', dir: 'rtl', lang: 'ar', icon: 'icons/icon.svg', badge: 'icons/icon.svg',
        });
        r.lastAdhkarAt = now.getTime(); r.adhkarIndex = (r.adhkarIndex || 0) + 1; changed = true;
      }
      if (changed) {
        await cache.put('reminder-settings.json', new Response(JSON.stringify(r),
          { headers: { 'Content-Type': 'application/json' } }));
      }
    } catch { /* لا تذكير هذه المرة */ }
  })());
});
