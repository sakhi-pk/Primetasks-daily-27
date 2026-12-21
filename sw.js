/* SAK Tasks service worker: offline cache + notification handling */
const CACHE = 'sak-tasks-v1';
const ASSETS = ['./', './index.html', './app.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
const DB_NAME = 'sak-tasks-db';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first for the app shell, falling back to network.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).catch(() => caches.match('./index.html')))
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./index.html');
    })
  );
});

/* ---- Background reminders (best effort) ----
   Chrome on Android can wake an installed PWA periodically.
   Timing is decided by Chrome, so treat this as a safety net. */
function readTasks() {
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onerror = () => resolve([]);
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction('kv').objectStore('kv').get('tasks');
      get.onsuccess = () => resolve(get.result || []);
      get.onerror = () => resolve([]);
    };
  });
}
function writeTasks(tasks) {
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onerror = () => resolve();
    req.onsuccess = () => {
      const tx = req.result.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(tasks, 'tasks');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    };
  });
}

async function checkReminders() {
  const tasks = await readTasks();
  const now = Date.now();
  let changed = false;
  for (const t of tasks) {
    if (t.done || !t.due || t.notified || t.due > now) continue;
    await self.registration.showNotification('⏰ ' + t.title, {
      body: 'Due now',
      tag: 'task-' + t.id,
      icon: 'icon-192.png',
      badge: 'icon-192.png',
      vibrate: [200, 100, 200],
      renotify: true,
      data: { url: './index.html' },
    });
    t.notified = true;
    changed = true;
  }
  if (changed) await writeTasks(tasks);
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'check-reminders') e.waitUntil(checkReminders());
});

// Lets a push message (if you add a server later) trigger the same check.
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch {}
  if (data.title) {
    e.waitUntil(self.registration.showNotification(data.title, {
      body: data.body || '', icon: 'icon-192.png', badge: 'icon-192.png', data: { url: './index.html' },
    }));
  } else {
    e.waitUntil(checkReminders());
  }
});
