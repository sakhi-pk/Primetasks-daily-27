/* SAK Tasks v2 service worker: offline cache, updates, notifications, background checks */
const CACHE = 'sak-productivity-os-v3';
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

// Network-first so new versions pushed to GitHub Pages arrive on the next open; cache is the offline fallback.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match('./index.html')))
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || './index.html';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          return c.focus().then((w) => (w && 'navigate' in w ? w.navigate(target).catch(() => w) : w));
        }
      }
      return self.clients.openWindow(target);
    })
  );
});

/* ---- Background checks (best effort; Chrome decides when this runs) ---- */
function dbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function readState() {
  try {
    const db = await dbOpen();
    return await new Promise((res) => {
      const r = db.transaction('kv').objectStore('kv').get('state');
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => res(null);
    });
  } catch { return null; }
}
async function writeState(s) {
  try {
    const db = await dbOpen();
    await new Promise((res) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(s, 'state');
      tx.oncomplete = res; tx.onerror = res;
    });
  } catch {}
}

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

function show(title, body, tag, url) {
  return self.registration.showNotification(title, {
    body, tag, icon: 'icon-192.png', badge: 'icon-192.png',
    vibrate: [200, 100, 200], renotify: true, data: { url: url || './index.html' },
  });
}

async function checkReminders() {
  const S = await readState();
  if (!S) return;
  const now = new Date();
  const today = dayKey(now);
  let changed = false;
  S.fired = S.fired || {};

  for (const t of S.tasks || []) {
    if (t.done || !t.due || t.notified || t.due > now.getTime()) continue;
    await show('⏰ ' + t.title, 'Due now', 'task-' + t.id);
    t.notified = true; changed = true;
  }

  const timer = S.timer;
  if (timer && !timer.notified && timer.end <= now.getTime()) {
    await show(timer.mode === 'break' ? 'Break over' : 'Focus block done',
      timer.mode === 'break' ? 'Ready for the next block?' : 'Take a break.', 'timer');
    timer.notified = true; changed = true;
  }

  const st = S.settings || {};
  for (const kind of ['morning', 'evening']) {
    const key = kind + '-' + today;
    if (S.fired[key]) continue;
    const [h, m] = String(st[kind] || (kind === 'morning' ? '08:30' : '18:00')).split(':').map(Number);
    const diff = now.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 0, m || 0).getTime();
    if (diff < 0 || diff > 4 * 3600e3) continue;
    S.fired[key] = 1; changed = true;
    if (kind === 'morning') {
      const n = (S.tasks || []).filter((t) => t.top === today).length;
      if (n < 3) await show('🎯 Pick your Top 3', 'Decide the 3 must-win tasks for today.', 'morning', './index.html#today');
    } else if (!(S.reviews || {})[today]) {
      await show('🌙 2-minute review', 'What did you finish, what blocked you, and tomorrow\'s Top 3?', 'evening', './index.html#review');
    }
  }
  if (changed) await writeState(S);
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'check-reminders') e.waitUntil(checkReminders());
});

// If you add a push server later, a message with a title shows directly; an empty push runs the check.
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch {}
  if (data.title) e.waitUntil(show(data.title, data.body || '', data.tag, data.url));
  else e.waitUntil(checkReminders());
});
