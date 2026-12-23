/* SAK Productivity Command OS V3 — 8-hour execution system */
(() => {
  'use strict';

  const VERSION = '3.0';
  const LS_KEY = 'sak-state-v3';
  const OLD_KEY = 'sak-state-v2';
  const LEGACY_KEY = 'sak-tasks-v1';
  const DIVISIONS = [
    {k:'ai-research',label:'AI Research & Knowledge'},
    {k:'linkedin',label:'LinkedIn Growth & Branding'},
    {k:'teaching',label:'Teaching & Education'},
    {k:'business',label:'Techno Zone Business'},
    {k:'development',label:'Software & Digital Products'},
    {k:'admin',label:'Personal Administration'}
  ];
  const SYSTEMS = {browser:'Browser OS',ai:'AI Tools OS',pc:'Windows PC OS',mobile:'Mobile App OS'};
  const DB_NAME = 'sak-tasks-db';
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  const KINDS = [
    { k: 'dms', label: 'DMs sent', step: [1, 5] },
    { k: 'replies', label: 'Replies', step: [1] },
    { k: 'calls', label: 'Calls held', step: [1] },
    { k: 'meetings', label: 'Second meetings', step: [1] },
  ];

  const DEFAULTS = () => ({
    tasks: [],
    scores: {},
    targets: { dms: 20, replies: 6, calls: 2, meetings: 1 },
    settings: { morning: '08:30', evening: '18:00', focusMin: 50, breakMin: 10 },
    reviews: {},
    fired: {},
    timer: null,
    focusLog: {},
    divisionFocusLog: {},
    dailyTargetMin: 480,
  });

  let S = load();
  let view = 'today';
  let filter = 'open';
  let pickerOpen = false;
  let deferredInstall = null;

  /* ---------- storage ---------- */
  function load() {
    const s = DEFAULTS();
    try {
      const raw = localStorage.getItem(LS_KEY) || localStorage.getItem(OLD_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        Object.assign(s, p);
        s.targets = Object.assign(DEFAULTS().targets, p.targets);
        s.settings = Object.assign(DEFAULTS().settings, p.settings);
      } else {
        const old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
        if (Array.isArray(old)) s.tasks = old; // migrate v1 tasks
      }
    } catch {}
    return s;
  }
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch {}
    idbPut('state', S);
  }
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbPut(key, val) {
    try { const db = await openDB(); db.transaction('kv', 'readwrite').objectStore('kv').put(val, key); } catch {}
  }
  async function idbGet(key) {
    try {
      const db = await openDB();
      return await new Promise((res) => {
        const r = db.transaction('kv').objectStore('kv').get(key);
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(undefined);
      });
    } catch { return undefined; }
  }
  // The service worker may have fired reminders while the app was closed; merge those flags.
  async function syncFromSW() {
    const st = await idbGet('state');
    if (!st) return;
    let changed = false;
    if (st.fired) for (const k of Object.keys(st.fired)) if (!S.fired[k]) { S.fired[k] = 1; changed = true; }
    if (Array.isArray(st.tasks)) {
      for (const o of st.tasks) {
        const t = S.tasks.find((x) => x.id === o.id);
        if (t && o.notified && !t.notified) { t.notified = true; changed = true; }
      }
    }
    if (S.timer && st.timer && st.timer.end === S.timer.end && st.timer.notified && !S.timer.notified) {
      S.timer.notified = true; changed = true;
    }
    if (changed) save();
  }

  /* ---------- helpers ---------- */
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function fmtDue(ts) {
    const d = new Date(ts), now = new Date();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return 'Today ' + time;
    if (d.toDateString() === addDays(now, 1).toDateString()) return 'Tomorrow ' + time;
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + time;
  }
  function nextOccurrence(ts, repeat) {
    const d = new Date(ts);
    do {
      d.setDate(d.getDate() + (repeat === 'weekly' ? 7 : 1));
      if (repeat === 'weekdays') while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    } while (d.getTime() <= Date.now());
    return d.getTime();
  }
  const mmss = (sec) => pad(Math.floor(sec / 60)) + ':' + pad(sec % 60);
  const topToday = () => S.tasks.filter((t) => t.top === dayKey());
  const todayScore = () => Object.assign({ dms: 0, replies: 0, calls: 0, meetings: 0 }, S.scores[dayKey()]);

  /* ---------- tasks ---------- */
  function addTask(title, dueStr, repeat, top, meta = {}) {
    const due = dueStr ? new Date(dueStr).getTime() : null;
    const t = {
      id: uid(), title: title.trim(), done: false, created: Date.now(),
      due: due && !isNaN(due) ? due : null, repeat: due ? repeat : 'none',
      notified: false, top: top || null, focusMin: 0,
      division: meta.division || 'admin', system: meta.system || 'mobile',
      estimateMin: Number(meta.estimateMin) || 50, priority: meta.priority || 'medium',
    };
    S.tasks.push(t);
    save();
    return t;
  }
  function toggleDone(id) {
    const t = S.tasks.find((x) => x.id === id);
    if (!t) return;
    if (!t.done && t.repeat && t.repeat !== 'none' && t.due) {
      t.due = nextOccurrence(t.due, t.repeat);
      t.notified = false;
      t.top = null;
      toast('Rolled to next ' + t.repeat + ' reminder');
    } else {
      t.done = !t.done;
    }
    save(); renderAll();
  }
  function removeTask(id) {
    if (S.timer && S.timer.taskId === id) stopTimer(true);
    S.tasks = S.tasks.filter((x) => x.id !== id);
    save(); renderAll();
  }
  function toggleTop(id) {
    const t = S.tasks.find((x) => x.id === id);
    if (!t) return;
    if (t.top === dayKey()) { t.top = null; }
    else {
      if (topToday().length >= 3) { toast('Top 3 is full. Remove one first.'); return; }
      t.top = dayKey();
    }
    save(); renderAll();
  }

  /* ---------- timer ---------- */
  function startTimer(taskId, mode) {
    const mins = mode === 'break' ? S.settings.breakMin : S.settings.focusMin;
    const total = Math.max(1, Number(mins) || 1) * 60;
    S.timer = { taskId: taskId || null, mode, total, end: Date.now() + total * 1000, notified: false };
    save(); tick(); renderAll();
  }
  function stopTimer(silent) {
    const t = S.timer;
    if (!t) return;
    if (t.mode === 'focus') {
      const elapsedMin = Math.floor((t.total - Math.max(0, (t.end - Date.now()) / 1000)) / 60);
      if (elapsedMin >= 1) logFocus(t.taskId, elapsedMin);
    }
    S.timer = null;
    save(); renderAll();
    if (!silent) toast('Timer stopped');
  }
  function logFocus(taskId, mins) {
    const k = dayKey();
    S.focusLog[k] = (S.focusLog[k] || 0) + mins;
    const task = S.tasks.find((x) => x.id === taskId);
    if (task) {
      task.focusMin = (task.focusMin || 0) + mins;
      const division = task.division || 'admin';
      S.divisionFocusLog[k] = S.divisionFocusLog[k] || {};
      S.divisionFocusLog[k][division] = (S.divisionFocusLog[k][division] || 0) + mins;
    }
  }
  function finishTimer() {
    const t = S.timer;
    if (!t) return;
    if (t.mode === 'focus') {
      logFocus(t.taskId, Math.round(t.total / 60));
      if (!t.notified) notify('Focus block done', 'Take a ' + S.settings.breakMin + ' min break.', 'timer');
      startTimer(t.taskId, 'break');
    } else {
      if (!t.notified) notify('Break over', 'Ready for the next block?', 'timer');
      S.timer = null;
      save(); renderAll();
    }
  }
  function tick() {
    const t = S.timer;
    const mini = $('mini');
    if (!t) {
      $('timerTime').textContent = mmss(S.settings.focusMin * 60);
      $('timerTime').classList.remove('break');
      mini.classList.remove('show');
      return;
    }
    const left = Math.round((t.end - Date.now()) / 1000);
    if (left <= 0) { finishTimer(); return; }
    $('timerTime').textContent = mmss(left);
    $('timerTime').classList.toggle('break', t.mode === 'break');
    $('miniTime').textContent = mmss(left);
    $('miniWhat').textContent = t.mode === 'break' ? 'Break' : 'Focus';
    mini.classList.toggle('show', view !== 'today');
  }

  /* ---------- score ---------- */
  function bump(kind, delta) {
    const k = dayKey();
    const cur = Object.assign({ dms: 0, replies: 0, calls: 0, meetings: 0 }, S.scores[k]);
    cur[kind] = Math.max(0, cur[kind] + delta);
    S.scores[k] = cur;
    save(); renderScore(); renderToday();
    if (navigator.vibrate) navigator.vibrate(12);
    if (delta > 0 && cur[kind] === S.targets[kind]) toast('Target hit: ' + KINDS.find((x) => x.k === kind).label + ' 🎉');
  }
  function streak() {
    let n = 0;
    let d = new Date();
    const hit = (dt) => ((S.scores[dayKey(dt)] || {}).dms || 0) >= S.targets.dms;
    if (!hit(d)) d = addDays(d, -1); // today may still be in progress
    while (hit(d)) { n++; d = addDays(d, -1); }
    return n;
  }

  /* ---------- notifications ---------- */
  const notifState = () => ('Notification' in window ? Notification.permission : 'unsupported');

  function updateNotifUI() {
    const s = notifState(), btn = $('notifBtn'), help = $('notifHelp');
    help.classList.remove('show');
    if (s === 'granted') { btn.textContent = 'Alerts on ✓'; btn.disabled = true; }
    else if (s === 'denied') {
      btn.textContent = 'Alerts blocked';
      help.textContent = 'Notifications are blocked. On Android: long-press the app icon → App info → Notifications → allow.';
      help.classList.add('show');
    } else if (s === 'unsupported') btn.style.display = 'none';
    else btn.textContent = 'Enable alerts';
  }
  async function askPermission() {
    if (!('Notification' in window)) return;
    await Notification.requestPermission();
    updateNotifUI();
    if (Notification.permission === 'granted') {
      notify('Alerts are on', 'You will get reminders, prompts and timer alerts.', 'welcome');
      registerPeriodicSync();
    }
  }
  async function notify(title, body, tag, url) {
    if (notifState() !== 'granted') return;
    const opts = { body, tag, icon: 'icon-192.png', badge: 'icon-192.png', vibrate: [200, 100, 200], renotify: true, data: { url: url || './index.html' } };
    try { const reg = await navigator.serviceWorker.ready; await reg.showNotification(title, opts); }
    catch { try { new Notification(title, { body, tag, icon: 'icon-192.png' }); } catch {} }
  }
  async function registerPeriodicSync() {
    try {
      const reg = await navigator.serviceWorker.ready;
      if ('periodicSync' in reg) await reg.periodicSync.register('check-reminders', { minInterval: 15 * 60 * 1000 });
    } catch {}
  }

  // Due reminders + morning/evening prompts. Runs while the app is open.
  function checkDue() {
    const now = Date.now();
    let changed = false;
    for (const t of S.tasks) {
      if (t.done || !t.due || t.notified || t.due > now) continue;
      notify('⏰ ' + t.title, 'Due ' + fmtDue(t.due), 'task-' + t.id);
      t.notified = true; changed = true;
    }
    const nowD = new Date(), today = dayKey(nowD);
    for (const kind of ['morning', 'evening']) {
      const key = kind + '-' + today;
      if (S.fired[key]) continue;
      const [h, m] = String(S.settings[kind]).split(':').map(Number);
      const diff = nowD.getTime() - new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), h || 0, m || 0).getTime();
      if (diff < 0 || diff > 4 * 3600e3) continue;
      S.fired[key] = 1; changed = true;
      if (kind === 'morning') {
        if (topToday().length >= 3) continue;
        notify('🎯 Pick your Top 3', 'Decide the 3 must-win tasks for today.', 'morning', './index.html#today');
      } else {
        if (S.reviews[today]) continue;
        notify('🌙 2-minute review', 'What did you finish, what blocked you, what is tomorrow\'s Top 3?', 'evening', './index.html#review');
      }
    }
    const cutoff = dayKey(addDays(nowD, -10));
    for (const k of Object.keys(S.fired)) if (k.slice(-10) < cutoff) { delete S.fired[k]; changed = true; }
    if (changed) { save(); renderAll(); }
  }

  /* ---------- render ---------- */
  function setView(v) {
    view = v;
    for (const name of ['today', 'tasks', 'score', 'review']) $('v-' + name).hidden = name !== v;
    document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    try { history.replaceState(null, '', '#' + v); } catch {}
    renderAll(); tick();
    window.scrollTo(0, 0);
  }

  function taskRow(t, opts = {}) {
    const li = document.createElement('li');
    if (t.done) li.className = 'done';
    const chk = document.createElement('button');
    chk.className = 'chk'; chk.type = 'button';
    chk.setAttribute('aria-label', t.done ? 'Mark as not done' : 'Mark as done');
    chk.textContent = t.done ? '✓' : '';
    chk.onclick = () => toggleDone(t.id);

    const body = document.createElement('div');
    body.className = 'body';
    const title = document.createElement('div');
    title.className = 't'; title.textContent = t.title;
    body.appendChild(title);
    const bits = [];
    if (t.due) bits.push('⏰ ' + fmtDue(t.due) + (t.repeat && t.repeat !== 'none' ? ' · ' + t.repeat : ''));
    if (t.focusMin) bits.push('🎧 ' + t.focusMin + ' min');
    const div = DIVISIONS.find((x) => x.k === (t.division || 'admin'));
    bits.push((div ? div.label : 'Personal Administration') + ' · ' + (SYSTEMS[t.system] || 'Mobile App OS') + ' · ' + (t.estimateMin || 50) + 'm planned · ' + (t.priority || 'medium') + ' priority');
    if (bits.length) {
      const meta = document.createElement('div');
      meta.className = 'meta' + (!t.done && t.due && t.due < Date.now() ? ' late' : '');
      meta.textContent = bits.join('  ·  ');
      body.appendChild(meta);
    }

    const icons = document.createElement('div');
    icons.className = 'icons';
    const mk = (txt, label, fn, on) => {
      const b = document.createElement('button');
      b.className = 'ic' + (on ? ' on' : ''); b.type = 'button';
      b.setAttribute('aria-label', label); b.textContent = txt; b.onclick = fn;
      return b;
    };
    if (!t.done) {
      icons.appendChild(mk('▶', 'Start focus timer', () => { startTimer(t.id, 'focus'); setView('today'); }));
      icons.appendChild(mk('★', t.top === dayKey() ? 'Remove from Top 3' : 'Add to Top 3', () => toggleTop(t.id), t.top === dayKey()));
    }
    icons.appendChild(mk('×', 'Delete task', () => removeTask(t.id)));
    li.append(chk, body, icons);
    return li;
  }

  function renderToday() {
    $('today').textContent = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    const top = topToday();
    const ul = $('topList');
    ul.innerHTML = '';
    for (const t of top) ul.appendChild(taskRow(t));
    for (let i = top.length; i < 3; i++) {
      const li = document.createElement('li');
      li.className = 'slot';
      li.textContent = '+ Choose must-win #' + (i + 1);
      li.onclick = () => { pickerOpen = true; renderToday(); $('topTitle').focus(); };
      ul.appendChild(li);
    }
    const full = top.length >= 3;
    $('picker').hidden = !pickerOpen || full;
    if (pickerOpen && !full) {
      const pl = $('pickList');
      pl.innerHTML = '';
      const open = S.tasks.filter((t) => !t.done && t.top !== dayKey());
      $('pickHint').hidden = !open.length;
      for (const t of open.slice(0, 12)) {
        const li = document.createElement('li');
        li.className = 'slot';
        li.style.justifyContent = 'flex-start';
        li.textContent = '★ ' + t.title;
        li.onclick = () => toggleTop(t.id);
        pl.appendChild(li);
      }
    }

    const t = S.timer;
    const task = t && S.tasks.find((x) => x.id === t.taskId);
    $('timerWhat').textContent = t ? (t.mode === 'break' ? 'Break time. Step away.' : (task ? task.title : 'Focus block')) : 'Pick a task (▶) or just start';
    $('timerStart').hidden = !!t;
    $('timerStop').hidden = !t;
    $('timerStart').textContent = 'Start ' + S.settings.focusMin + ' min focus';
    const mins = S.focusLog[dayKey()] || 0;
    $('focusToday').textContent = mins ? 'Focused today: ' + mins + ' min' : 'No focus time logged yet today';

    const focused = S.focusLog[dayKey()] || 0;
    const pct8 = Math.min(100, Math.round(focused / (S.dailyTargetMin || 480) * 100));
    $('eightHourProgress').innerHTML = '<b>' + focused + ' / ' + (S.dailyTargetMin || 480) + ' min</b><span>' + pct8 + '%</span>';
    $('eightHourBar').style.width = pct8 + '%';
    const byDiv = S.divisionFocusLog[dayKey()] || {};
    $('divisionFocus').textContent = DIVISIONS.map((d) => d.label + ': ' + (byDiv[d.k] || 0) + 'm').join('  ·  ');
    const sc = todayScore();
    $('todayScore').innerHTML = KINDS.map((x) => {
      const pct = Math.min(100, Math.round((sc[x.k] / S.targets[x.k]) * 100));
      return '<div style="display:flex;justify-content:space-between;font-size:14px;margin:6px 0"><span>' + x.label +
        '</span><b>' + sc[x.k] + ' / ' + S.targets[x.k] + '</b></div><div class="bar"><i class="' + (pct >= 100 ? 'full' : '') + '" style="width:' + pct + '%"></i></div>';
    }).join('');
  }

  function renderTasks() {
    const list = $('list');
    list.innerHTML = '';
    const shown = S.tasks
      .filter((t) => filter === 'all' || (filter === 'done' ? t.done : !t.done))
      .sort((a, b) => (a.due || Infinity) - (b.due || Infinity) || a.created - b.created);
    if (!shown.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = filter === 'done' ? 'Nothing completed yet.' : 'No tasks here. Add one above.';
      list.appendChild(e);
    }
    for (const t of shown) list.appendChild(taskRow(t));
    const open = S.tasks.filter((t) => !t.done).length;
    $('count').textContent = open + ' open · ' + (S.tasks.length - open) + ' done';
  }

  function renderScore() {
    const sc = todayScore();
    const n = streak();
    $('streak').innerHTML = n ? '🔥 <strong>' + n + '-day streak</strong> of hitting your DM target' : 'Hit your DM target today to start a streak';
    const box = $('counters');
    box.innerHTML = '';
    for (const x of KINDS) {
      const pct = Math.min(100, Math.round((sc[x.k] / S.targets[x.k]) * 100));
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = '<div class="cnt"><div><div class="sub">' + x.label + '</div><div class="n">' + sc[x.k] +
        ' <small>/ ' + S.targets[x.k] + '</small></div></div><div class="cbtns"></div></div>' +
        '<div class="bar"><i class="' + (pct >= 100 ? 'full' : '') + '" style="width:' + pct + '%"></i></div>';
      const btns = card.querySelector('.cbtns');
      const mk = (txt, d, cls) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn' + (cls ? ' ' + cls : ''); b.textContent = txt;
        b.onclick = () => bump(x.k, d);
        return b;
      };
      btns.appendChild(mk('−1', -1));
      for (const s of x.step) btns.appendChild(mk('+' + s, s, 'primary'));
      box.appendChild(card);
    }
    const wk = $('week');
    wk.innerHTML = '';
    for (let i = 6; i >= 0; i--) {
      const d = addDays(new Date(), -i);
      const v = (S.scores[dayKey(d)] || {}).dms || 0;
      const pct = Math.min(100, Math.round((v / S.targets.dms) * 100));
      const col = document.createElement('div');
      col.innerHTML = '<span>' + v + '</span><b class="' + (pct >= 100 ? 'hit' : '') + '" style="height:' + Math.max(4, pct * 0.5) + 'px"></b><span>' + d.toLocaleDateString([], { weekday: 'narrow' }) + '</span>';
      wk.appendChild(col);
    }
  }

  function renderReview() {
    const today = dayKey();
    const sc = todayScore();
    $('reviewSummary').textContent = 'Today: ' + sc.dms + ' DMs · ' + sc.replies + ' replies · ' + sc.calls + ' calls · ' + sc.meetings + ' meetings · ' + (S.focusLog[today] || 0) + ' min focus';
    const r = S.reviews[today];
    if (r && document.activeElement && !['rDone', 'rBlock', 'n1', 'n2', 'n3'].includes(document.activeElement.id)) {
      $('rDone').value = r.done || '';
      $('rBlock').value = r.blocked || '';
    }
    const ul = $('pastReviews');
    ul.innerHTML = '';
    const keys = Object.keys(S.reviews).sort().reverse().slice(0, 7);
    if (!keys.length) {
      const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No reviews yet.'; ul.appendChild(e);
    }
    for (const k of keys) {
      const rv = S.reviews[k];
      const li = document.createElement('li');
      li.style.display = 'block';
      const h = document.createElement('div'); h.className = 'meta'; h.textContent = k;
      const a = document.createElement('div'); a.className = 't'; a.textContent = '✅ ' + (rv.done || '—');
      const b = document.createElement('div'); b.className = 'meta'; b.textContent = '🚧 ' + (rv.blocked || '—');
      li.append(h, a, b);
      ul.appendChild(li);
    }
    $('sMorning').value = S.settings.morning;
    $('sEvening').value = S.settings.evening;
    $('sFocus').value = S.settings.focusMin;
    $('sBreak').value = S.settings.breakMin;
    $('tDms').value = S.targets.dms;
    $('tReplies').value = S.targets.replies;
    $('tCalls').value = S.targets.calls;
    $('tMeetings').value = S.targets.meetings;
  }

  function renderAll() {
    if (view === 'today') renderToday();
    if (view === 'tasks') renderTasks();
    if (view === 'score') renderScore();
    if (view === 'review') renderReview();
  }

  /* ---------- wire up ---------- */
  function init() {
    $('ver').textContent = 'SAK Tasks v' + VERSION;

    document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.v)));
    document.querySelectorAll('.tab').forEach((el) => el.addEventListener('click', () => {
      filter = el.dataset.f;
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === el));
      renderTasks();
    }));

    $('addForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!$('title').value.trim()) return;
      addTask($('title').value, $('due').value, $('repeat').value, null, {
        division: $('division').value, system: $('system').value,
        estimateMin: $('estimate').value, priority: $('priority').value
      });
      $('title').value = ''; $('due').value = ''; $('repeat').value = 'none';
      $('estimate').value = 50; $('priority').value = 'medium';
      renderTasks(); $('title').focus();
    });
    $('topForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('topTitle').value.trim();
      if (!v) return;
      if (topToday().length >= 3) { toast('Top 3 is full.'); return; }
      addTask(v, '', 'none', dayKey());
      $('topTitle').value = '';
      renderToday();
    });

    $('timerStart').addEventListener('click', () => {
      const firstTop = topToday().find((t) => !t.done);
      startTimer(firstTop ? firstTop.id : null, 'focus');
    });
    $('timerStop').addEventListener('click', () => stopTimer(false));
    $('mini').addEventListener('click', () => setView('today'));

    $('reviewForm').addEventListener('submit', (e) => {
      e.preventDefault();
      S.reviews[dayKey()] = { done: $('rDone').value.trim(), blocked: $('rBlock').value.trim() };
      const tomorrow = dayKey(addDays(new Date(), 1));
      let added = 0;
      for (const id of ['n1', 'n2', 'n3']) {
        const v = $(id).value.trim();
        if (!v) continue;
        if (S.tasks.filter((t) => t.top === tomorrow).length >= 3) break;
        addTask(v, '', 'none', tomorrow);
        $(id).value = '';
        added++;
      }
      save(); renderReview();
      toast('Review saved' + (added ? ' · ' + added + ' task(s) set for tomorrow' : ''));
    });

    $('saveSettings').addEventListener('click', () => {
      const num = (id, min, max, fb) => { const n = parseInt($(id).value, 10); return isNaN(n) ? fb : Math.min(max, Math.max(min, n)); };
      S.settings.morning = $('sMorning').value || '08:30';
      S.settings.evening = $('sEvening').value || '18:00';
      S.settings.focusMin = num('sFocus', 5, 120, 50);
      S.settings.breakMin = num('sBreak', 1, 60, 10);
      S.targets.dms = num('tDms', 1, 999, 20);
      S.targets.replies = num('tReplies', 1, 999, 6);
      S.targets.calls = num('tCalls', 1, 999, 2);
      S.targets.meetings = num('tMeetings', 1, 999, 1);
      save(); renderReview(); toast('Settings saved');
    });

    $('exportBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'sak-tasks-backup-' + dayKey() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    $('importBtn').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const obj = JSON.parse(await f.text());
        if (!obj || !Array.isArray(obj.tasks)) throw new Error('bad');
        if (!confirm('Replace everything in this app with the backup?')) return;
        const next = DEFAULTS();
        Object.assign(next, obj);
        next.targets = Object.assign(DEFAULTS().targets, obj.targets);
        next.settings = Object.assign(DEFAULTS().settings, obj.settings);
        S = next; save(); renderAll(); toast('Backup restored');
      } catch { toast('That file is not a valid backup'); }
      e.target.value = '';
    });

    $('notifBtn').addEventListener('click', askPermission);
    $('installBtn').addEventListener('click', async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      $('installBanner').classList.remove('show');
    });
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('installBanner').classList.add('show'); });
    window.addEventListener('appinstalled', () => { $('installBanner').classList.remove('show'); deferredInstall = null; });

    document.addEventListener('visibilitychange', async () => {
      if (document.hidden) return;
      await syncFromSW();
      checkDue(); tick(); renderAll();
    });
    setInterval(tick, 500);
    setInterval(checkDue, 15000);

    updateNotifUI();
    const h = (location.hash || '').replace('#', '');
    view = ['today', 'tasks', 'score', 'review'].includes(h) ? h : 'today';
    save(); // migrates existing v2/v1 tasks and preserves device data in v3
    syncFromSW().then(() => { checkDue(); setView(view); });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').then(() => {
        if (notifState() === 'granted') registerPeriodicSync();
      }).catch(() => {});
    }
  }

  init();
})();
