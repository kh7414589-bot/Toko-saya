const DAILY_TAG = 'tokomodern-daily-reminder';
const DAILY_TITLE = '💎 TOKO MODERN AFFILIATE';
const DAILY_BODY = 'CEK DAN LOGIN TOKO MODERN ANDA DAN LIHAT FITUR FITUR BARU YANG SUDAH DI TAMBAHKAN, BANGUN ASET ANDA DAN NIKMATI HASILNYA KE DEPANNYA';
const CACHE_NAME = 'tokomodern-sw-meta-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function getLastShownDate() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const res = await cache.match('/__daily_reminder_date');
    if (res) return await res.text();
  } catch (_) {}
  return '';
}

async function setLastShownDate(dateStr) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put('/__daily_reminder_date', new Response(dateStr));
  } catch (_) {}
}

function getTodayKeyWIB() {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

async function showDailyReminderIfDue(force = false) {
  const today = getTodayKeyWIB();
  const last = await getLastShownDate();
  if (!force && last === today) return;
  await setLastShownDate(today);
  await self.registration.showNotification(DAILY_TITLE, {
    body: DAILY_BODY,
    tag: DAILY_TAG + '-' + today,
    renotify: true,
    requireInteraction: true,
    vibrate: [250, 100, 250],
    data: { url: '/' }
  });
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === DAILY_TAG) {
    event.waitUntil(showDailyReminderIfDue(false));
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === DAILY_TAG) {
    event.waitUntil(showDailyReminderIfDue(false));
  }
});

self.addEventListener('push', (event) => {
  let title = DAILY_TITLE;
  let body = DAILY_BODY;
  try {
    if (event.data) {
      const d = event.data.json();
      if (d.title) title = d.title;
      if (d.body) body = d.body;
    }
  } catch (_) {}
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: DAILY_TAG + '-' + getTodayKeyWIB(),
      renotify: true,
      requireInteraction: true,
      vibrate: [250, 100, 250],
      data: { url: '/' }
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CHECK_DAILY_REMINDER') {
    event.waitUntil(showDailyReminderIfDue(Boolean(event.data.force)));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
