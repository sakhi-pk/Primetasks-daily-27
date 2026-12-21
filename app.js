/* SAK Tasks — offline to-do PWA with reminder notifications */
(() => {
  'use strict';

  const LS_KEY = 'sak-tasks-v1';
  const DB_NAME = 'sak-tasks-db';
  const $ = (id) => document.getElementById(id);

  let tasks = load();
  let filter = 'open';
  let deferredInstall = null;

  /* ---------- storage ---------- */
  function load() {
    try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch { return []; }
  }
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(tasks)); } catch {}
    mirrorToIDB();
  }

  // Mirror reminders to IndexedDB so the service worker can read them.
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function mirrorToIDB() {
    try {
      const db = await openDB();
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(tasks, 'tasks');
    } catch {}
  }

  /* ---------- helpers ---------- */
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');

  function fmtDue(ts) {
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (sameDay) return 'Today ' + time;
    if (d.toDateString() === tomorrow.toDateString()) return 'Tomorrow ' + time;
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + time;
  }

  function nextOccurrence(ts, repeat) {
    const d = new Date(ts);
    const now = Date.now();
    do {
      if (repeat === 'weekly') d.setDate(d.getDate() + 7);
      else d.setDate(d.getDate() + 1);
      if (repeat === 'weekdays') {
        while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
      }
    } while (d.getTime() <= now);
    return d.getTime();
  }

  /* ---------- render ---------- */
  function render() {
    const list = $('list');
    list.innerHTML = '';
    const shown = tasks
      .filter((t) => filter === 'all' || (filter === 'done' ? t.done : !t.done))
      .sort((a, b) => (a.due || Infinity) - (b.due || Infinity) || a.created - b.created);

    if (!shown.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = filter === 'done' ? 'Nothing completed yet.' : 'No tasks here. Add one above.';
      list.appendChild(e);
    }

    for (const t of shown) {
      const li = document.createElement('li');
      if (t.done) li.className = 'done';

      const chk = document.createElement('button');
      chk.className = 'chk';
      chk.type = 'button';
      chk.setAttribute('aria-label', t.done ? 'Mark as not done' : 'Mark as done');
      chk.textContent = t.done ? '✓' : '';
      chk.onclick = () => toggle(t.id);

      const body = document.createElement('div');
      body.className = 'body';
      const title = document.createElement('div');
      title.className = 't';
      title.textContent = t.title;
      body.appendChild(title);

      if (t.due) {
        const meta = document.createElement('div');
        meta.className = 'meta' + (!t.done && t.due < Date.now() ? ' late' : '');
        const rep = t.repeat && t.repeat !== 'none' ? ' · repeats ' + t.repeat : '';
        meta.textContent = '⏰ ' + fmtDue(t.due) + rep;
        body.appendChild(meta);
      }

      const del = document.createElement('button');
      del.className = 'del';
      del.type = 'button';
      del.setAttribute('aria-label', 'Delete task');
      del.textContent = '×';
      del.onclick = () => remove(t.id);

      li.append(chk, body, del);
      list.appendChild(li);
    }

    const open = tasks.filter((t) => !t.done).length;
    $('count').textContent = open + ' open · ' + (tasks.length - open) + ' done';
  }

  /* ---------- actions ---------- */
  function add(title, dueStr, repeat) {
    const due = dueStr ? new Date(dueStr).getTime() : null;
    tasks.push({
      id: uid(), title: title.trim(), done: false, created: Date.now(),
      due: due && !isNaN(due) ? due : null,
      repeat: due ? repeat : 'none',
      notified: false,
    });
    save(); render();
  }
  function toggle(id) {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    // Completing a repeating task rolls it to the next occurrence instead of closing it.
    if (!t.done && t.repeat && t.repeat !== 'none' && t.due) {
      t.due = nextOccurrence(t.due, t.repeat);
      t.notified = false;
    } else {
      t.done = !t.done;
    }
    save(); render();
  }
  function remove(id) {
    tasks = tasks.filter((x) => x.id !== id);
    save(); render();
  }

  /* ---------- notifications ---------- */
  function notifState() {
    return 'Notification' in window ? Notification.permission : 'unsupported';
  }

  function updateNotifUI() {
    const s = notifState();
    const btn = $('notifBtn');
    const help = $('notifHelp');
    help.classList.remove('show');
    if (s === 'granted') {
      btn.textContent = 'Alerts on ✓';
      btn.disabled = true;
    } else if (s === 'denied') {
      btn.textContent = 'Alerts blocked';
      help.textContent = 'Notifications are blocked. On Android: long-press the app icon → App info → Notifications → allow.';
      help.classList.add('show');
    } else if (s === 'unsupported') {
      btn.style.display = 'none';
    } else {
      btn.textContent = 'Enable alerts';
    }
  }

  async function askPermission() {
    if (!('Notification' in window)) return;
    await Notification.requestPermission();
    updateNotifUI();
    if (Notification.permission === 'granted') {
      showNotification('Alerts are on', 'You will be reminded when a task is due.', 'welcome');
      registerPeriodicSync();
    }
  }

  async function showNotification(title, body, tag) {
    if (notifState() !== 'granted') return;
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, {
        body, tag, icon: 'icon-192.png', badge: 'icon-192.png',
        vibrate: [200, 100, 200], renotify: true,
        data: { url: './index.html' },
      });
    } catch {
      try { new Notification(title, { body, tag, icon: 'icon-192.png' }); } catch {}
    }
  }

  // Fires reminders that came due while the app is open (or just reopened).
  function checkDue() {
    const now = Date.now();
    let changed = false;
    for (const t of tasks) {
      if (t.done || !t.due || t.notified || t.due > now) continue;
      showNotification('⏰ ' + t.title, 'Due ' + fmtDue(t.due), 'task-' + t.id);
      t.notified = true;
      changed = true;
    }
    if (changed) { save(); render(); }
  }

  async function registerPeriodicSync() {
    try {
      const reg = await navigator.serviceWorker.ready;
      if ('periodicSync' in reg) {
        await reg.periodicSync.register('check-reminders', { minInterval: 15 * 60 * 1000 });
      }
    } catch {}
  }

  /* ---------- install ---------- */
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    $('installBanner').classList.add('show');
  });
  window.addEventListener('appinstalled', () => {
    $('installBanner').classList.remove('show');
    deferredInstall = null;
  });

  /* ---------- wire up ---------- */
  function init() {
    $('today').textContent = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });

    $('addForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = $('title').value;
      if (!title.trim()) return;
      add(title, $('due').value, $('repeat').value);
      $('title').value = '';
      $('due').value = '';
      $('repeat').value = 'none';
      $('title').focus();
    });

    document.querySelectorAll('.tab').forEach((el) => {
      el.addEventListener('click', () => {
        filter = el.dataset.f;
        document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === el));
        render();
      });
    });

    $('notifBtn').addEventListener('click', askPermission);
    $('installBtn').addEventListener('click', async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      $('installBanner').classList.remove('show');
    });

    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDue(); });
    setInterval(checkDue, 15000);

    updateNotifUI();
    render();
    mirrorToIDB();
    checkDue();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').then(() => {
        if (notifState() === 'granted') registerPeriodicSync();
      }).catch(() => {});
    }
  }

  init();
})();
