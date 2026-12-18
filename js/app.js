/* ============================================================
   وَقْفَة — منطق التطبيق
   كل البيانات تُحفظ محليًا على جهازك فقط.
   ============================================================ */
'use strict';

(function () {
  /* ============================ أدوات ============================ */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const DIGITS = '٠١٢٣٤٥٦٧٨٩';
  const arNum = n => {
    let western = false;
    try { western = !!(state && state.settings && state.settings.digits === 'western'); } catch (e) { western = false; }
    const s = String(n);
    return western ? s : s.replace(/\d/g, d => DIGITS[+d]);
  };
  const pct = p => arNum(Math.round(p * 100));
  const pad = n => String(n).padStart(2, '0');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (name, cls) => `<svg class="ico ${cls || ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const numPct = p => Math.round(clamp(Number(p) || 0, 0, 1) * 100) + '%';
  const timeLabel = t => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').slice(0, 5));
    const h = clamp(match ? Number(match[1]) : 5, 0, 23);
    const m = clamp(match ? Number(match[2]) : 0, 0, 59);
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return arNum(h12) + ':' + arNum(pad(m)) + ' ' + (h < 12 ? 'ص' : 'م');
  };
  function reminderTimeOptions(selected) {
    const list = [];
    for (let h = 0; h < 24; h++) for (const m of [0, 15, 30, 45]) list.push(pad(h) + ':' + pad(m));
    const raw = String(selected || '05:00').slice(0, 5);
    const s = /^\d{2}:\d{2}$/.test(raw) ? raw : '05:00';
    if (!list.includes(s)) { list.push(s); list.sort(); }
    return list.map(v => `<option value="${esc(v)}"${v === s ? ' selected' : ''}>${esc(timeLabel(v))}</option>`).join('');
  }
  // الاهتزاز قد يُحجب في بعض السياقات؛ نتجاهل الخطأ بهدوء
  const buzz = pattern => {
    if (!state.settings.haptics) return;
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* تجاهل */ }
  };
  let tapAudioCtx = null;
  const tapSound = () => {
    if (!state.settings.tapSound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      tapAudioCtx = tapAudioCtx || new AC();
      const ctx = tapAudioCtx;
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.08);
    } catch (e) { /* تجاهل */ }
  };

  const STORE_KEY = 'waqfa.state.v1';
  const LEVEL_LAST = LEVELS.length - 1;

  /* ---------- تواريخ ---------- */
  function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0); }
  function todayKey() { return keyOf(new Date()); }
  function addDays(key, n) { const d = parseKey(key); d.setDate(d.getDate() + n); return keyOf(d); }
  function diffDays(a, b) { return Math.round((parseKey(a) - parseKey(b)) / 86400000); }
  function weekdayIndex(d) { return (d.getDay() + 1) % 7; } // السبت = 0

  function hijriDate(d) {
    try {
      return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(d) + ' هـ';
    } catch (e) { return ''; }
  }
  function gregorianDate(d) {
    try { return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }).format(d); }
    catch (e) { return keyOf(d); }
  }
  function weekdayName(d) {
    try { return new Intl.DateTimeFormat('ar-EG', { weekday: 'long' }).format(d); }
    catch (e) { return ''; }
  }
  function dayOfYear(d) {
    const start = new Date(d.getFullYear(), 0, 0);
    return Math.floor((d - start) / 86400000);
  }

  /* ============================ الحالة ============================ */
  function defaultState() {
    return {
      v: 1,
      profile: { name: '', started: todayKey(), onboarded: false },
      level: 0,
      levelStartedAt: todayKey(),
      days: {},
      settings: {
        theme: 'dark',
        digits: 'arabic',
        notify: false,
        reminders: DEFAULT_REMINDERS.map(r => Object.assign({}, r)),
        fired: {},
        valueOverride: null,
        snoozed: {},
        haptics: true,
        tapSound: false,
        fontScale: 1,
        dhikrProgress: {},
        customTasbih: null,
        celebrateModal: false,
        location: null,      // {lat, lng} اختياري لحساب المواقيت
        asrMadhab: 'shafi',  // shafi | hanafi
        pinHash: null        // قفل محلي اختياري
      },
      tasbih: { preset: 'subhan', count: 0, rounds: 0, totalToday: 0, totalAll: 0, lastDay: '', counts: {}, day: todayKey(), dayCounts: {} },
      quran: { page: 1, dayKey: todayKey(), dayStartPage: 1 },
      meta: { installDismissed: false, lastExport: null, lastExportAt: '', lastAutoBackup: '' },
      _undo: null,
      _journalQuery: ''
    };
  }

  let state = defaultState();
  let currentView = 'today';
  let deferredInstall = null;
  let storageBroken = false;

  function sanitizeReminders(list) {
    if (!Array.isArray(list)) return DEFAULT_REMINDERS.map(r => Object.assign({}, r));
    const out = list.filter(r => r && typeof r === 'object').map((r, i) => ({
      id: String(r.id || 'r' + i).replace(/[^\w-]/g, '').slice(0, 40) || 'r' + i,
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.time)) ? String(r.time) : '05:00',
      title: String(r.title || 'تذكير').slice(0, 60),
      body: String(r.body || '').slice(0, 160),
      enabled: r.enabled !== false
    }));
    return out.length ? out : DEFAULT_REMINDERS.map(r => Object.assign({}, r));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      const d = defaultState();
      state = Object.assign(d, p);
      state.profile = Object.assign(d.profile, p.profile || {});
      state.settings = Object.assign(d.settings, p.settings || {});
      state.settings.reminders = sanitizeReminders(state.settings.reminders);
      state.settings.fired = state.settings.fired && typeof state.settings.fired === 'object' ? state.settings.fired : {};
      state.days = p.days && typeof p.days === 'object' ? p.days : {};
      const fallbackTas = d.tasbih;
      state.tasbih = Object.assign(fallbackTas, p.tasbih || {});
      state.tasbih.counts = state.tasbih.counts && typeof state.tasbih.counts === 'object' ? state.tasbih.counts : {};
      state.tasbih.dayCounts = state.tasbih.dayCounts && typeof state.tasbih.dayCounts === 'object' ? state.tasbih.dayCounts : {};
      if (state.tasbih.day !== todayKey()) { state.tasbih.day = todayKey(); state.tasbih.dayCounts = {}; state.tasbih.totalToday = 0; }
      state.quran = Object.assign({}, d.quran, p.quran && typeof p.quran === 'object' ? p.quran : {});
      state.quran.page = clamp(Math.round(Number(state.quran.page) || 1), 1, 604);
      state.quran.dayStartPage = clamp(Math.round(Number(state.quran.dayStartPage) || state.quran.page), 1, 604);
      if (state.quran.dayKey !== todayKey()) { state.quran.dayKey = todayKey(); state.quran.dayStartPage = state.quran.page; }
      if (state.settings.digits !== 'western' && state.settings.digits !== 'arabic') state.settings.digits = 'arabic';
      if (state.settings.asrMadhab !== 'hanafi') state.settings.asrMadhab = 'shafi';
      if (state.settings.pinHash && typeof state.settings.pinHash !== 'string') state.settings.pinHash = null;
      if (!state.settings.dhikrProgress || typeof state.settings.dhikrProgress !== 'object') state.settings.dhikrProgress = {};
      if (!state.settings.snoozed || typeof state.settings.snoozed !== 'object') state.settings.snoozed = {};
      const loc = state.settings.location;
      state.settings.location = loc && isFinite(Number(loc.lat)) && isFinite(Number(loc.lng)) && Math.abs(Number(loc.lat)) <= 90 && Math.abs(Number(loc.lng)) <= 180
        ? { lat: Number(loc.lat), lng: Number(loc.lng) } : null;
      state.level = clamp(Number(state.level) || 0, 0, LEVEL_LAST);
      state.meta = Object.assign(d.meta, p.meta || {});
      if (!state.meta.lastAutoBackup) state.meta.lastAutoBackup = '';
      if (state.meta.lastExport && isNaN(parseKey(state.meta.lastExport))) state.meta.lastExport = null;
      if (state.meta.lastExportAt && isNaN(Date.parse(state.meta.lastExportAt))) state.meta.lastExportAt = '';
      if (!state.profile.started || isNaN(parseKey(state.profile.started))) state.profile.started = todayKey();
      if (!state.levelStartedAt || isNaN(parseKey(state.levelStartedAt))) state.levelStartedAt = state.profile.started;
    } catch (e) {
      console.warn('تعذّر تحميل البيانات', e);
    }
  }

  const BACKUP_STORE_KEY = 'waqfa.backups.v1';
  function loadLocalBackups() {
    try {
      const raw = localStorage.getItem(BACKUP_STORE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  let backupStorageWarned = false;
  function saveLocalBackups(list) {
    try {
      localStorage.setItem(BACKUP_STORE_KEY, JSON.stringify(list));
      backupStorageWarned = false;
      return true;
    } catch (e) {
      const isQuota = !!e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
      if (!isQuota) console.warn('تعذّر حفظ النسخة الاحتياطية المحلية', e);
      if (!backupStorageWarned) {
        backupStorageWarned = true;
        if (isQuota) {
          toast('لم تُحفظ النسخة الاحتياطية لأن مساحة التخزين ممتلئة. احذف نسخًا قديمة ثم حاول مرة أخرى.', { title: 'تنبيه', type: 'bad', icon: 'shield', duration: 7000 });
        } else {
          toast('لم تُحفظ النسخة الاحتياطية بسبب خطأ غير متوقع. حاول مرة أخرى.', { title: 'تنبيه', type: 'bad', icon: 'shield', duration: 7000 });
        }
      }
      return false;
    }
  }
  function createLocalBackup(reason) {
    try {
      const list = loadLocalBackups();
      const snap = { id: 'b' + Date.now(), reason: String(reason || 'auto'), createdAt: new Date().toISOString(), state: JSON.parse(JSON.stringify(state)) };
      list.unshift(snap);
      while (list.length > 6) list.pop();
      if (!saveLocalBackups(list)) return null;
      return snap;
    } catch (e) { return null; }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      if (!storageBroken) {
        storageBroken = true;
        toast('تعذّر حفظ البيانات على هذا المتصفح. صدّر نسخة احتياطية من الإعدادات.', { title: 'تنبيه', type: 'bad', duration: 7000 });
      }
    }
    try {
      const ch = window._waqfaChan;
      if (ch) ch.postMessage({ tasbih: state.tasbih });
    } catch (e) { /* تجاهل */ }
    // نسخة احتياطية تلقائية مرة في اليوم (محليًا فقط)
    try {
      if (!state.meta || typeof state.meta !== 'object') state.meta = {};
      if (state.meta.lastAutoBackup !== todayKey() && Object.keys(state.days || {}).length > 0) {
        if (createLocalBackup('auto')) state.meta.lastAutoBackup = todayKey();
        localStorage.setItem(STORE_KEY, JSON.stringify(state));
      }
    } catch (e) { /* تجاهل */ }
  }

  /* ============================ المستويات والحساب ============================ */
  const level = () => LEVELS[clamp(state.level, 0, LEVEL_LAST)];
  const todayRec = () => state.days[todayKey()] || null;

  function ensureDay(key) {
    const k = key || todayKey();
    if (!state.days[k]) {
      state.days[k] = {
        v: {}, level: state.level, note: '', light: false,
        tadabbur: { ayah: '', text: '' },
        muhasabah: { nima: '', istighfar: '', ghad: '' },
        adhkar: {},
        score: 0, updated: 0
      };
    }
    return state.days[k];
  }

  function markDirty(rec) {
    rec.updated = Date.now();
    rec.score = calcScore(rec).score;
    save();
  }

  // هدف المهمة: المهام الثنائية هدفها ١
  const targetOf = t => (t.type === 'bool' ? 1 : Math.max(1, Number(t.target) || 1));

  function taskListFor(lvl) {
    const out = [];
    (lvl.groups || []).forEach(g => (g.tasks || []).forEach(t => out.push(Object.assign({ group: g.id }, t))));
    return out;
  }

  function calcScore(rec) {
    const lvl = LEVELS[clamp(rec && typeof rec.level === 'number' ? rec.level : state.level, 0, LEVEL_LAST)];
    let total = 0, got = 0, done = 0, tasks = 0, missed = 0;
    taskListFor(lvl).forEach(t => {
      const tgt = targetOf(t);
      const raw = Number(rec && rec.v ? rec.v[t.id] : 0) || 0;
      const v = clamp(raw, 0, tgt);
      total += t.w;
      got += t.w * (v / tgt);
      tasks += 1;
      if (v >= tgt) done += 1;
      else if (v <= 0) missed += 1;
    });
    return { score: total ? got / total : 0, done, tasks, missed, level: lvl };
  }

  // يوم ناجح: تجاوز الحد المعتاد، أو يوم خفيف (سفر/مرض) بنسبة مخفّضة
  function isSuccessDay(rec) {
    if (!rec || !rec.updated) return false;
    const s = Number(rec.score) || 0;
    return s >= PROGRAM.dayThreshold || (rec.light && s >= 0.3);
  }

  function calcStats() {
    const keys = Object.keys(state.days).filter(k => state.days[k] && state.days[k].updated).sort();
    const totalDays = keys.length;
    let totalPages = 0;
    keys.forEach(k => { totalPages += Number(state.days[k].v && state.days[k].v.quran) || 0; });

    let best = 0, run = 0;
    if (keys.length) {
      let cursor = parseKey(keys[0]);
      const end = parseKey(todayKey());
      for (let i = 0; i < 800 && cursor <= end; i++) {
        const rec = state.days[keyOf(cursor)];
        if (isSuccessDay(state.days[keyOf(cursor)])) { run += 1; best = Math.max(best, run); }
        else run = 0;
        cursor.setDate(cursor.getDate() + 1);
      }
    }

    let current = 0;
    let c = todayKey();
    const tod = state.days[c];
    if (!isSuccessDay(tod)) c = addDays(c, -1);
    for (let i = 0; i < 500; i++) {
      const rec = state.days[c];
      if (isSuccessDay(rec)) { current += 1; c = addDays(c, -1); }
      else break;
    }

    let tracked30 = 0, success30 = 0, prevTracked = 0, prevSuccess = 0;
    for (let i = 0; i < 60; i++) {
      const rec = state.days[addDays(todayKey(), -i)];
      if (rec && rec.updated) {
        if (i < 30) { tracked30 += 1; if (isSuccessDay(rec)) success30 += 1; }
        else { prevTracked += 1; if (isSuccessDay(rec)) prevSuccess += 1; }
      }
    }

    return { totalDays, totalPages, best, bestStreak: best, current, currentStreak: current, tracked30, success30, rate30: tracked30 ? success30 / tracked30 : 0, prevRate30: prevTracked ? prevSuccess / prevTracked : 0 };
  }

  function promotionInfo() {
    const activeDays = Math.max(1, diffDays(todayKey(), state.levelStartedAt) + 1);
    const windowDays = Math.min(activeDays, 30);
    let successes = 0;
    for (let i = 0; i < windowDays; i++) {
      const rec = state.days[addDays(todayKey(), -i)];
      if (isSuccessDay(rec)) successes += 1;
    }
    const required = Math.ceil(windowDays * PROGRAM.successRatio);
    const eligible = activeDays >= PROGRAM.minLevelDays && successes >= required;
    return { activeDays, windowDays, successes, required, eligible, rate: windowDays ? successes / windowDays : 0 };
  }

  function getWeeklyValue() {
    const lvl = level();
    const start = state.profile.started || todayKey();
    const weekIndex = Math.max(0, Math.floor(diffDays(todayKey(), start) / 7));
    let vid = null;
    const ov = state.settings.valueOverride;
    if (ov && ov.week === weekIndex && VALUES.some(v => v.id === ov.id)) vid = ov.id;
    if (!vid) vid = lvl.values[weekIndex % lvl.values.length];
    return { value: VALUES.find(v => v.id === vid) || VALUES[0], weekIndex };
  }

  // التزام كل عمل على حدة خلال آخر ٣٠ يومًا مسجّلًا (لرصد أكثر عمل يُترَك)
  function taskInsights() {
    const map = {};
    for (let i = 0; i < 30; i++) {
      const rec = state.days[addDays(todayKey(), -i)];
      if (!rec || !rec.updated) continue;
      const lvl = LEVELS[clamp(typeof rec.level === 'number' ? rec.level : state.level, 0, LEVEL_LAST)];
      taskListFor(lvl).forEach(t => {
        const m = map[t.id] || (map[t.id] = { id: t.id, label: t.label, unit: t.unit || '', tracked: 0, done: 0, ratioSum: 0 });
        const v = clamp(Number(rec.v && rec.v[t.id]) || 0, 0, targetOf(t));
        m.tracked += 1;
        m.ratioSum += v / targetOf(t);
        if (v >= targetOf(t)) m.done += 1;
        m.label = t.label;
      });
    }
    const arr = Object.values(map).filter(m => m.tracked >= 3).map(m => Object.assign(m, { ratio: m.tracked ? m.ratioSum / m.tracked : 0 }));
    arr.sort((a, b) => a.ratio - b.ratio);
    return { weakest: arr.length ? arr[0] : null, strongest: arr.length ? arr[arr.length - 1] : null, list: arr };
  }

  /* ============================ الشريط العلوي ============================ */
  function updateHeader() {
    const s = calcStats();
    const el = $('#streakCount');
    if (el) el.textContent = arNum(s.current);
    const lp = $('#levelPill');
    if (lp) lp.textContent = 'المستوى ' + arNum(level().id);
    const sp = $('#streakPill');
    if (sp) sp.title = s.current + ' يوم متتالٍ';
    updateInstallHint();
  }

  function updateInstallHint() {
    let hint = $('#installHint');
    const show = !!deferredInstall && !(state.meta && state.meta.installDismissed);
    if (show && !hint) {
      hint = document.createElement('button');
      hint.id = 'installHint';
      hint.type = 'button';
      hint.className = 'install-hint';
      hint.innerHTML = `${icon('download')}<span>ثبّت وقفة على جهازك</span>`;
      const x = document.createElement('span');
      x.className = 'ih-x';
      x.setAttribute('aria-hidden', 'true');
      x.textContent = '×';
      x.addEventListener('click', e => {
        e.stopPropagation();
        state.meta.installDismissed = true;
        save();
        hint.remove();
      });
      hint.appendChild(x);
      hint.addEventListener('click', () => {
        if (deferredInstall) installApp();
      });
      document.body.appendChild(hint);
    }
    if (!show && hint) hint.remove();
  }

  /* ============================ عرض: اليوم ============================ */
  function ringBlock(p, label) {
    const C = 2 * Math.PI * 52;
    return `<div class="ring-wrap">
      <svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
        <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#58C99B"/><stop offset="1" stop-color="#F3DFB2"/>
        </linearGradient></defs>
        <circle class="track" cx="60" cy="60" r="52"/>
        <circle class="bar" cx="60" cy="60" r="52" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - p)).toFixed(1)}"/>
      </svg>
      <div class="ring-center"><b data-ring-pct>${pct(p)}<i>٪</i></b><span>${label || 'إنجاز اليوم'}</span></div>
    </div>`;
  }

  function taskChips(t, v) {
    const tgt = targetOf(t);
    const presets = Array.isArray(t.presets) && t.presets.length ? t.presets : [0, tgt];
    return `<div class="chips" role="group" aria-label="${esc(t.label)}">` + presets.map(p => {
      const on = Number(p) === Number(v);
      const full = Number(p) >= tgt;
      return `<button type="button" class="chip ${on ? 'on' : ''} ${full ? 'is-full' : ''}" data-act="set-task" data-task="${t.id}" data-val="${p}" aria-label="${arNum(p)} ${esc(t.unit || '')}" aria-pressed="${on}">${arNum(p)}${t.unit && (Number(p) === tgt || Number(p) === 0) ? `<span class="unit">${esc(t.unit)}</span>` : ''}</button>`;
    }).join('') + '</div>';
  }

  function taskStepper(t, v) {
    const tgt = targetOf(t);
    return `<div class="stepper" role="group" aria-label="عدّاد ${esc(t.label)}">
      <button type="button" class="step-btn" data-act="step-task" data-task="${t.id}" data-delta="-1" ${v <= 0 ? 'disabled' : ''} aria-label="إنقاص">${icon('minus')}</button>
      <b class="step-val" data-step-val="${t.id}">${arNum(v)}<small>${t.unit ? ' ' + esc(t.unit) : ''}</small></b>
      <button type="button" class="step-btn" data-act="step-task" data-task="${t.id}" data-delta="1" ${v >= tgt ? 'disabled' : ''} aria-label="زيادة">${icon('plus')}</button>
    </div>`;
  }

  function taskRow(t, rec) {
    const tgt = targetOf(t);
    const raw = Number(rec && rec.v ? rec.v[t.id] : 0) || 0;
    const v = clamp(raw, 0, tgt);
    const done = v >= tgt;
    const badge = t.type === 'count'
      ? `<span class="task-count">${arNum(v)} / ${arNum(tgt)}${t.unit ? ` <small>${esc(t.unit)}</small>` : ''}</span>`
      : `<span class="task-count">${done ? 'تمّ' : ''}</span>`;
    return `<div class="task ${done ? 'is-done' : ''}" data-task="${t.id}">
      <button type="button" class="task-check" data-act="toggle-task" data-task="${t.id}" aria-pressed="${done}" aria-label="تبديل: ${esc(t.label)}">${icon('check')}</button>
      <div class="task-body">
        <div class="task-label-row"><span class="task-label">${esc(t.label)}</span>${badge}</div>
        ${t.hint ? `<p class="task-hint">${esc(t.hint)}</p>` : ''}
        ${t.type === 'count' ? taskStepper(t, v) + taskChips(t, v) : ''}
      </div>
    </div>`;
  }

  function groupCard(g, rec) {
    const meta = GROUP_META[g.id] || { title: g.id, icon: 'star', note: '' };
    const done = g.tasks.filter(t => Number(rec && rec.v ? rec.v[t.id] : 0) >= targetOf(t)).length;
    return `<section class="card task-group">
      <div class="tg-head">
        <div class="tg-icon">${icon(meta.icon)}</div>
        <div class="tg-titles"><div class="tg-title">${esc(meta.title)}</div><div class="tg-note">${esc(meta.note)}</div></div>
        <span class="tg-frac ${done === g.tasks.length ? 'done' : ''}" data-group-frac="${g.id}">${arNum(done)}/${arNum(g.tasks.length)}</span>
      </div>
      ${g.tasks.map(t => taskRow(t, rec)).join('')}
    </section>`;
  }

  function dotsRow() {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const k = addDays(todayKey(), -i);
      const rec = state.days[k];
      let cls = '';
      if (rec && rec.updated) cls = rec.score >= PROGRAM.dayThreshold ? 'ok' : (rec.score >= 0.3 ? 'mid' : '');
      days.push(`<span class="dot-day ${cls} ${i === 0 ? 'today' : ''}" title="${rec ? pct(rec.score) + '٪' : 'لا محاسبة'}"></span>`);
    }
    return `<div class="dots-row" aria-label="أيام الأسبوع الأخير">${days.join('')}</div>`;
  }

  function valueCard() {
    const wv = getWeeklyValue();
    const v = wv.value;
    return `<section class="card value-card gold-edge">
      <div class="value-top">
        <span class="eyebrow">${icon('star')} قيمة الأسبوع</span>
        <button type="button" class="chip-btn" data-act="change-value">تغيير</button>
      </div>
      <h3 class="value-title">${esc(v.title)}</h3>
      <p class="value-ayah">﴿ ${esc(v.ayah)} ﴾</p>
      <span class="value-ref">${esc(v.ref)}</span>
      <div class="value-train">${icon('edit')}<p><b style="color:var(--text)">تدريب هذا الأسبوع:</b> ${esc(v.train)}</p></div>
    </section>`;
  }

  function tadabburCard(rec) {
    const lvl = level();
    const tad = (rec && rec.tadabbur) || {};
    return `<section class="card tadabbur-card">
      <div class="row-between" style="margin-bottom:8px">
        <span class="eyebrow">${icon('book')} تدبّر اليوم</span>
        <span class="tafsir-pill">${esc(lvl.tafsir)}</span>
      </div>
      <p class="small muted" style="margin-bottom:10px">${esc(lvl.tadabburGoal)} — اقرأ بتفسيرك المختار، ثم اكتب ما فتح الله به عليك.</p>
      <div class="field-row">
        <div>
          <label class="label" for="tadAyah">الآية أو المقطع</label>
          <input class="input ayah-input" id="tadAyah" data-field="tad-ayah" value="${esc(tad.ayah)}" placeholder="﴿ اكتب الآية هنا… ﴾" autocomplete="off" />
        </div>
        <div>
          <label class="label" for="tadText">خاطرة القلب</label>
          <textarea class="textarea" id="tadText" data-field="tad-text" placeholder="ماذا وقفتَ عليه؟ وما الذي ستعمل به؟">${esc(tad.text)}</textarea>
        </div>
      </div>
      <div class="row-between mt-8">
        <span class="save-hint" data-save-hint="tad">${icon('check')} يُحفظ تلقائيًا</span>
        <span class="tiny muted">${esc(lvl.quranGoal)} · ${esc(lvl.tafsir)}</span>
      </div>
      ${quranTrackerHTML()}
    </section>`;
  }

  function ensureQuranDay() {
    if (state.quran.dayKey !== todayKey()) {
      state.quran.dayKey = todayKey();
      state.quran.dayStartPage = state.quran.page;
    }
  }

  function quranTrackerHTML() {
    ensureQuranDay();
    const page = state.quran.page;
    const readToday = Math.max(0, page - state.quran.dayStartPage);
    const remain = Math.max(0, 604 - page);
    return `<div class="quran-tracker">
      <div class="qt-txt">موضع ختمتك: <b data-quran-page>الصفحة ${arNum(page)}</b> من ٦٠٤
        <br><span data-quran-info>${remain ? `تبقّى ${arNum(remain)} صفحة لإتمام الختمة` : 'أتممتَ الختمة — تقبّل الله'}</span>${readToday ? ` · قرأتَ اليوم <b>${arNum(readToday)}</b>` : ''}</div>
      <div class="stepper" style="margin-top:0">
        <button type="button" class="step-btn" data-act="quran-page" data-delta="-1" aria-label="الصفحة السابقة">${icon('minus')}</button>
        <button type="button" class="step-btn" data-act="quran-page" data-delta="1" aria-label="الصفحة التالية">${icon('plus')}</button>
      </div>
    </div>`;
  }

  /* ============================ المواقيت والمناسبات ============================ */
  const PRAYER_NAMES = { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };

  function prayerListFor(date) {
    const loc = state.settings.location;
    if (!loc || typeof prayerTimesFor !== 'function') return null;
    const t = prayerTimesFor(date || new Date(), loc.lat, loc.lng, state.settings.asrMadhab === 'hanafi' ? 2 : 1);
    return Object.keys(PRAYER_NAMES).map(id => ({ id, name: PRAYER_NAMES[id], date: t[id] }));
  }

  function fmtClock(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

  function nextPrayer() {
    const list = prayerListFor(new Date());
    if (!list) return null;
    const now = new Date();
    const today = list.find(p => p.date > now);
    if (today) return today;
    const tomorrow = prayerListFor(new Date(now.getTime() + 86400000));
    return tomorrow ? tomorrow[0] : null;
  }

  function prayerCardHTML() {
    const list = prayerListFor(new Date());
    if (!list) {
      return `<section class="card section prayer-card">
        <span class="eyebrow">${icon('clock')} مواقيت الصلاة</span>
        <p class="small muted mt-8" style="line-height:2">حدّد موقعك لحساب مواقيت الصلاة بدقة والعدّ التنازلي للصلاة القادمة — الحساب كلّه على جهازك دون اتصال.</p>
        <button type="button" class="btn btn-sm btn-gold mt-12" data-go="settings">${icon('mosque')} حدّد الموقع من الإعدادات</button>
      </section>`;
    }
    const next = nextPrayer();
    const cells = list.map(p => `<div class="prayer-cell ${next && p.id === next.id ? 'next' : ''}"><span>${esc(p.name)}</span><b>${arNum(fmtClock(p.date))}</b></div>`).join('');
    return `<section class="card section prayer-card" style="margin-top:14px">
      <span class="eyebrow">${icon('mosque')} مواقيت اليوم</span>
      ${next ? `<div class="prayer-countdown">${icon('clock')}<span>الصلاة القادمة: <b>${esc(next.name)}</b> الساعة <b>${arNum(fmtClock(next.date))}</b></span><span id="nextPrayerCountdown" data-next="${esc(next.name)}|${next.date.getTime()}"></span></div>` : ''}
      <div class="prayer-grid">${cells}</div>
      <p class="tiny muted mt-8">مواقيت تقريبية محسوبة محليًا — راعِ التقاويم الرسمية لمدينتك عند الاختلاف.</p>
    </section>`;
  }

  function updatePrayerCountdown() {
    const el = document.getElementById('nextPrayerCountdown');
    if (!el) return;
    const parts = String(el.getAttribute('data-next') || '').split('|');
    const when = Number(parts[1]);
    if (!when) return;
    const diffMs = when - Date.now();
    if (diffMs <= 0) { if (currentView === 'today') renderToday(); return; }
    const mins = Math.floor(diffMs / 60000);
    const h = Math.floor(mins / 60), m = mins % 60;
    el.textContent = h > 0 ? `بعد ${arNum(h)} ساعة و${arNum(m)} دقيقة` : `بعد ${arNum(m)} دقيقة`;
  }

  function occasionBanner() {
    const parts = [];
    const d = new Date();
    if (d.getDay() === 5) parts.push('<b>جمعة مباركة.</b> من أعمال هذا اليوم: سورة الكهف، وكثرة الصلاة على النبي ﷺ، وذكر الله.');
    try {
      const month = new Intl.DateTimeFormat('en-u-ca-islamic', { month: 'long' }).format(d);
      if (/Ramadan|رمضان/i.test(month)) parts.push('<b>رمضان كريم.</b> اجعل لقيام الليل وتلاوة القرآن نصيبًا أكبر في هذا الشهر الفضيل.');
    } catch (e) { /* التقويم الهجري غير متاح */ }
    return parts.length ? `<div class="occasion-banner">${icon('sparkle')}<p>${parts.join('<br>')}</p></div>` : '';
  }

  function renderToday() {
    const lvl = level();
    const rec = todayRec();
    const c = rec ? calcScore(rec) : { score: 0, done: 0, tasks: taskListFor(lvl).length };
    const p = clamp(c.score, 0, 1);
    const hour = new Date().getHours();
    let title = 'ابدأ يومك بخطوة';
    if (p >= 1) title = 'أتممتَ يومك، تقبّل الله';
    else if (p >= PROGRAM.dayThreshold) title = 'واصل، أنت في الطريق';
    else if (hour >= 16) title = 'لم يفت الوقت بعد';
    const status = p >= 1
      ? `<span class="ok">أتممت جميع الأعمال</span>`
      : p >= PROGRAM.dayThreshold
        ? `<span class="ok">يومك ناجح — زد ما استطعت</span>`
        : `<span class="warn">أكمل أعمالك ليكون يومك ناجحًا</span>`;
    const name = state.profile.name ? ` · ${esc(state.profile.name)}` : '';

    $('#view-today').innerHTML = `
      <div class="date-line">
        <span class="date-main"><b>${esc(weekdayName(new Date()))}</b> · ${esc(hijriDate(new Date()))}</span>
        <span class="date-greg">${esc(gregorianDate(new Date()))}</span>
      </div>

      <section class="card hero gold-edge">
        <div class="hero-head">
          <div class="hero-info">
            <span class="eyebrow">${icon('sparkle')} المستوى ${arNum(lvl.id)} · ${esc(lvl.name)}${name}</span>
            <h2 class="hero-title">${esc(title)}</h2>
            <div class="hero-status" id="heroStatus">
              <span>أنجزتَ <b>${arNum(c.done)}</b> من ${arNum(c.tasks)} عملًا</span>
              ${status}
            </div>
            <button type="button" class="light-chip ${rec && rec.light ? 'on' : ''} mt-8" data-act="toggle-light" aria-pressed="${rec && rec.light ? 'true' : 'false'}">${icon('heart')} يوم خفيف (سفر / مرض)</button>
          </div>
          ${ringBlock(p, 'إنجاز اليوم')}
        </div>
        <div class="hero-motto">﴿ ${esc(lvl.motto.text)} ﴾<span class="ref">${esc(lvl.motto.ref)}</span></div>
        ${dotsRow()}
      </section>

      ${occasionBanner()}
      ${prayerCardHTML()}
      ${valueCard()}

      <div class="section">
        <div class="section-head">
          <div>
            <h2 class="section-title">أعمالك اليوم</h2>
            <div class="section-sub">ما تنفّذه أكثر مما تتركه = يوم ناجح</div>
          </div>
          <span class="save-hint" id="todaySaved">${icon('check')} تلقائي</span>
        </div>
        <div class="today-actions">
          <button type="button" class="chip-btn" data-act="copy-yesterday" title="انسخ أعمال أمس غير المنجزة">${icon('refresh')} نسخ الأمس</button>
          <button type="button" class="chip-btn" data-act="undo-task" title="التراجع عن آخر تعديل">${icon('refresh')} تراجع</button>
          <button type="button" class="chip-btn danger" data-act="reset-today" title="تصفير أعمال اليوم">${icon('trash')} تصفير اليوم</button>
        </div>
        ${(() => {
          if (!(p > 0 && p < 1)) return '';
          if (p >= PROGRAM.dayThreshold) return `<p class="tiny muted hint-success">أنت ناجح اليوم — أكمل الباقي إن استطعت.</p>`;
          const left = Math.max(0, PROGRAM.dayThreshold - p);
          const needed = Math.max(1, Math.ceil(left * (c.tasks || taskListFor(lvl).length)));
          return `<p class="tiny muted hint-success">تحتاج <b>${arNum(needed)}</b> عملًا إضافيًا لتبلغ عتبة النجاح (${pct(PROGRAM.dayThreshold)}٪).</p>`;
        })()}
        ${lvl.groups.map(g => groupCard(g, rec)).join('')}
      </div>

      ${tadabburCard(rec)}

      <div class="row-between mt-16" style="padding-inline:4px">
        <span class="tiny muted">الترقية تحتاج ${arNum(PROGRAM.minLevelDays)} يومًا بنسبة ${pct(PROGRAM.successRatio)}٪ نجاح</span>
        <button type="button" class="chip-btn" data-go="path">المسار ${icon('arrow')}</button>
      </div>
      <p class="center tiny muted" style="margin-top:18px;line-height:2">﴿ وَأَن لَّيْسَ لِلْإِنسَانِ إِلَّا مَا سَعَىٰ ﴾</p>
    `;
    updateHeader();
    updatePrayerCountdown();
  }

  function updateTodayUI() {
    if (currentView !== 'today') { updateHeader(); return; }
    const rec = todayRec();
    const c = calcScore(rec || { v: {}, level: state.level });
    const p = clamp(c.score, 0, 1);
    const C = 2 * Math.PI * 52;
    const bar = $('#view-today .ring .bar');
    if (bar) bar.style.strokeDashoffset = String(C * (1 - p));
    const pctEl = $('#view-today [data-ring-pct]');
    if (pctEl) pctEl.innerHTML = pct(p) + '<i>٪</i>';
    const hs = $('#heroStatus');
    if (hs) {
      const status = p >= 1 ? `<span class="ok">أتممت جميع الأعمال</span>`
        : p >= PROGRAM.dayThreshold ? `<span class="ok">يومك ناجح — زد ما استطعت</span>`
          : `<span class="warn">أكمل أعمالك ليكون يومك ناجحًا</span>`;
      hs.innerHTML = `<span>أنجزتَ <b>${arNum(c.done)}</b> من ${arNum(c.tasks)} عملًا</span>${status}`;
    }
    const lvl = level();
    lvl.groups.forEach(g => {
      const frac = $(`#view-today [data-group-frac="${g.id}"]`);
      if (!frac) return;
      const done = g.tasks.filter(t => Number(rec && rec.v ? rec.v[t.id] : 0) >= targetOf(t)).length;
      frac.textContent = `${arNum(done)}/${arNum(g.tasks.length)}`;
      frac.classList.toggle('done', done === g.tasks.length);
    });
    $$('#view-today .task').forEach(row => {
      const id = row.getAttribute('data-task');
      const task = taskListFor(lvl).find(t => t.id === id);
      if (!task) return;
      const tgt = targetOf(task);
      const v = clamp(Number(rec && rec.v ? rec.v[id] : 0) || 0, 0, tgt);
      const done = v >= tgt;
      row.classList.toggle('is-done', done);
      const badge = $('.task-count', row);
      if (badge) {
        badge.innerHTML = task.type === 'count'
          ? `${arNum(v)} / ${arNum(tgt)}${task.unit ? ` <small>${esc(task.unit)}</small>` : ''}`
          : (done ? 'تمّ' : '');
      }
      const check = $('.task-check', row);
      if (check) check.setAttribute('aria-pressed', String(done));
      const stepVal = $(`[data-step-val="${id}"]`, row);
      if (stepVal) stepVal.innerHTML = `${arNum(v)}<small>${task.unit ? ' ' + esc(task.unit) : ''}</small>`;
      $$('.step-btn', row).forEach(b => {
        const d = Number(b.getAttribute('data-delta'));
        b.disabled = d < 0 ? v <= 0 : v >= tgt;
      });
      $$('.chip', row).forEach(chip => {
        const val = Number(chip.getAttribute('data-val'));
        chip.classList.toggle('on', val === v);
        chip.setAttribute('aria-pressed', String(val === v));
      });
    });
    updateHeader();
  }

  let editingKey = null; // يوم يُحرَّر من نافذة «عرض اليوم»

  function pushUndo(label) {
    const rec = todayRec();
    if (!rec) { state._undo = null; return; }
    state._undo = { v: Object.assign({}, rec.v || {}), label: label || 'تمّ حفظ آخر تعديل', at: Date.now() };
  }

  function doUndo() {
    const u = state._undo;
    if (!u) { toast('لا يوجد شيء للتراجع عنه.', { icon: 'refresh' }); return; }
    if (Date.now() - u.at > 30000) { toast('انتهت مهلة التراجع.', { icon: 'clock' }); state._undo = null; return; }
    const rec = ensureDay();
    rec.v = Object.assign({}, u.v);
    state._undo = null;
    markDirty(rec);
    renderToday();
    updateHeader();
    toast('تُراجع عن آخر تعديل.', { type: 'good', icon: 'refresh' });
  }

  function resetToday() {
    confirmModal({
      title: 'تصفير أعمال اليوم',
      sub: 'سيتم مسح جميع أعمال اليوم فقط.',
      body: '<p class="small muted">سجلاتك السابقة ووقفاتك الأخرى لن تتأثر. يمكنك التراجع فورًا بعد التصفير.</p>',
      confirmText: 'صفّر اليوم',
      danger: true,
      onConfirm: () => {
        pushUndo('تصفير اليوم');
        const rec = ensureDay();
        rec.v = {};
        const u = state._undo;
        state._undo = u;
        markDirty(rec);
        renderToday();
        updateHeader();
        toast('صُفّر اليوم. اضغط «تراجع» للرجوع عنه.', { icon: 'refresh', duration: 5000, action: 'undo', actionLabel: 'تراجع' });
      }
    });
  }

  function setTask(id, val, key) {
    const k = key || editingKey || todayKey();
    if (k === todayKey()) pushUndo();
    const rec = ensureDay(k);
    rec.v[id] = Number(val) || 0;
    markDirty(rec);
    if (k === todayKey()) {
      updateTodayUI();
      maybeCelebrate(rec);
      const hint = $('#todaySaved');
      if (hint) { hint.classList.add('saved'); hint.innerHTML = icon('check') + ' حُفظ'; }
    }
    if (editingKey) refreshDayModal();
  }

  function stepTask(id, delta, key) {
    const k = key || editingKey || todayKey();
    const rec = ensureDay(k);
    const lvl = LEVELS[clamp(typeof rec.level === 'number' ? rec.level : state.level, 0, LEVEL_LAST)];
    const t = taskListFor(lvl).find(x => x.id === id);
    if (!t) return;
    const tgt = targetOf(t);
    const cur = clamp(Number(rec.v[id] || 0), 0, tgt);
    const next = clamp(cur + (Number(delta) || 0), 0, tgt);
    if (next === cur) return;
    setTask(id, next, k);
    buzz(next >= tgt ? [12, 40, 12] : 6);
    tapSound();
  }

  function maybeCelebrate(rec) {
    const c = calcScore(rec || todayRec() || { v: {}, level: state.level });
    if (c.score >= 1 && !state.settings.celebrateModal) {
      state.settings.celebrateModal = true;
      save();
      openModal({
        title: 'يومٌ ناجح',
        sub: 'أتممتَ جميع الأعمال',
        body: `<div class="big-result"><div class="b-ico">${icon('check')}</div><h3>تقبّل الله منك</h3><p>أتممتَ جميع الأعمال اليوم. ثبّتك الله على الطريق، وجعل هذا النورَ عادةً لا انفعالًا.</p></div>
          <p class="small muted center mt-12" style="line-height:2">﴿ إِنَّ اللَّهَ يُحِبُّ إِذَا عَمِلَ أَحَدُكُمْ عَمَلًا أَنْ يُتْقِنَهُ ﴾</p>`,
        actions: [{ label: 'الحمد لله', gold: true }]
      });
      buzz([16, 60, 16, 60, 16]);
      tapSound();
      return;
    }
    if (c.score < PROGRAM.dayThreshold) state.settings.celebrateModal = false;
  }

  function copyYesterday() {
    const yKey = addDays(todayKey(), -1);
    const y = state.days[yKey];
    if (!y || !y.updated) { toast('لا توجد سجلات أمس لنسخها.', { icon: 'calendar' }); return; }
    const rec = ensureDay();
    const lvl = level();
    let changed = false;
    taskListFor(lvl).forEach(t => {
      if (!(t.id in rec.v) || Number(rec.v[t.id] || 0) === 0) {
        const val = (y.v && Number(y.v[t.id])) || 0;
        if (val) { rec.v[t.id] = clamp(val, 0, targetOf(t)); changed = true; }
      }
    });
    if (!changed) {
      if (!Object.keys(rec.v || {}).length) toast('لا أعمال مسجلة اليوم.', { icon: 'check' });
      else toast('مهام اليوم مسجّلة بالفعل.', { icon: 'check' });
      return;
    }
    markDirty(rec);
    renderToday();
    updateHeader();
    toast('نُسخت أعمال أمس. عدّل ما يحتاج.', { type: 'good', icon: 'refresh' });
  }

  function toggleTask(id, key) {
    const k = key || editingKey || todayKey();
    const rec = ensureDay(k);
    const lvl = LEVELS[clamp(typeof rec.level === 'number' ? rec.level : state.level, 0, LEVEL_LAST)];
    const t = taskListFor(lvl).find(x => x.id === id);
    if (!t) return;
    const tgt = targetOf(t);
    const cur = Number(rec.v[id] || 0);
    if (k === todayKey()) pushUndo();
    rec.v[id] = cur >= tgt ? 0 : tgt;
    markDirty(rec);
    if (k === todayKey()) updateTodayUI();
    if (editingKey) refreshDayModal();
    buzz(rec.v[id] ? 10 : 6);
    maybeCelebrate(rec);
  }

  function toggleLight() {
    const rec = ensureDay();
    rec.light = !rec.light;
    markDirty(rec);
    renderToday();
    toast(rec.light ? 'يوم خفيف: عُدَّت النسبة ≥ ٣٠٪ نجاحًا اليوم. أعانك الله.' : 'عادت نسبة النجاح المعتادة (٦٠٪).', { icon: 'heart', title: rec.light ? 'يوم خفيف' : 'يوم عادي' });
  }

  function todayComplete() {
    return isSuccessDay(todayRec());
  }

  /* ============================ عرض: المسار ============================ */
  function levelState(i) {
    if (i < state.level) return 'is-done';
    if (i === state.level) return 'is-current';
    return 'is-locked';
  }

  function renderPath() {
    const lvl = level();
    const info = promotionInfo();
    const stats = calcStats();
    const activeDays = info.activeDays;
    const canPromote = info.eligible && state.level < LEVEL_LAST;
    const finalDone = info.eligible && state.level === LEVEL_LAST;
    const noDays = Math.max(0, PROGRAM.minLevelDays - activeDays);
    const needSuccess = Math.max(0, info.required - info.successes);

    const promoteNote = canPromote
      ? `<div class="promote-box">${icon('sparkle')}<p><b>أهلٌ للترقية.</b> ثبّت قدمك، فما مضى من أيام النجاح شهادةٌ على صدقك. انتقل إذا اطمأن قلبك.</p></div>`
      : finalDone
        ? `<div class="promote-box">${icon('star')}<p><b>أتممتَ المسار.</b> اثبت على هذا، واجعل البرنامج خُلُقًا لا موسمًا.</p></div>`
        : `<div class="promote-box" style="background:var(--input);border-color:var(--line-soft)">${icon('clock')}<p>${noDays > 0 ? `تبقّى <b>${arNum(noDays)}</b> يومًا على أقل مدة للمستوى. ` : ''}${needSuccess > 0 ? `وتحتاج <b>${arNum(needSuccess)}</b> يوم نجاح إضافيًا خلال نافذة ${arNum(info.windowDays)} يومًا.` : ''}</p></div>`;

    $('#view-path').innerHTML = `
      <div class="date-line"><span class="date-main">مسارك إلى الله خطوةً خطوة</span><span class="date-greg">منذ ${arNum(diffDays(todayKey(), state.profile.started) + 1)} يومًا</span></div>

      <section class="card path-hero gold-edge">
        <div class="path-hero-top">
          <div>
            <div class="path-level-no"><span class="no">${arNum(lvl.id)}</span><span class="lbl">من ${arNum(LEVELS.length)}</span></div>
            <h2>${esc(lvl.name)}</h2>
            <div class="path-sub">${esc(lvl.subtitle)}</div>
          </div>
          <button type="button" class="chip-btn" data-act="open-guide">${icon('info')} كيف يعمل؟</button>
        </div>
        <div class="path-motto">﴿ ${esc(lvl.motto.text)} ﴾<span class="ref">${esc(lvl.motto.ref)}</span></div>
        <div class="path-meta">
          <span class="meta-pill">${icon('calendar')} ${arNum(activeDays)} يومًا في المستوى</span>
          <span class="meta-pill">${icon('star')} ${arNum(info.successes)}/${arNum(info.windowDays)} يوم نجاح</span>
          <span class="meta-pill">${icon('book')} ${esc(lvl.quranGoal)}</span>
        </div>
      </section>

      <section class="card progress-card section">
        <div class="row-between" style="margin-bottom:14px">
          <h3 style="font-size:15px;font-weight:700">شروط الترقية إلى المستوى ${arNum(Math.min(lvl.id + 1, LEVELS.length))}</h3>
          <span class="tiny muted">${arNum(PROGRAM.minLevelDays)} يومًا · ${pct(PROGRAM.successRatio)}٪</span>
        </div>
        <div class="progress-line">
          <div class="progress-label"><span>مدة المستوى</span><b>${arNum(Math.min(activeDays, PROGRAM.minLevelDays))} / ${arNum(PROGRAM.minLevelDays)}</b></div>
          <div class="bar"><i style="width:${numPct(activeDays / PROGRAM.minLevelDays)}"></i></div>
        </div>
        <div class="progress-line">
          <div class="progress-label"><span>أيام النجاح (آخر ${arNum(info.windowDays)} يومًا)</span><b>${arNum(info.successes)} / ${arNum(info.required)}</b></div>
          <div class="bar green"><i style="width:${numPct(info.required ? info.successes / info.required : 0)}"></i></div>
        </div>
        <div class="progress-line">
          <div class="progress-label"><span>نسبة الالتزام</span><b>${pct(info.rate)}٪</b></div>
          <div class="bar"><i style="width:${numPct(info.rate)}"></i></div>
        </div>
        ${promoteNote}
        ${state.level < LEVEL_LAST
          ? `<button type="button" class="btn btn-gold btn-block mt-12" data-act="promote" ${canPromote ? '' : 'disabled'}>
              ${icon('route')} ${canPromote ? 'انتقل إلى المستوى التالي' : 'الترقية بعد استيفاء الشروط'}
            </button>`
          : `<button type="button" class="btn btn-green btn-block mt-12" disabled>${icon('check')} أتممتَ المستويات الستة</button>`}
      </section>

      <section class="card section">
        <span class="eyebrow">${icon('book')} موادّ مستواك</span>
        <p class="small muted" style="margin-top:8px;line-height:2">${esc(lvl.intro)}</p>
        <div class="info-list">
          <div class="info-item">${icon('book')}<p><b>تفسيرك المرافق:</b> ${esc(lvl.tafsir)} — ${esc(lvl.tadabburGoal)}.</p></div>
          <div class="info-item">${icon('star')}<p><b>ورد القرآن:</b> ${esc(lvl.quranGoal)}.</p></div>
          ${lvl.read.map(r => `<div class="info-item">${icon('edit')}<p>${esc(r)}</p></div>`).join('')}
        </div>
        <div class="divider"></div>
        <p style="font-family:var(--display);font-size:17px;line-height:2;color:var(--gold-hi)">${esc(lvl.advice)}</p>
      </section>

      <div class="section">
        <div class="section-head"><h2 class="section-title">المستويات</h2><span class="section-sub">ستة أطوار</span></div>
        <div class="levels-list">
          ${LEVELS.map((l, i) => {
            const st = levelState(i);
            const label = st === 'is-current' ? 'أنت هنا' : st === 'is-done' ? 'مكتمل' : 'قادم';
            return `<button type="button" class="level-item ${st}" data-act="level-info" data-level="${i}">
              <span class="level-node">${arNum(l.id)}</span>
              <span class="level-item-txt"><b>${esc(l.name)}</b><span>${esc(l.subtitle)} · ${esc(l.quranGoal)}</span></span>
              <span class="level-state">${label}</span>
            </button>`;
          }).join('')}
        </div>
      </div>

      <div class="section">
        <div class="section-head"><h2 class="section-title">شاراتك</h2><span class="section-sub">${arNum(BADGES.filter(b => b.check(Object.assign({ level: state.level }, stats))).length)} من ${arNum(BADGES.length)}</span></div>
        <div class="badges-grid">
          ${BADGES.map(b => {
            const on = !!b.check(Object.assign({ level: state.level }, stats));
            return `<div class="badge ${on ? 'on' : ''}" title="${esc(b.desc)}">
              <div class="badge-ico">${icon(b.icon)}</div>
              <b>${esc(b.title)}</b><span>${esc(b.desc)}</span>
            </div>`;
          }).join('')}
        </div>
      </div>
    `;
    updateHeader();
  }

  /* ============================ عرض: الورد ============================ */
  function getTasbih() {
    const ct = state.settings.customTasbih;
    let p;
    if (state.tasbih.preset === 'custom' && ct && ct.phrase && Number(ct.target) > 0) {
      p = { id: 'custom', title: ct.phrase, phrase: ct.phrase, target: clamp(Number(ct.target) || 100, 1, 9999) };
    } else {
      p = TASBIH_PRESETS.find(x => x.id === state.tasbih.preset) || TASBIH_PRESETS[0];
    }
    const count = clamp(Number(state.tasbih.count) || 0, 0, p.target);
    return { p, count };
  }

  function tasbihCard() {
    const { p, count } = getTasbih();
    const R = 94, C = 2 * Math.PI * R;
    const pRatio = clamp(count / p.target, 0, 1);
    const rounds = Number(state.tasbih.rounds) || 0;
    const totalToday = Number(state.tasbih.totalToday) || 0;
    return `<section class="card tasbih-card gold-edge">
      <span class="eyebrow">${icon('beads')} السبحة الرقمية</span>
      <div class="tasbih-phrase">${esc(p.phrase)}</div>
      <button type="button" class="tasbih-tap" data-act="tasbih" aria-label="سبّح — ${esc(p.phrase)}">
        <svg class="tasbih-ring" viewBox="0 0 200 200" aria-hidden="true">
          <circle class="tr" cx="100" cy="100" r="${R}"/>
          <circle class="br" cx="100" cy="100" r="${R}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - pRatio)).toFixed(1)}"/>
        </svg>
        <b data-tasbih-count>${arNum(count)}</b>
        <small data-tasbih-hint>${count >= p.target ? 'أتممتَ الورد — اضغط «إعادة»' : `من ${arNum(p.target)} — اضغط للتسبيح`}</small>
      </button>
      <div class="tasbih-complete" data-tasbih-done>${count >= p.target ? 'تمّ وردك، تقبّل الله' : ''}</div>
      <div class="tasbih-stats" data-tasbih-stats>
        <span>جولة: ${arNum(rounds)}</span><span>اليوم: ${arNum(totalToday)}</span><span>الكل: ${arNum(Number(state.tasbih.totalAll) || 0)}</span>
      </div>
      <div class="row-between mt-8" style="padding-inline:2px">
        <span class="save-hint">${icon('check')} محفوظ محليًا</span>
        <span style="display:flex;gap:6px">
          <button type="button" class="chip-btn" data-act="custom-tasbih">${icon('edit')} مخصص</button>
          <button type="button" class="chip-btn" data-act="tasbih-reset">${icon('refresh')} إعادة</button>
        </span>
      </div>
      <div class="tasbih-presets">
        ${TASBIH_PRESETS.map(x => `<button type="button" class="chip ${x.id === p.id ? 'on' : ''}" data-act="tasbih-preset" data-preset="${x.id}" aria-pressed="${x.id === p.id}">${esc(x.title)}</button>`).join('')}
        ${(state.settings.customTasbih && state.settings.customTasbih.phrase) ? `<button type="button" class="chip ${p.id === 'custom' ? 'on' : ''}" data-act="tasbih-preset" data-preset="custom" aria-pressed="${p.id === 'custom'}">${esc(state.settings.customTasbih.phrase)}</button>` : ''}
      </div>
    </section>`;
  }

  function dhikrTarget(item) {
    const c = String((item && item.count) || '');
    if (/مئة|مائة|١٠٠|100/.test(c)) return 100;
    if (/ثلاث/.test(c)) return 3;
    return 1;
  }

  function tapDhikr(groupId, idx, btn) {
    const group = ADHKAR.find(a => a.id === groupId);
    if (!group) return;
    const item = group.items[Number(idx)];
    if (!item) return;
    const tgt = dhikrTarget(item);
    const rec = ensureDay();
    if (!rec.adhkar || typeof rec.adhkar !== 'object') rec.adhkar = {};
    if (!rec.adhkar[groupId] || typeof rec.adhkar[groupId] !== 'object') rec.adhkar[groupId] = {};
    const cur = clamp(Number(rec.adhkar[groupId][idx]) || 0, 0, tgt);
    const next = cur >= tgt ? 0 : cur + 1;
    rec.adhkar[groupId][idx] = next;
    // إتمام المجموعة يعلّم مهمة اليوم المقابلة (صباح/مساء)
    const taskId = groupId === 'sabah' ? 'sabah' : groupId === 'masa' ? 'masa' : null;
    const allDone = group.items.every((it, i) => Number(rec.adhkar[groupId][i] || 0) >= dhikrTarget(it));
    if (taskId && allDone && taskListFor(level()).some(t => t.id === taskId)) rec.v[taskId] = 1;
    markDirty(rec);
    buzz(next >= tgt ? [12, 40, 12] : 7);
    if (btn) {
      const done = next >= tgt;
      btn.classList.toggle('is-done', done);
      btn.setAttribute('aria-pressed', String(done));
      const cnt = $('[data-dhikr-count]', btn);
      if (cnt) cnt.innerHTML = done ? icon('check') + ' تمّ' : `${arNum(next)} / ${arNum(tgt)} · ${esc(item.count)}`;
    }
    const prog = document.querySelector(`[data-dhikr-progress="${groupId}"]`);
    if (prog) {
      const doneN = group.items.filter((it, i) => Number(rec.adhkar[groupId][i] || 0) >= dhikrTarget(it)).length;
      prog.textContent = `${arNum(doneN)}/${arNum(group.items.length)}`;
    }
    if (taskId && allDone) toast('تمّت مجموعة الأذكار، وعُلّمت في أعمال اليوم.', { type: 'good', icon: 'check', title: group.title });
    updateTodayUI();
    updateHeader();
  }

  function renderWird() {
    const dua = DUAS[dayOfYear(new Date()) % DUAS.length];
    const hourNow = new Date().getHours();
    const suggested = hourNow >= 5 && hourNow < 12 ? 'sabah' : hourNow >= 16 && hourNow < 21 ? 'masa' : 'nawm';
    const rec = todayRec() || {};
    const adh = rec.adhkar && typeof rec.adhkar === 'object' ? rec.adhkar : {};
    $('#view-wird').innerHTML = `
      <div class="date-line"><span class="date-main">وردك اليومي</span><span class="date-greg">﴿ وَاذْكُر رَّبَّكَ كَثِيرًا ﴾</span></div>
      ${tasbihCard()}

      <section class="card section dua-card">
        <span class="eyebrow">${icon('sparkle')} دعاء اليوم</span>
        <p class="dua-text">${esc(dua.text)}</p>
        <span class="dua-ref">${esc(dua.ref)}</span>
      </section>

      ${(() => {
        const a = ADHKAR.find(x => x.id === suggested);
        if (!a) return '';
        return `<section class="card section suggest-card"><span class="eyebrow">${icon('sun')} مقترح الآن</span><p class="small" style="margin-top:8px;line-height:2">وقت <b>${esc(a.title)}</b> — ${esc(a.time)}. ${arNum(a.items.filter((it, idx) => Number(adh[a.id] && adh[a.id][idx]) >= dhikrTarget(it)).length)} من ${arNum(a.items.length)} أذكار أُنجزت.</p><button type="button" class="chip-btn" data-act="open-dhikr" data-group="${a.id}">${icon('arrow')} افتح أذكار ${esc(a.title)}</button></section>`;
      })()}

      <div class="section">
        <div class="section-head"><h2 class="section-title">الأذكار</h2><span class="section-sub">اضغط كل ذكر لإتمام عدّه</span></div>
        ${ADHKAR.map(a => {
          const doneN = a.items.filter((it, idx) => Number(adh[a.id] && adh[a.id][idx]) >= dhikrTarget(it)).length;
          return `<details class="acc">
          <summary>
            <span class="acc-ico">${icon(a.icon)}</span>
            <span class="acc-titles"><b>${esc(a.title)}</b><span>${esc(a.time)} · <span data-dhikr-progress="${a.id}">${arNum(doneN)}/${arNum(a.items.length)}</span> أذكار تمّت</span></span>
            <span class="acc-arrow">${icon('chevron')}</span>
          </summary>
          <div class="acc-body">
            <div class="acc-actions"><button type="button" class="chip-btn" data-act="dhikr-reset" data-group="${a.id}">${icon('refresh')} تصفير تقدّمي</button></div>
            ${a.items.map((it, idx) => {
              const tgt = dhikrTarget(it);
              const cur = clamp(Number(adh[a.id] && adh[a.id][idx]) || 0, 0, tgt);
              const done = cur >= tgt;
              return `<button type="button" class="dhikr ${done ? 'is-done' : ''}" data-act="dhikr-tap" data-group="${a.id}" data-idx="${idx}" aria-pressed="${done}" aria-label="${done ? 'تمّ. اضغط للإعادة' : 'اضغط للعدّ'}">
              <div class="dhikr-text">${esc(it.text)}</div>
              <div class="dhikr-meta"><span class="dhikr-count" data-dhikr-count>${done ? icon('check') + ' تمّ' : `${arNum(cur)} / ${arNum(tgt)} · ${esc(it.count)}`}</span>${it.note ? `<span class="dhikr-note">${esc(it.note)}</span>` : ''}</div>
            </button>`;
            }).join('')}
          </div>
        </details>`;
        }).join('')}
      </div>

      <section class="card section">
        <span class="eyebrow">${icon('sparkle')} قيمة الأسبوع</span>
        <p class="small muted mt-8" style="line-height:2">${esc(getWeeklyValue().value.train)}</p>
        <button type="button" class="btn btn-sm btn-ghost mt-12" data-go="today">${icon('arrow')} عُد إلى أعمال اليوم</button>
      </section>
      <p class="center tiny muted" style="margin-top:18px;line-height:2">﴿ أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ ﴾</p>
    `;
    updateHeader();
  }

  function updateTasbihUI() {
    const { p, count } = getTasbih();
    const R = 94, C = 2 * Math.PI * R;
    const ratio = clamp(count / p.target, 0, 1);
    const b = $('#view-wird [data-tasbih-count]');
    if (b) b.textContent = arNum(count);
    const br = $('#view-wird .tasbih-ring .br');
    if (br) br.style.strokeDashoffset = String(C * (1 - ratio));
    const done = $('#view-wird [data-tasbih-done]');
    if (done) done.textContent = count >= p.target ? 'تمّ وردك، تقبّل الله' : '';
    const hint = $('#view-wird [data-tasbih-hint]');
    if (hint) hint.textContent = count >= p.target ? 'أتممتَ الورد — اضغط «إعادة»' : `من ${arNum(p.target)} — اضغط للتسبيح`;
    const statsEl = $('#view-wird [data-tasbih-stats]');
    if (statsEl) statsEl.innerHTML = `<span>جولة: ${arNum(Number(state.tasbih.rounds) || 0)}</span><span>اليوم: ${arNum(Number(state.tasbih.totalToday) || 0)}</span><span>الكل: ${arNum(Number(state.tasbih.totalAll) || 0)}</span>`;
    const tap = $('#view-wird .tasbih-tap');
    if (tap) {
      tap.setAttribute('aria-label', `سبّح — ${p.phrase} — ${arNum(count)} من ${arNum(p.target)}`);
      tap.classList.remove('bump');
      void tap.offsetWidth;
      tap.classList.add('bump');
    }
    $$('#view-wird .tasbih-presets .chip').forEach(chip => {
      const on = chip.getAttribute('data-preset') === p.id;
      chip.classList.toggle('on', on);
      chip.setAttribute('aria-pressed', String(on));
    });
  }

  function toggleDhikr(group, index) {
    if (!group) return;
    const idx = Number(index);
    if (!state.settings.dhikrProgress) state.settings.dhikrProgress = {};
    const arr = state.settings.dhikrProgress[group] || (state.settings.dhikrProgress[group] = []);
    const at = arr.indexOf(idx);
    if (at >= 0) arr.splice(at, 1); else arr.push(idx);
    arr.sort((a, b) => a - b);
    save();
    const row = $(`[data-dhikr-group="${group}"][data-dhikr-index="${idx}"]`);
    if (row) {
      const done = at < 0;
      row.classList.toggle('is-done', done);
      const btn = row.querySelector('.dhikr-check');
      if (btn) { btn.setAttribute('aria-pressed', String(done)); btn.setAttribute('aria-label', done ? 'تمّ — اضغط للإلغاء' : 'علّم تم'); }
    }
    const a = ADHKAR.find(x => x.id === group);
    const prog = $(`[data-dhikr-prog="${group}"]`);
    if (prog && a) prog.textContent = `${arNum(arr.length)}/${arNum(a.items.length)}`;
    buzz(at < 0 ? 10 : 6);
  }

  function resetDhikr(group) {
    if (!group) return;
    if (!state.settings.dhikrProgress) state.settings.dhikrProgress = {};
    state.settings.dhikrProgress[group] = [];
    const rec = ensureDay();
    if (rec.adhkar && typeof rec.adhkar === 'object') rec.adhkar[group] = {};
    markDirty(rec);
    save();
    renderWird();
    toast('تمّ تصفير تقدّم هذا الباب.', { icon: 'refresh' });
  }

  function openDhikr(group) {
    const a = ADHKAR.find(x => x.id === group);
    if (!a) return;
    const d = $(`[data-dhikr-group="${group}"]`) || $(`[data-act="dhikr-tap"][data-group="${group}"]`);
    if (d) {
      const det = d.closest('details');
      if (det) det.open = true;
      d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function dayDetail(key) {
    if (!key) return;
    const rec = state.days[key] || {};
    const tr = rec && rec.updated;
    const d = parseKey(key);
    const mm = rec.muhasabah || {};
    const tad = rec.tadabbur || {};
    const c = calcScore(rec && tr ? rec : { v: {}, level: rec.level || state.level });
    const done = taskListFor(LEVELS[clamp(rec.level || state.level, 0, LEVEL_LAST)]).filter(t => Number(rec && rec.v ? rec.v[t.id] : 0) >= targetOf(t));
    const body = !tr
      ? `<div class="empty-state">${icon('info')}<div>لا محاسبة مسجلة في ${esc(weekdayName(d))} ${esc(gregorianDate(d))}.<br>ابدأ من اليوم.</div></div>`
      : `<div class="stats-grid" style="margin-bottom:12px">
          <div class="stat"><b>${pct(rec.score || 0)}<small>٪</small></b><span>إنجاز اليوم</span></div>
          <div class="stat"><b>${arNum(c.done)}<small> / ${arNum(c.tasks)}</small></b><span>أعمال منجزة</span></div>
          <div class="stat"><b>${arNum(Number(rec.v && rec.v.quran) || 0)}<small> صفحة</small></b><span>ورد القرآن</span></div>
          <div class="stat"><b>${arNum((rec.level || 0) + 1)}</b><span>المستوى</span></div>
        </div>
        ${mm.nima ? `<p class="entry-line"><b>نعمة:</b> ${esc(mm.nima)}</p>` : ''}
        ${mm.istighfar ? `<p class="entry-line"><b>استغفار:</b> ${esc(mm.istighfar)}</p>` : ''}
        ${mm.ghad ? `<p class="entry-line"><b>غدًا:</b> ${esc(mm.ghad)}</p>` : ''}
        ${tad.ayah || tad.text ? `<p class="entry-line"><b>تدبّر:</b> ${esc(tad.ayah || '')} ${tad.text ? '— ' + esc(tad.text) : ''}</p>` : ''}
        ${rec.note ? `<p class="entry-line"><b>خاطرة:</b> ${esc(rec.note)}</p>` : ''}
        ${done.length ? `<p class="tiny muted mt-8">أنجزت: ${done.map(t => esc(t.label)).join(' · ')}</p>` : ''}`;
    openModal({
      title: `${esc(weekdayName(d))} · ${esc(gregorianDate(d))}`,
      sub: esc(hijriDate(d)),
      body,
      actions: [{ label: 'إغلاق', gold: true }]
    });
  }

  /* ============================ عرض: المحاسبة ============================ */
  function firstRecordKey() {
    const keys = Object.keys(state.days).filter(k => state.days[k] && state.days[k].updated).sort();
    return keys.length ? keys[0] : state.profile.started;
  }

  function heatCell(key, todayK) {
    const floor = firstRecordKey();
    const rec = key >= floor ? state.days[key] : null;
    let cls = '';
    if (rec && rec.updated) {
      const s = rec.score || 0;
      cls = s >= 0.8 ? 'l4' : s >= 0.6 ? 'l3' : s >= 0.4 ? 'l2' : 'l1';
    }
    const title = rec && rec.updated
      ? `${gregorianDate(parseKey(key))} — ${pct(rec.score)}٪`
      : gregorianDate(parseKey(key));
    return `<button type="button" class="hm-cell ${cls} ${key === todayK ? 'today' : ''}" data-act="open-day" data-day="${key}" title="${esc(title)}" aria-label="${esc(title)} — عرض اليوم وتعديله"></button>`;
  }

  function insightsHTML() {
    const ins = taskInsights();
    if (!ins.weakest) return '';
    const row = (m, label, ico, cls) => m ? `<div class="insight-row"><span class="ins-ico ${cls || ''}">${icon(ico)}</span><div><b>${label}: ${esc(m.label)}</b><span>أُنجز ${arNum(m.done)} من ${arNum(m.tracked)} يومًا مسجّلًا${m.unit ? ' · الوحدة: ' + esc(m.unit) : ''}</span></div><span class="ins-pct">${pct(m.ratio)}٪</span></div>` : '';
    return `<section class="card section">
      <span class="eyebrow">${icon('sparkle')} رؤى آخر ٣٠ يومًا</span>
      ${row(ins.strongest, 'أقوى أعمالك', 'star', '')}
      ${row(ins.weakest, 'أكثر عمل تتركه', 'info', 'down')}
      <p class="tiny muted mt-8">ركّز هذا الأسبوع على العمل الأضعف بخطوة صغيرة واحدة، دون إهمال الفرائض.</p>
    </section>`;
  }

  function renderJournal() {
    const stats = calcStats();
    const todayK = todayKey();
    const rec = todayRec() || { muhasabah: {}, note: '', tadabbur: {} };
    const written = Object.keys(state.days).filter(k => state.days[k] && state.days[k].updated).length;
    const m = rec.muhasabah || {};
    const query = (state._journalQuery || '').trim().toLowerCase();

    // خريطة الحرارة: 13 أسبوعًا
    const today = new Date();
    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - weekdayIndex(today));
    const cells = [];
    for (let w = 12; w >= 0; w--) {
      for (let d = 0; d < 7; d++) {
        const day = new Date(startOfWeek);
        day.setDate(startOfWeek.getDate() - w * 7 + d);
        const k = keyOf(day);
        cells.push(k > todayK ? `<span class="hm-cell empty"></span>` : heatCell(k, todayK));
      }
    }

    const entries = Object.keys(state.days)
      .filter(k => state.days[k] && state.days[k].updated)
      .sort().reverse()
      .map(k => ({ k, r: state.days[k] }))
      .filter(x => {
        const r = x.r;
        return (r.note && r.note.trim()) || (r.tadabbur && (r.tadabbur.text || r.tadabbur.ayah)) ||
          (r.muhasabah && (r.muhasabah.nima || r.muhasabah.istighfar || r.muhasabah.ghad));
      })
      .filter(x => {
        if (!query) return true;
        const hay = [x.r.note, x.r.tadabbur?.text, x.r.tadabbur?.ayah, x.r.muhasabah?.nima, x.r.muhasabah?.istighfar, x.r.muhasabah?.ghad, x.k]
          .filter(Boolean).join(' ').toLowerCase();
        return hay.includes(query);
      })
      .slice(0, 30);

    $('#view-journal').innerHTML = `
      <div class="date-line"><span class="date-main">محاسبة النفس</span><span class="date-greg">حَاسِبُوا أَنْفُسَكُمْ قَبْلَ أَنْ تُحَاسَبُوا</span></div>

      <div class="stats-grid">
        <div class="stat"><b>${arNum(stats.totalDays)}<small> يوم</small></b><span>أيام المحاسبة</span></div>
        <div class="stat"><b>${pct(stats.rate30)}<small>٪</small></b><span>نجاح آخر ٣٠ يومًا${stats.prevRate30 ? ` (السابق ${pct(stats.prevRate30)}٪)` : ''}</span></div>
        <div class="stat"><b>${arNum(stats.best)}<small> يوم</small></b><span>أطول سلسلة</span></div>
        <div class="stat"><b>${arNum(stats.totalPages)}<small> صفحة</small></b><span>ورد القرآن</span></div>
      </div>
      ${insightsHTML()}

      <section class="card section">
        <div class="row-between" style="margin-bottom:12px">
          <span class="eyebrow">${icon('calendar')} آخر ١٣ أسبوعًا</span>
          <span class="tiny muted">${arNum(stats.current)} يوم متتالٍ</span>
        </div>
        <div class="heatmap-wrap">
          <div class="hm-flex">
            <div class="hm-days"><span>س</span><span>ح</span><span>ن</span><span>ث</span><span>ر</span><span>خ</span><span>ج</span></div>
            <div class="heatmap">${cells.join('')}</div>
          </div>
        </div>
        <div class="hm-legend">
          <span>أقل</span><span class="hm-cell"></span><span class="hm-cell l1"></span><span class="hm-cell l2"></span><span class="hm-cell l3"></span><span class="hm-cell l4"></span><span>أكثر</span>
        </div>
      </section>

      <section class="card section">
        <span class="eyebrow">${icon('notebook')} وقفة اليوم</span>
        <p class="small muted" style="margin:6px 0 14px">ثلاثة أسئلة قصيرة، تُغلق بها يومك بصدق.</p>
        <div style="display:flex;flex-direction:column;gap:12px">
          <div><label class="label" for="jNima">ما أنعم الله به عليّ اليوم؟</label>
            <textarea class="textarea" id="jNima" data-field="j-nima" placeholder="نعمةٌ أشكر الله عليها…" style="min-height:72px">${esc(m.nima)}</textarea></div>
          <div><label class="label" for="jIstighfar">مِمّ أستغفر الله اليوم؟</label>
            <textarea class="textarea" id="jIstighfar" data-field="j-istighfar" placeholder="تقصيرٌ أعترف به وأتوب منه…" style="min-height:72px">${esc(m.istighfar)}</textarea></div>
          <div><label class="label" for="jGhad">ما الذي سأفعله غدًا؟</label>
            <textarea class="textarea" id="jGhad" data-field="j-ghad" placeholder="خطوةٌ واحدة صغيرة، صادقة…" style="min-height:72px">${esc(m.ghad)}</textarea></div>
          <div><label class="label" for="jNote">وقفة حرّة</label>
            <textarea class="textarea" id="jNote" data-field="j-note" placeholder="ما في قلبك الآن…" style="min-height:72px">${esc(rec.note || '')}</textarea></div>
        </div>
        <div class="row-between mt-8"><span class="save-hint" data-save-hint="journal">${icon('check')} يُحفظ تلقائيًا</span><span class="tiny muted">لا يراه أحد</span></div>
      </section>

      <div class="section">
        <div class="section-head"><h2 class="section-title">وقفاتك السابقة</h2><span class="section-sub">${arNum(written)} سجل</span></div>
        <div style="display:flex;gap:7px;margin-bottom:12px">
          <input class="input" id="journalSearch" type="search" value="${esc(state._journalQuery || '')}" placeholder="ابحث في وقفاتك كلمة… (مثال: صبر)" />
          ${state._journalQuery ? `<button type="button" class="chip-btn" data-act="journal-clear">مسح</button>` : ''}
          <button type="button" class="chip-btn" data-act="weekly-report">${icon('calendar')} تقرير الأسبوع</button>
        </div>
        <div class="entries">
          ${entries.length ? entries.map(({ k, r }) => {
            const mm = r.muhasabah || {};
            const tad = r.tadabbur || {};
            return `<article class="entry">
              <div class="entry-head">
                <span class="entry-date">${esc(weekdayName(parseKey(k)))} ${esc(hijriDate(parseKey(k)))}</span>
                <span class="entry-score">${pct(r.score || 0)}٪ · المستوى ${arNum((r.level || 0) + 1)}</span>
              </div>
              <button type="button" class="chip-btn mb-8" data-act="open-day" data-day="${k}">${icon('edit')} عرض اليوم وتعديل أعماله</button>
              ${mm.nima ? `<p class="entry-line"><b>نعمة:</b> ${esc(mm.nima)}</p>` : ''}
              ${mm.istighfar ? `<p class="entry-line"><b>استغفار:</b> ${esc(mm.istighfar)}</p>` : ''}
              ${mm.ghad ? `<p class="entry-line"><b>غدًا:</b> ${esc(mm.ghad)}</p>` : ''}
              ${tad.ayah || tad.text ? `<p class="entry-line"><b>تدبّر:</b> ${esc(tad.ayah || '')} ${tad.text ? '— ' + esc(tad.text) : ''}</p>` : ''}
              ${r.note ? `<p class="entry-line"><b>خاطرة:</b> ${esc(r.note)}</p>` : ''}
            </article>`;
          }).join('') : `<div class="card"><div class="empty-state">${icon('notebook')}<div>لم تكتب وقفةً بعد.<br>اجلس دقيقةً واحدة، واكتب بصدق.</div></div></div>`}
        </div>
      </div>
      <p class="center tiny muted" style="margin-top:18px;line-height:2">﴿ يَوْمَئِذٍ تُعْرَضُونَ لَا تَخْفَىٰ مِنكُمْ خَافِيَةٌ ﴾</p>
    `;
    const searchEl = $('#journalSearch');
    if (searchEl) {
      searchEl.addEventListener('input', () => {
        state._journalQuery = searchEl.value;
        const pos = searchEl.selectionStart;
        renderJournal();
        const el2 = $('#journalSearch');
        if (el2) { el2.focus(); el2.setSelectionRange(pos, pos); }
      });
    }
    updateHeader();
  }

  function weeklyReportData() {
    const days = [];
    for (let i = 6; i >= 0; i--) days.push(addDays(todayKey(), -i));
    let tracked = 0, success = 0, pages = 0;
    days.forEach(k => {
      const r = state.days[k];
      if (r && r.updated) { tracked++; if (r.score >= PROGRAM.dayThreshold) success++; pages += Number(r.v && r.v.quran) || 0; }
    });
    return { days, tracked, success, pages, rate: tracked ? success / tracked : 0 };
  }

  function weeklyReportModal() {
    const w = weeklyReportData();
    const rows = w.days.map(k => {
      const r = state.days[k];
      const sc = r && r.updated ? Math.round((r.score || 0) * 100) : null;
      return `<div class="report-row"><span>${esc(weekdayName(parseKey(k)).slice(0, 4))} <small>${esc(k)}</small></span><b>${sc === null ? '—' : pct(r.score) + '٪'}</b></div>`;
    }).join('');
    openModal({
      title: 'تقرير آخر ٧ أيام',
      sub: 'ملخص وقفاتك هذا الأسبوع',
      body: `<div class="stats-grid" style="margin-bottom:14px">
        <div class="stat"><b>${arNum(w.tracked)}<small> يوم</small></b><span>أيام مسجّلة</span></div>
        <div class="stat"><b>${pct(w.rate)}<small>٪</small></b><span>نجاح هذا الأسبوع</span></div>
        <div class="stat"><b>${arNum(w.success)}</b><span>أيام ناجحة</span></div>
        <div class="stat"><b>${arNum(w.pages)}<small> صفحة</small></b><span>ورد القرآن</span></div>
      </div>${rows}
        <p class="small muted center mt-12" style="line-height:2">﴿ وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا ﴾<br>اثبت، فالأسبوع القادم أفضل إن شاء الله.</p>`,
      actions: [
        { label: 'إغلاق', ghost: true },
        { label: 'حمّل النص', gold: true, fn: () => { exportReport(); return false; } }
      ]
    });
  }

  function exportReport() {
    const w = weeklyReportData();
    const lines = [
      'تقرير أسبوعي — وقفة مع النفس',
      'الأسبوع المنتهي في ' + gregorianDate(new Date()),
      '',
      `أيام مسجلة: ${w.tracked} · ناجحة: ${w.success} · نسبة النجاح: ${Math.round(w.rate * 100)}٪ · صفحات القرآن: ${w.pages}`,
      ''
    ];
    w.days.forEach(k => {
      const r = state.days[k];
      const sc = r && r.updated ? Math.round((r.score || 0) * 100) + '٪' : '—';
      lines.push(k + ' — ' + sc + (r && r.v && r.v.quran ? ' · ' + r.v.quran + ' صفحة' : ''));
      if (r) {
        const mm = r.muhasabah || {}, tad = r.tadabbur || {};
        if (mm.nima) lines.push('  نعمة: ' + mm.nima);
        if (mm.istighfar) lines.push('  استغفار: ' + mm.istighfar);
        if (mm.ghad) lines.push('  غدًا: ' + mm.ghad);
        if (tad.text) lines.push('  تدبّر: ' + tad.text);
        if (r.note) lines.push('  خاطرة: ' + r.note);
      }
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'waqfa-week-' + todayKey() + '.txt';
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 500);
    toast('حُمّل تقرير الأسبوع النصي.', { type: 'good', icon: 'download' });
  }

  /* ============================ عرض: الإعدادات ============================ */
  function backupStatusHTML() {
    const last = state.meta && state.meta.lastExport;
    if (!last) return `<p class="tiny mt-8" style="color:var(--gold-hi)">لم تُصدّر نسخة احتياطية بعد. يُنصح بتصدير أول نسخة الآن.</p>`;
    const age = diffDays(todayKey(), last);
    if (age > 30) return `<p class="tiny mt-8" style="color:var(--gold-hi)">آخر نسخة احتياطية قبل ${arNum(age)} يومًا (${esc(gregorianDate(parseKey(last)))}). جدّدها من فضلك.</p>`;
    return `<p class="tiny muted mt-8">آخر نسخة احتياطية: ${esc(gregorianDate(parseKey(last)))}</p>`;
  }

  const BACKUP_REASON_LABEL = { auto: 'تلقائية', 'pre-import': 'قبل استيراد', 'pre-reset': 'قبل تصفير', 'pre-restore': 'قبل استعادة', export: 'عند التصدير', manual: 'يدوية' };
  function localBackupsHTML() {
    const list = loadLocalBackups();
    if (!list.length) return `<p class="tiny muted mt-8">لا توجد نسخ احتياطية محلية بعد. تُنشأ تلقائيًا مرة في اليوم، وأيضًا قبل أي استيراد أو تصفير.</p>
      <div class="btn-row mt-8">
        <button type="button" class="btn btn-sm btn-ghost" data-act="create-local-backup">${icon('download')} نسخة محلية الآن</button>
      </div>`;
    return `<div class="mt-8" style="display:flex;flex-direction:column;gap:6px">
      ${list.map(b => {
        const label = BACKUP_REASON_LABEL[b.reason] || b.reason;
        const when = b.createdAt ? new Date(b.createdAt) : null;
        const whenStr = when ? esc(gregorianDate(when)) + ' · ' + esc(pad(when.getHours()) + ':' + pad(when.getMinutes())) : '';
        const days = b.state && b.state.days ? Object.keys(b.state.days).length : 0;
        const lvl = b.state ? (Number(b.state.level) || 0) + 1 : '';
        return `<div class="backup-row">
          <span class="r-txt"><b>${esc(label)}</b><span>${esc(whenStr)} — ${arNum(days)} يومًا · مستوى ${arNum(lvl)}</span></span>
          <button type="button" class="btn btn-sm btn-ghost" data-act="restore-backup" data-id="${esc(b.id)}">استعادة</button>
        </div>`;
      }).join('')}
    </div>
    <div class="btn-row mt-8">
      <button type="button" class="btn btn-sm btn-ghost" data-act="create-local-backup">${icon('download')} نسخة محلية الآن</button>
      <button type="button" class="btn btn-sm btn-danger" data-act="clear-local-backups">${icon('trash')} حذف النسخ</button>
    </div>`;
  }
  function restoreLocalBackup(id) {
    const list = loadLocalBackups();
    const b = list.find(x => x.id === id);
    if (!b || !b.state) { toast('النسخة غير موجودة.', { type: 'bad' }); return; }
    confirmModal({
      title: 'استعادة النسخة الاحتياطية',
      sub: 'سيُستبدل سجلك الحالي بالنسخة المختارة. تُحفظ نسخة من السجل الحالي قبل الاستعادة.',
      body: `<p class="small muted">النسخة: <b>${esc(BACKUP_REASON_LABEL[b.reason] || b.reason)}</b> — ${arNum(b.state.days ? Object.keys(b.state.days).length : 0)} يومًا — مستوى ${arNum((Number(b.state.level) || 0) + 1)}.</p>`,
      confirmText: 'استعد',
      onConfirm: () => {
        createLocalBackup('pre-restore');
        const d = defaultState();
        const merged = Object.assign(d, b.state);
        merged.profile = Object.assign(d.profile, b.state.profile || {});
        merged.settings = Object.assign(d.settings, b.state.settings || {});
        merged.settings.reminders = sanitizeReminders(merged.settings.reminders);
        if (merged.settings.digits !== 'western' && merged.settings.digits !== 'arabic') merged.settings.digits = 'arabic';
        if (merged.settings.asrMadhab !== 'hanafi') merged.settings.asrMadhab = 'shafi';
        if (merged.settings.pinHash && typeof merged.settings.pinHash !== 'string') merged.settings.pinHash = null;
        const mloc = merged.settings.location;
        merged.settings.location = mloc && isFinite(Number(mloc.lat)) && isFinite(Number(mloc.lng)) && Math.abs(Number(mloc.lat)) <= 90 && Math.abs(Number(mloc.lng)) <= 180
          ? { lat: Number(mloc.lat), lng: Number(mloc.lng) } : null;
        if (!merged.quran || typeof merged.quran !== 'object') merged.quran = { page: 1, dayKey: todayKey(), dayStartPage: 1 };
        merged.quran.page = clamp(Math.round(Number(merged.quran.page) || 1), 1, 604);
        merged.quran.dayStartPage = clamp(Math.round(Number(merged.quran.dayStartPage) || merged.quran.page), 1, 604);
        if (!merged.tasbih || typeof merged.tasbih !== 'object') merged.tasbih = { preset: 'subhan', count: 0, counts: {}, dayCounts: {}, day: todayKey() };
        if (!merged.tasbih.counts || typeof merged.tasbih.counts !== 'object') merged.tasbih.counts = {};
        if (!merged.tasbih.dayCounts || typeof merged.tasbih.dayCounts !== 'object') merged.tasbih.dayCounts = {};
        merged.level = clamp(Number(merged.level) || 0, 0, LEVEL_LAST);
        state = merged;
        ensureScores();
        save();
        applyTheme();
        renderView(currentView);
        updateHeader();
        toast('استُعيدت النسخة بنجاح.', { type: 'good', title: 'تمّ' });
      }
    });
  }

  function useMyLocation() {
    if (!('geolocation' in navigator)) { toast('المتصفح لا يدعم تحديد الموقع هنا.', { type: 'bad', title: 'تعذّر' }); return; }
    toast('جارٍ تحديد موقعك على جهازك…', { icon: 'mosque' });
    navigator.geolocation.getCurrentPosition(pos => {
      state.settings.location = { lat: Number(pos.coords.latitude.toFixed(4)), lng: Number(pos.coords.longitude.toFixed(4)) };
      save();
      renderView('settings');
      toast('حُفظ موقعك محليًا. تظهر المواقيت الآن في صفحة اليوم.', { type: 'good', title: 'تمّ', icon: 'mosque' });
    }, () => toast('لم يُسمح بتحديد الموقع. يمكنك إبقاء التذكيرات اليدوية كما هي.', { type: 'bad', title: 'تعذّر' }), { timeout: 12000, maximumAge: 600000 });
  }

  function syncPrayerReminders() {
    const list = prayerListFor(new Date());
    if (!list) return;
    const byId = { fajr: 'fajr', dhuhr: 'dhuhr', asr: 'asr', maghrib: 'maghrib', isha: 'isha' };
    let changed = 0;
    list.forEach(p => {
      if (!byId[p.id]) return;
      const r = state.settings.reminders.find(x => x.id === byId[p.id]);
      if (r) { r.time = fmtClock(p.date); changed += 1; }
    });
    save();
    renderView('settings');
    toast(changed ? `تمت مزامنة أوقات ${arNum(changed)} تذكيرات صلاة مع مواقيت اليوم.` : 'لم توجد تذكيرات صلوات لمزامنتها.', { type: 'good', icon: 'bell', title: 'تمّ' });
  }

  /* ---------- القفل المحلي ---------- */
  function hashPin(pin) {
    let h = 0x811c9dc5;
    const s = 'waqfa::' + String(pin);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return 'fnv:' + h.toString(16);
  }

  function isPinLocked() {
    if (!state.settings.pinHash) return false;
    try { return sessionStorage.getItem('waqfa.unlocked') !== '1'; } catch (e) { return true; }
  }

  function setUnlocked(v) {
    try { if (v) sessionStorage.setItem('waqfa.unlocked', '1'); else sessionStorage.removeItem('waqfa.unlocked'); } catch (e) { /* تجاهل */ }
  }

  function renderLock() {
    const onb = $('#onboarding');
    onb.hidden = false;
    $('#app').setAttribute('aria-hidden', 'true');
    onb.innerHTML = `<div class="lock-inner">
      <div class="ob-mark">${icon('lock')}</div>
      <h1 class="ob-title" style="font-size:32px">وَقْفَة</h1>
      <p class="ob-body">التطبيق مقفل. أدخل الرقم السري للمتابعة.<br><span class="tiny">بياناتك لم تغادر جهازك.</span></p>
      <div class="ob-field">
        <label class="label" for="lockPin">الرقم السري</label>
        <input class="input lock-pin" id="lockPin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="••••" />
      </div>
      <div class="ob-actions"><button type="button" class="btn btn-gold btn-block" data-act="unlock">${icon('lock')} فتح</button></div>
      <p class="ob-note">نسيت الرقم؟ أعد فتح المتصفح من وضع التصفح الخاص أو امسح بيانات الموقع لبدء جديد — تُفقد البيانات المحلية حينها.</p>
    </div>`;
    setTimeout(() => { const el = $('#lockPin'); if (el) el.focus({ preventScroll: true }); }, 60);
  }

  function lockNow() {
    if (!state.settings.pinHash) return;
    setUnlocked(false);
    renderLock();
  }

  function tryUnlock() {
    const el = $('#lockPin');
    const pin = el ? el.value.trim() : '';
    if (state.settings.pinHash && hashPin(pin) === state.settings.pinHash) {
      setUnlocked(true);
      $('#onboarding').hidden = true;
      $('#app').removeAttribute('aria-hidden');
      buzz([12, 50, 12]);
      if (!window.__waqfaStarted) startApp();
      else { renderView(currentView); updateHeader(); }
      toast('مرحبًا بعودتك. تقبّل الله منك.', { type: 'good', icon: 'sparkle' });
    } else {
      buzz([40, 60, 40]);
      toast('الرقم غير صحيح. حاول مرة أخرى.', { type: 'bad', icon: 'lock', title: 'تعذّر الفتح' });
      if (el) { el.value = ''; el.focus({ preventScroll: true }); }
    }
  }

  function pinSetModal() {
    openModal({
      title: state.settings.pinHash ? 'تغيير الرقم السري' : 'تعيين رقم سري',
      sub: 'من ٤ إلى ٦ أرقام. يُطلب عند فتح التطبيق وبعد إغلاقه أكثر من دقيقة.',
      body: `<label class="label" for="pinNew">الرقم السري الجديد</label><input class="input lock-pin" id="pinNew" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" placeholder="••••" />`,
      actions: [
        { label: 'إلغاء', ghost: true },
        { label: 'حفظ', gold: true, fn: () => {
          const el = document.getElementById('pinNew');
          const pin = el ? el.value.trim() : '';
          if (!/^\d{4,6}$/.test(pin)) { toast('يجب أن يكون الرقم من ٤ إلى ٦ أرقام.', { type: 'bad', title: 'تنبيه' }); return false; }
          state.settings.pinHash = hashPin(pin);
          setUnlocked(true);
          save();
          renderView('settings');
          toast('فُعّل القفل المحلي.', { type: 'good', icon: 'lock', title: 'تمّ' });
        } }
      ]
    });
    setTimeout(() => { const el = document.getElementById('pinNew'); if (el) el.focus({ preventScroll: true }); }, 80);
  }

  function copyShareLink() {
    const url = 'https://fathi123-max.github.io/waqfa/';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url)
        .then(() => toast('نُسخ رابط البرنامج. شاركه مع من تحب.', { type: 'good', icon: 'sparkle', title: 'تمّ' }))
        .catch(() => toast(url, { icon: 'info', title: 'رابط البرنامج', duration: 7000 }));
    } else {
      toast(url, { icon: 'info', title: 'رابط البرنامج', duration: 7000 });
    }
  }

  function shareApp() {
    const url = 'https://fathi123-max.github.io/waqfa/';
    const text = 'وَقْفة — وقفة مع النفس: برنامج عربي مجاني لمحاسبة النفس، يعمل دون اتصال ويحفظ بياناتك على جهازك فقط.';
    if (navigator.share) {
      navigator.share({ title: 'وَقْفة — وقفة مع النفس', text: text, url: url })
        .catch(err => { if (!err || err.name !== 'AbortError') copyShareLink(); });
    } else {
      copyShareLink();
    }
  }

  function renderSettings() {
    const perm = notifyPermission();
    const permLabel = perm === 'granted' ? 'مفعّلة' : perm === 'denied' ? 'مرفوضة من المتصفح' : perm === 'unsupported' ? 'غير مدعومة هنا' : 'تحتاج إذنًا';
    const installable = !!deferredInstall;
    $('#view-settings').innerHTML = `
      <div class="date-line"><span class="date-main">الإعدادات</span><span class="date-greg">كل شيء في جهازك</span></div>

      <section class="card gold-edge">
        <span class="eyebrow">${icon('user')} حسابك</span>
        <label class="label mt-8" for="profileName">الاسم (يظهر لك فقط)</label>
        <input class="input" id="profileName" data-field="profile-name" value="${esc(state.profile.name)}" placeholder="اكتب اسمك…" maxlength="40" />
        <div class="row-between mt-12">
          <span class="tiny muted">بدأت المسار في ${esc(gregorianDate(parseKey(state.profile.started)))}</span>
          <span class="tiny muted">المستوى ${arNum(level().id)}</span>
        </div>
      </section>

      <section class="card section">
        <span class="eyebrow">${icon('sun')} المظهر</span>
        <div class="seg mt-8">
          <button type="button" class="${state.settings.theme === 'dark' ? 'on' : ''}" data-act="theme" data-theme-set="dark">ليلي</button>
          <button type="button" class="${state.settings.theme === 'auto' ? 'on' : ''}" data-act="theme" data-theme-set="auto">تلقائي</button>
          <button type="button" class="${state.settings.theme === 'light' ? 'on' : ''}" data-act="theme" data-theme-set="light">نهاري</button>
        </div>
        <p class="tiny muted" style="margin-top:10px;line-height:1.9">حجم الخط</p>
        <div class="seg mt-4">
          <button type="button" class="${state.settings.fontScale === 0.92 ? 'on' : ''}" data-act="font-size" data-scale="0.92">صغير</button>
          <button type="button" class="${!state.settings.fontScale || state.settings.fontScale === 1 ? 'on' : ''}" data-act="font-size" data-scale="1">افتراضي</button>
          <button type="button" class="${state.settings.fontScale === 1.12 ? 'on' : ''}" data-act="font-size" data-scale="1.12">كبير</button>
          <button type="button" class="${state.settings.fontScale === 1.26 ? 'on' : ''}" data-act="font-size" data-scale="1.26">أكبر</button>
        </div>
        <div class="setting-row" style="margin-top:12px">
          <div class="setting-txt"><b>اهتزاز اللمس</b><span>يُعطيك إحساسًا عند إنجاز عمل.</span></div>
          <label class="switch"><input type="checkbox" data-comfort="haptics" ${state.settings.haptics ? 'checked' : ''} aria-label="اهتزاز اللمس" /><span class="track"></span></label>
        </div>
        <div class="setting-row">
          <div class="setting-txt"><b>صوت النقرة</b><span>طقطقة خفيفة عند العدّ والتسبيح.</span></div>
          <label class="switch"><input type="checkbox" data-comfort="tapSound" ${state.settings.tapSound ? 'checked' : ''} aria-label="صوت النقرة" /><span class="track"></span></label>
        </div>
        <span class="label mt-12">الأرقام</span>
        <div class="seg">
          <button type="button" class="${state.settings.digits !== 'western' ? 'on' : ''}" data-act="digits-set" data-digits="arabic">عربية ٠١٢</button>
          <button type="button" class="${state.settings.digits === 'western' ? 'on' : ''}" data-act="digits-set" data-digits="western">غربية 012</button>
        </div>
      </section>

      <section class="card section">
        <span class="eyebrow">${icon('mosque')} مواقيت الصلاة</span>
        <p class="tiny muted" style="margin-top:6px;line-height:1.9">تُحسب المواقيت محليًا من موقعك دون إرساله إلى أي خادم، وتظهر في صفحة اليوم مع العدّ التنازلي.</p>
        ${state.settings.location ? `<div class="row-between mt-8"><span class="tiny muted">الموقع: خط ${arNum(state.settings.location.lat.toFixed(2))}° · طول ${arNum(state.settings.location.lng.toFixed(2))}°</span><button type="button" class="chip-btn" data-act="clear-location">مسح</button></div>` : `<button type="button" class="btn btn-sm btn-gold mt-12" data-act="use-location">${icon('mosque')} استخدام موقعي الحالي</button>`}
        <span class="label mt-12">حساب العصر</span>
        <div class="seg">
          <button type="button" class="${state.settings.asrMadhab !== 'hanafi' ? 'on' : ''}" data-act="asr-set" data-madhab="shafi">شافعي</button>
          <button type="button" class="${state.settings.asrMadhab === 'hanafi' ? 'on' : ''}" data-act="asr-set" data-madhab="hanafi">حنفي</button>
        </div>
        ${state.settings.location ? `<button type="button" class="btn btn-sm btn-ghost btn-block mt-12" data-act="sync-prayer-reminders">${icon('bell')} مزامنة أوقات تذكيرات الصلوات مع المواقيت</button>` : ''}
      </section>

      <section class="card section">
        <div class="row-between">
          <span class="eyebrow">${icon('bell')} التذكيرات</span>
          <span class="tiny muted">${permLabel}</span>
        </div>
        <p class="tiny muted" style="margin-top:6px;line-height:1.9">تذكيرات لطيفة تُعيدك إلى وردك. تعمل عند فتح التطبيق أو تثبيته، وتحتاج إذن الإشعارات.</p>
        <div class="setting-row">
          <div class="setting-ico">${icon('bell')}</div>
          <div class="setting-txt"><b>إشعارات النظام</b><span>${perm === 'granted' ? 'ستصلك التذكيرات كإشعارات.' : 'اسمح بالإشعارات لتصل حتى خارج التطبيق.'}</span></div>
          <button type="button" class="btn btn-sm ${perm === 'granted' ? 'btn-ghost' : 'btn-gold'}" data-act="${perm === 'granted' ? 'test-notify' : 'enable-notify'}">${perm === 'granted' ? 'تجربة' : 'تمكين'}</button>
        </div>
        <div class="mt-8">
          ${state.settings.reminders.map(r => `<div class="reminder-row">
            <select class="timeinput" data-rem-time="${esc(r.id)}" aria-label="وقت تذكير ${esc(r.title)}">${reminderTimeOptions(r.time)}</select>
            <span class="r-txt"><b>${esc(r.title)}</b><span>${esc(r.body)}</span></span>
            <label class="switch" title="تشغيل/إيقاف">
              <input type="checkbox" data-rem-toggle="${esc(r.id)}" ${r.enabled ? 'checked' : ''} aria-label="تشغيل تذكير ${esc(r.title)}" />
              <span class="track"></span>
            </label>
            <button type="button" class="r-del" data-act="del-reminder" data-id="${esc(r.id)}" aria-label="حذف التذكير">${icon('x')}</button>
          </div>`).join('')}
        </div>
        <div class="btn-row mt-12">
          <button type="button" class="btn btn-sm btn-ghost" data-act="add-reminder">${icon('plus')} أضف تذكيرًا</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="test-notify">${icon('bell')} تذكير تجريبي</button>
        </div>
      </section>

      <section class="card section">
        <span class="eyebrow">${icon('lock')} الخصوصية والقفل</span>
        <p class="tiny muted" style="margin-top:6px;line-height:1.9">قفل محلي اختياري يمنع فتح التطبيق دون رقمك. يُطلب من جديد بعد إغلاق التطبيق أكثر من دقيقة.</p>
        <div class="row-between mt-8">
          <span class="tiny muted">${state.settings.pinHash ? 'القفل مفعّل' : 'القفل غير مفعّل'}</span>
          <span>
            <button type="button" class="chip-btn" data-act="pin-set">${state.settings.pinHash ? 'تغيير الرقم' : 'تعيين رقم'}</button>
            ${state.settings.pinHash ? `<button type="button" class="chip-btn" data-act="pin-clear">إلغاء القفل</button>` : ''}
          </span>
        </div>
      </section>

      <section class="card section">
        <span class="eyebrow">${icon('shield')} بياناتك</span>
        <p class="tiny muted" style="margin-top:6px;line-height:1.9">كل شيء محفوظ في هذا الجهاز فقط، دون حساب أو خادم. صدّر نسخة احتياطية بين الحين والحين.</p>
        ${backupStatusHTML()}
        <div class="btn-row mt-12">
          <button type="button" class="btn btn-sm" data-act="export">${icon('download')} تصدير نسخة</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="export-csv">${icon('download')} CSV</button>
          <button type="button" class="btn btn-sm" data-act="import">${icon('upload')} استيراد</button>
          <button type="button" class="btn btn-sm btn-danger" data-act="reset">${icon('trash')} تصفير</button>
        </div>
        <input type="file" id="importFile" accept="application/json,.json" class="hidden" />

        <div class="mt-16">
          <span class="label">نسخ احتياطية محلية (تلقائية)</span>
          <p class="tiny muted" style="margin-top:4px;line-height:1.9">تُحفظ في هذا الجهاز فقط، وتُنشأ تلقائيًا مرة في اليوم، وأيضًا قبل أي استيراد أو تصفير أو استعادة. استعدها بضغطة واحدة.</p>
          ${localBackupsHTML()}
        </div>
      </section>

      <section class="card section">
        <span class="eyebrow">${icon('route')} خيارات متقدمة</span>
        <label class="label mt-8" for="levelSelect">تغيير المستوى يدويًا</label>
        <select class="select" id="levelSelect">
          ${LEVELS.map((l, i) => `<option value="${i}" ${i === state.level ? 'selected' : ''}>${arNum(l.id)} — ${esc(l.name)}</option>`).join('')}
        </select>
        <p class="tiny muted mt-8">سيبدأ عدّ المستوى المختار من اليوم، دون حذف سجلاتك.</p>
        ${installable ? `<button type="button" class="btn btn-gold btn-block mt-12" data-act="install">${icon('download')} ثبّت التطبيق على جهازك</button>` : ''}
      </section>

      <section class="card section">
        <span class="eyebrow">${icon('info')} عن البرنامج</span>
        <p class="about-quote">﴿ وَلْتَنظُرْ نَفْسٌ مَّا قَدَّمَتْ لِغَدٍ ﴾</p>
        <p class="small muted center" style="line-height:2">وقفَة برنامجٌ شخصي لمحاسبة النفس،<br>لا يراه أحدٌ إلا الله. الإصدار ${esc(PROGRAM.version)}</p>
        <div class="btn-row mt-12" style="justify-content:center">
          <button type="button" class="btn btn-sm btn-gold" data-act="share-app">${icon('sparkle')} شارك وقفة مع من تحب</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="open-guide">${icon('info')} دليل البرنامج</button>
        </div>
      </section>
      <p class="center tiny muted" style="margin-top:18px;line-height:2">اللهم أعنّا على ذكرك وشكرك وحسن عبادتك</p>
    `;
    updateHeader();
  }

  /* ============================ التنقل ============================ */
  function renderView(v) {
    if (v === 'today') renderToday();
    else if (v === 'path') renderPath();
    else if (v === 'wird') renderWird();
    else if (v === 'journal') renderJournal();
    else if (v === 'settings') renderSettings();
  }

  function go(view, opts) {
    if (!['today', 'path', 'wird', 'journal', 'settings'].includes(view)) view = 'today';
    currentView = view;
    $$('.view').forEach(sec => { sec.hidden = sec.getAttribute('data-view') !== view; });
    $$('.tab').forEach(t => {
      const on = t.getAttribute('data-go') === view;
      t.classList.toggle('is-active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    renderView(view);
    try {
      if (view !== 'today' && location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
      else if (view === 'today' && location.hash) history.replaceState(null, '', location.pathname + location.search);
    } catch (e) { /* file:// قد يمنع */ }
    if (!opts || !opts.noScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ============================ التهيئة الأولى ============================ */
  let obNotifyChoice = true;

  function renderOnboarding() {
    const onb = $('#onboarding');
    onb.hidden = false;
    onb.innerHTML = `<div class="ob-inner">
      <div class="ob-mark">
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <defs><linearGradient id="obg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3DFB2"/><stop offset="1" stop-color="#CBA463"/></linearGradient></defs>
          <circle cx="20" cy="20" r="18.4" fill="none" stroke="url(#obg)" stroke-opacity=".45"/>
          <path d="M22.7 9.4a11 11 0 1 0 7.1 17.6A10 10 0 1 1 22.7 9.4Z" fill="url(#obg)"/>
          <path d="m31.5 12.5.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9.9-2.4Z" fill="#EBD3A2"/>
        </svg>
      </div>
      <h1 class="ob-title">وَقْفَة</h1>
      <p class="ob-sub">وَقْفَةٌ مَعَ النَّفْس</p>
      <p class="ob-ayah">﴿ يَوْمَئِذٍ تُعْرَضُونَ لَا تَخْفَىٰ مِنكُمْ خَافِيَةٌ ﴾</p>
      <p class="ob-ref">الحاقة ١٨</p>
      <p class="ob-body">برنامجٌ متدرّج تُحاسب فيه نفسك كل يوم،<br>من الفرائض إلى الإحسان، بخطواتٍ صغيرةٍ ثابتة.</p>

      <ul class="ob-list">
        <li>${icon('route')}<span><b style="color:var(--text)">ستة مستويات</b> — تبدأ بالفرائض وتنتهي بقيام الليل وورد الجزئين.</span></li>
        <li>${icon('book')}<span><b style="color:var(--text)">وردٌ متدرّج</b> — صفحات القرآن، والتدبّر، والتفسير خطوةً خطوة.</span></li>
        <li>${icon('bell')}<span><b style="color:var(--text)">تذكيرات لطيفة</b> — تُعيدك إن نسيت، في أوقات الصلوات والأوراد.</span></li>
        <li>${icon('shield')}<span><b style="color:var(--text)">خصوصية تامة</b> — لا حساب ولا خادم؛ لا يراه أحد.</span></li>
      </ul>

      <div class="ob-field">
        <label class="label" for="obName">اسمك (اختياري)</label>
        <input class="input" id="obName" placeholder="حتى تُناديك…" maxlength="40" autocomplete="name" />
      </div>

      <div class="setting-row" style="margin-top:6px">
        <div class="setting-ico">${icon('bell')}</div>
        <div class="setting-txt"><b>تذكيرات يومية</b><span>يمكنك تغييرها لاحقًا من الإعدادات.</span></div>
        <label class="switch"><input type="checkbox" id="obNotify" ${obNotifyChoice ? 'checked' : ''} aria-label="تذكيرات يومية" /><span class="track"></span></label>
      </div>

      <div class="ob-actions">
        <button type="button" class="btn btn-gold btn-block" data-act="start-program">${icon('sparkle')} ابدأ المسار</button>
      </div>
      <p class="ob-note">${icon('lock')} بياناتك تبقى في جهازك، ولا تُرسل إلى أي مكان</p>
    </div>`;
  }

  function startProgram() {
    const nameEl = $('#obName');
    const notifyEl = $('#obNotify');
    const wantNotify = !!(notifyEl && notifyEl.checked);
    state.profile.name = nameEl ? nameEl.value.trim() : '';
    state.profile.onboarded = true;
    state.profile.started = todayKey();
    state.levelStartedAt = todayKey();
    state.level = 0;
    if (wantNotify && 'Notification' in window && Notification.permission === 'default') {
      requestNotifyPermission().then(ok => {
        state.settings.notify = !!ok;
        save();
      }).catch(() => {});
    }
    save();
    $('#onboarding').hidden = true;
    go('today', { noScroll: true });
    toast(nameEl && nameEl.value.trim() ? `أهلًا ${nameEl.value.trim()}، بسم الله نبدأ` : 'بسم الله نبدأ', {
      title: 'المستوى الأول — البداية', type: 'good', duration: 6000, icon: 'sparkle'
    });
    setTimeout(() => {
      if (wantNotify && notifyPermission() !== 'granted') {
        toast('ستظهر التذكيرات داخل التطبيق. يمكنك تمكين الإشعارات من الإعدادات.', { title: 'تذكير', icon: 'bell', duration: 6000 });
      }
    }, 6500);
  }

  /* ============================ عرض يوم سابق ============================ */
  function dayTasksHTML(key) {
    const rec = ensureDay(key);
    const lvl = LEVELS[clamp(typeof rec.level === 'number' ? rec.level : state.level, 0, LEVEL_LAST)];
    const notes = [];
    if (rec.note) notes.push(`<p class="entry-line"><b>خاطرة:</b> ${esc(rec.note)}</p>`);
    const tad = rec.tadabbur || {};
    if (tad.ayah || tad.text) notes.push(`<p class="entry-line"><b>تدبّر:</b> ${esc(tad.ayah || '')}${tad.text ? ' — ' + esc(tad.text) : ''}</p>`);
    const mm = rec.muhasabah || {};
    if (mm.nima) notes.push(`<p class="entry-line"><b>نعمة:</b> ${esc(mm.nima)}</p>`);
    if (mm.istighfar) notes.push(`<p class="entry-line"><b>استغفر:</b> ${esc(mm.istighfar)}</p>`);
    if (mm.ghad) notes.push(`<p class="entry-line"><b>غدًا:</b> ${esc(mm.ghad)}</p>`);
    return `<p class="small muted" style="line-height:1.9">${esc(weekdayName(parseKey(key)))} · ${esc(gregorianDate(parseKey(key)))} · المستوى ${arNum(lvl.id)} — ${esc(lvl.name)}${rec.light ? ' · يوم خفيف' : ''}<br>عدّل أعمال هذا اليوم إن أخطأتَ في تسجيلها.</p>
      <div data-day-tasks class="mt-12">${lvl.groups.map(g => groupCard(g, rec)).join('')}</div>
      ${notes.length ? `<div class="divider"></div>${notes.join('')}` : ''}`;
  }

  function refreshDayModal() {
    if (!editingKey || !activeModal) return;
    const box = activeModal.querySelector('[data-day-tasks]');
    if (box) {
      const rec = ensureDay(editingKey);
      const lvl = LEVELS[clamp(typeof rec.level === 'number' ? rec.level : state.level, 0, LEVEL_LAST)];
      box.innerHTML = lvl.groups.map(g => groupCard(g, rec)).join('');
    }
  }

  function openDayModal(key) {
    if (!key || key > todayKey()) return;
    editingKey = key;
    openModal({
      title: key === todayKey() ? 'يومك اليوم' : 'عرض اليوم',
      sub: gregorianDate(parseKey(key)) + ' · ' + hijriDate(parseKey(key)),
      body: dayTasksHTML(key),
      actions: [{ label: 'تمّ', gold: true }]
    });
  }

  /* ============================ النوافذ ============================ */
  let activeModal = null;
  let lastFocus = null;

  function closeModal() {
    if (!activeModal) return;
    const el = activeModal;
    activeModal = null;
    editingKey = null;
    el.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', modalKeyHandler);
    if (lastFocus && lastFocus.isConnected) { try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* تجاهل */ } }
    lastFocus = null;
  }

  function modalKeyHandler(e) {
    if (e.key === 'Escape') closeModal();
    if (e.key === 'Tab' && activeModal) {
      const focusable = Array.from(activeModal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(el => el.offsetParent !== null || el === document.activeElement);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus({ preventScroll: true }); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus({ preventScroll: true }); }
    }
  }

  function openModal(opts) {
    closeModal();
    lastFocus = document.activeElement;
    const veil = document.createElement('div');
    veil.className = 'modal-veil';
    veil.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(opts.title || '')}">
      <div class="modal-grab"></div>
      ${opts.closable !== false ? `<button type="button" class="modal-close" data-modal-close aria-label="إغلاق">${icon('x')}</button>` : ''}
      ${opts.title ? `<h2>${esc(opts.title)}</h2>` : ''}
      ${opts.sub ? `<p class="modal-sub">${esc(opts.sub)}</p>` : ''}
      <div class="modal-body">${opts.body || ''}</div>
      ${opts.actions && opts.actions.length ? `<div class="modal-actions">${opts.actions.map((a, i) => `<button type="button" class="btn ${a.danger ? 'btn-danger' : a.gold ? 'btn-gold' : a.green ? 'btn-green' : a.ghost ? 'btn-ghost' : ''}" data-modal-action="${i}">${a.icon ? icon(a.icon) : ''}${esc(a.label)}</button>`).join('')}</div>` : ''}
    </div>`;
    document.getElementById('modalRoot').appendChild(veil);
    activeModal = veil;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', modalKeyHandler);

    veil.addEventListener('click', e => {
      if (e.target === veil && opts.closable !== false) closeModal();
      if (e.target.closest('[data-modal-close]')) closeModal();
      const btn = e.target.closest('[data-modal-action]');
      if (btn) {
        const idx = Number(btn.getAttribute('data-modal-action'));
        const act = opts.actions[idx];
        if (!act) return;
        if (act.fn) {
          const keep = act.fn();
          if (keep === false) return;
        }
        closeModal();
      }
    });
    const focusable = veil.querySelector('button');
    if (focusable) setTimeout(() => focusable.focus({ preventScroll: true }), 40);
    return veil;
  }

  function confirmModal(opts) {
    openModal({
      title: opts.title,
      sub: opts.sub,
      body: opts.body || '',
      actions: [
        { label: 'إلغاء', ghost: true },
        { label: opts.confirmText || 'تأكيد', danger: opts.danger, gold: !opts.danger, fn: opts.onConfirm }
      ]
    });
  }

  function celebrate(container) {
    if (!container) return;
    const wrap = document.createElement('div');
    wrap.className = 'celebrate';
    for (let i = 0; i < 22; i++) {
      const s = document.createElement('span');
      s.className = 'spark';
      s.style.left = (10 + Math.random() * 80) + '%';
      s.style.top = (18 + Math.random() * 30) + '%';
      s.style.setProperty('--dx', (Math.random() * 140 - 70) + 'px');
      s.style.setProperty('--dy', (Math.random() * -160 - 20) + 'px');
      s.style.animationDelay = (Math.random() * 0.5) + 's';
      s.style.background = Math.random() > 0.5 ? '#D9B77B' : '#58C99B';
      wrap.appendChild(s);
    }
    container.appendChild(wrap);
  }

  function promote() {
    const info = promotionInfo();
    if (!info.eligible) return;
    if (state.level >= LEVEL_LAST) {
      openModal({
        title: 'أتممتَ المسار',
        sub: 'المستوى السادس — التمكين',
        body: `<div class="big-result"><div class="b-ico">${icon('star')}</div><h3>ثبّتك الله</h3><p>وصلت إلى آخر المستويات. الآن ليس المطلوب مستوى جديدًا، بل ثباتًا وحسنَ عبادة.</p></div>
          <p class="small muted center mt-12" style="line-height:2">﴿ فَاسْتَقِمْ كَمَا أُمِرْتَ ﴾</p>`,
        actions: [{ label: 'اللهم أعنّي', gold: true }]
      });
      return;
    }
    const fromName = level().name;
    const toLevel = LEVELS[state.level + 1];
    state.level += 1;
    state.levelStartedAt = todayKey();
    const rec = state.days[todayKey()];
    if (rec) {
      rec.level = state.level;
      rec.score = calcScore(rec).score;
    }
    save();
    closeModal();
    renderPath();
    updateHeader();
    buzz([20, 60, 20]);
    const veil = openModal({
      title: 'أهلًا بالمستوى ' + arNum(toLevel.id),
      sub: toLevel.name + ' — ' + toLevel.subtitle,
      body: `<div class="big-result"><div class="b-ico">${icon('sparkle')}</div><h3>${esc(toLevel.name)}</h3><p>${esc(toLevel.intro)}</p></div>
        <div class="card gold-edge mt-16" style="box-shadow:none">
          <p style="font-family:var(--display);font-size:18px;line-height:2;color:var(--gold-hi)">﴿ ${esc(toLevel.motto.text)} ﴾</p>
          <p class="tiny muted" style="margin-top:4px">${esc(toLevel.motto.ref)}</p>
        </div>
        <p class="small muted center mt-12">انتقلت من «${esc(fromName)}» إلى «${esc(toLevel.name)}».<br>اللهم بارك، وأعنّا على ما بقي.</p>`,
      actions: [{ label: 'ابدأ المستوى', gold: true, fn: () => { go('today', { noScroll: true }); } }]
    });
    setTimeout(() => celebrate(veil && veil.querySelector('.modal')), 120);
  }

  function guideModal() {
    openModal({
      title: 'كيف يعمل البرنامج؟',
      sub: 'بضع قواعد تجعل الطريق واضحًا',
      body: `<div class="info-list" style="gap:14px">
        <div class="info-item">${icon('route')}<p><b>ستة مستويات متدرّجة.</b> تبدأ بالفرائض وورد صفحة، وتنتهي بقيام الليل وورد الجزئين، مع سنن ونوافذ ذكر وأخلاق.</p></div>
        <div class="info-item">${icon('check')}<p><b>كل عمل له وزن.</b> تُحسب نسبة يومك من الأعمال المنجزة، والفرائض أعلاها وزنًا. اليوم يصير ناجحًا عند <b>${arNum(PROGRAM.dayThreshold * 100)}٪</b>.</p></div>
        <div class="info-item">${icon('clock')}<p><b>الترقية:</b> بعد <b>${arNum(PROGRAM.minLevelDays)} يومًا</b> على الأقل في المستوى، وأن يكون أكثر أيامك ناجحًا (على الأقل ${pct(PROGRAM.successRatio)}٪ من آخر ٣٠ يومًا).</p></div>
        <div class="info-item">${icon('book')}<p><b>القرآن والتدبّر:</b> يزيد الورد تدريجيًا، ويتغير التفسير مع المستوى: الجلالين، ثم المختصر، ثم السعدي.</p></div>
        <div class="info-item">${icon('star')}<p><b>قيمة الأسبوع:</b> صفة واحدة تربيها كل أسبوع، مع تدريب عملي. يمكنك اختيار قيمة أخرى في أي وقت.</p></div>
        <div class="info-item">${icon('notebook')}<p><b>الوقفة:</b> ثلاث أسئلة يومية، وسجلٌ خاص لا يراه أحد. حاسب نفسك قبل أن تُحاسب.</p></div>
        <div class="info-item">${icon('shield')}<p><b>بياناتك عندك:</b> تُحفظ في هذا المتصفح فقط. صدّر نسخة احتياطية بين حين وآخر.</p></div>
      </div>`,
      actions: [{ label: 'فهمت', gold: true }]
    });
  }

  function levelModal(i) {
    const l = LEVELS[i];
    const st = i < state.level ? 'قديم' : i === state.level ? 'مستواك الحالي' : 'سيأتي بعد الترقية';
    openModal({
      title: `المستوى ${arNum(l.id)} — ${l.name}`,
      sub: l.subtitle + ' · ' + st,
      body: `<div class="card gold-edge" style="box-shadow:none">
          <p style="font-family:var(--display);font-size:19px;line-height:2;color:var(--gold-hi)">﴿ ${esc(l.motto.text)} ﴾</p>
          <p class="tiny muted mt-4">${esc(l.motto.ref)}</p>
        </div>
        <p class="small muted mt-12" style="line-height:2">${esc(l.intro)}</p>
        <div class="info-list">
          <div class="info-item">${icon('book')}<p><b>ورد القرآن:</b> ${esc(l.quranGoal)}</p></div>
          <div class="info-item">${icon('star')}<p><b>التدبّر:</b> ${esc(l.tadabburGoal)} — ${esc(l.tafsir)}</p></div>
          <div class="info-item">${icon('check')}<p><b>أعماله:</b> ${arNum(taskListFor(l).length)} عملًا في ${arNum(l.groups.length)} أبواب</p></div>
          ${l.read.map(r => `<div class="info-item">${icon('edit')}<p>${esc(r)}</p></div>`).join('')}
        </div>
        <p class="mt-12" style="font-family:var(--display);font-size:16px;line-height:2;color:var(--gold-hi)">${esc(l.advice)}</p>`,
      actions: [{ label: 'حسنًا', gold: true }]
    });
  }

  function valueModal() {
    const wv = getWeeklyValue();
    openModal({
      title: 'قيمة الأسبوع',
      sub: 'اختر صفةً واحدة تُربّي نفسك عليها هذا الأسبوع',
      body: `<div class="levels-list" style="gap:7px">
        ${VALUES.map(v => `<button type="button" class="level-item ${v.id === wv.value.id ? 'is-current' : ''}" data-pick-value="${v.id}" style="padding:11px 13px">
          <span class="level-node" style="font-size:14px;font-family:var(--font);font-weight:700">${esc(v.title.slice(0, 2))}</span>
          <span class="level-item-txt"><b>${esc(v.title)}</b><span>${esc(v.ayah)} — ${esc(v.ref)}</span></span>
          ${v.id === wv.value.id ? `<span class="level-state">الحالية</span>` : ''}
        </button>`).join('')}
      </div>`,
      actions: [{ label: 'إغلاق', ghost: true }]
    });
  }

  /* ============================ التنبيهات ============================ */
  function toast(message, opts) {
    const o = opts || {};
    const stack = $('#toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (o.type || '');
    el.innerHTML = `${icon(o.icon || (o.type === 'bad' ? 'info' : 'sparkle'))}<div class="toast-txt">${o.title ? `<b>${esc(o.title)}</b>` : ''}<p>${esc(message)}</p></div>${o.action ? `<button type="button" class="toast-act" data-toast-action="${esc(o.action)}">${esc(o.actionLabel || 'تراجع')}</button>` : ''}`;
    stack.appendChild(el);
    while (stack.children.length > 3) stack.firstElementChild.remove();
    const remove = () => {
      if (!el.isConnected) return;
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    };
    if (o.action) {
      $('.toast-act', el)?.addEventListener('click', () => {
        if (o.action === 'undo') doUndo();
        else if (o.action.indexOf('snooze:') === 0) snoozeReminder(o.action.slice(7), 10);
        remove();
      });
    }
    el.addEventListener('click', e => { if (!e.target.closest('[data-toast-action]')) remove(); });
    setTimeout(remove, o.duration || 4600);
  }

  function notifyPermission() {
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission;
  }

  function requestNotifyPermission() {
    if (!('Notification' in window)) return Promise.resolve(false);
    if (Notification.permission === 'granted') return Promise.resolve(true);
    return Notification.requestPermission().then(p => p === 'granted').catch(() => false);
  }

  async function showSystemNotification(title, body) {
    const perm = notifyPermission();
    if (perm !== 'granted') return false;
    const opts = {
      body: body, icon: 'icons/icon-192.png', badge: 'icons/favicon.png',
      lang: 'ar', dir: 'rtl', tag: 'waqfa-reminder', data: { url: './' }
    };
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) { await reg.showNotification(title, opts); return true; }
      }
    } catch (e) { /* تجاهل */ }
    try { new Notification(title, opts); return true; } catch (e) { return false; }
  }

  function fireReminder(r) {
    state.settings.fired[todayKey() + ':' + r.id] = 1;
    save();
    const q = QUOTES[dayOfYear(new Date()) % QUOTES.length];
    const body = r.body || 'حان وقت وردك.';
    showSystemNotification(`وقفة · ${r.title}`, body);
    toast(`${body} ﴿ ${q.text} ﴾`, { title: r.title + ' — تذكير', icon: r.id === 'muhasabah' ? 'notebook' : 'bell', duration: 10000, action: 'snooze:' + r.id, actionLabel: 'غفوة ١٠د' });
    buzz([12, 60, 12]);
  }

  function snoozeReminder(id, minutes) {
    if (!state.settings.snoozed) state.settings.snoozed = {};
    const at = Date.now() + (Number(minutes) || 10) * 60000;
    state.settings.snoozed[id] = at;
    delete state.settings.fired[todayKey() + ':' + id];
    save();
    toast('أُغفي التذكير ل١٠ دقائق.', { icon: 'clock' });
  }

  function checkReminders(catchup) {
    const now = new Date();
    const hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
    const today = todayKey();
    const enabled = state.settings.reminders.filter(r => r.enabled && r.time);
    let firedAny = false;
    enabled.forEach(r => {
      if (!state.settings.snoozed) state.settings.snoozed = {};
      const snoozeUntil = state.settings.snoozed[r.id];
      let should = false;
      if (snoozeUntil && now.getTime() >= snoozeUntil) {
        should = true;
        delete state.settings.snoozed[r.id];
      } else if (!snoozeUntil) {
        should = r.time === hm;
        if (!should && catchup) {
          const [h, m] = r.time.split(':').map(Number);
          const t = new Date(); t.setHours(h, m, 0, 0);
          const diff = (now - t) / 60000;
          if (diff >= 0 && diff <= 4) should = true;
        }
      }
      if (should && !state.settings.fired[today + ':' + r.id]) {
        fireReminder(r);
        firedAny = true;
      }
    });
    if (firedAny) return true;
    // تنظيف الإشعارات القديمة
    const keys = Object.keys(state.settings.fired);
    if (keys.length > 120) {
      const keep = {};
      keys.slice(-80).forEach(k => { keep[k] = 1; });
      state.settings.fired = keep;
      save();
    }
    return false;
  }

  /* ============================ بيانات ============================ */
  function exportData() {
    try {
      if (!state.meta || typeof state.meta !== 'object') state.meta = {};
      state.meta.lastExport = todayKey();
      save();
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'waqfa-' + todayKey() + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 500);
      if (!state.meta) state.meta = {};
      state.meta.lastExportAt = todayKey();
      save();
      toast('صُدّرت نسخة احتياطية من بياناتك.', { title: 'تمّ', type: 'good', icon: 'download' });
    } catch (e) {
      toast('تعذّر التصدير على هذا المتصفح.', { type: 'bad' });
    }
  }

  function exportCSV() {
    const keys = Object.keys(state.days).sort();
    const rows = [['التاريخ', 'المستوى', 'النسبة', 'صفحات', 'نعمة', 'استغفار', 'غدًا', 'تدبر', 'خاطرة']];
    const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    keys.forEach(k => {
      const r = state.days[k];
      if (!r || !r.updated) return;
      rows.push([
        k,
        (r.level || 0) + 1,
        Math.round((r.score || 0) * 100) + '%',
        Number(r.v && r.v.quran) || 0,
        (r.muhasabah && r.muhasabah.nima) || '',
        (r.muhasabah && r.muhasabah.istighfar) || '',
        (r.muhasabah && r.muhasabah.ghad) || '',
        ((r.tadabbur && r.tadabbur.ayah) || '') + ' ' + ((r.tadabbur && r.tadabbur.text) || ''),
        r.note || ''
      ].map(cell).join(','));
    });
    const blob = new Blob(['\ufeff' + rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'waqfa-' + todayKey() + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 500);
    toast('حُمّل جدول CSV.', { type: 'good', icon: 'download' });
  }

  function backupReminder() {
    if (!state.meta) state.meta = {};
    const total = Object.keys(state.days || {}).length;
    if (total < 3) return;
    const last = state.meta.lastExportAt || state.profile.started || '';
    const days = last ? diffDays(todayKey(), last) : 999;
    if (days >= 14) {
      setTimeout(() => toast('مرّت أيام دون نسخة احتياطية. من الإعدادات صدّر نسخة ثم أكمل محاسبتك.', { title: 'تذكير لطيف', icon: 'shield', duration: 7000 }), 3500);
    }
  }

  function importData(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || typeof data !== 'object' || !data.days || typeof data.days !== 'object') throw new Error('bad');
        confirmModal({
          title: 'استيراد البيانات',
          sub: 'سيُستبدل سجلك الحالي بالنسخة المستوردة.',
          body: `<p class="small muted">النسخة تحتوي على <b>${arNum(Object.keys(data.days).length)}</b> يومًا مسجّلًا، والمستوى <b>${arNum((Number(data.level) || 0) + 1)}</b>.</p>`,
          confirmText: 'استورد',
          onConfirm: () => {
            createLocalBackup('pre-import');
            const d = defaultState();
            const merged = Object.assign(d, data);
            merged.profile = Object.assign(d.profile, data.profile || {});
            merged.settings = Object.assign(d.settings, data.settings || {});
            merged.settings.reminders = sanitizeReminders(merged.settings.reminders);
            if (merged.settings.digits !== 'western' && merged.settings.digits !== 'arabic') merged.settings.digits = 'arabic';
            if (merged.settings.asrMadhab !== 'hanafi') merged.settings.asrMadhab = 'shafi';
            if (merged.settings.pinHash && typeof merged.settings.pinHash !== 'string') merged.settings.pinHash = null;
            const mloc = merged.settings.location;
            merged.settings.location = mloc && isFinite(Number(mloc.lat)) && isFinite(Number(mloc.lng)) && Math.abs(Number(mloc.lat)) <= 90 && Math.abs(Number(mloc.lng)) <= 180
              ? { lat: Number(mloc.lat), lng: Number(mloc.lng) } : null;
            if (!merged.quran || typeof merged.quran !== 'object') merged.quran = { page: 1, dayKey: todayKey(), dayStartPage: 1 };
            merged.quran.page = clamp(Math.round(Number(merged.quran.page) || 1), 1, 604);
            merged.quran.dayStartPage = clamp(Math.round(Number(merged.quran.dayStartPage) || merged.quran.page), 1, 604);
            if (!merged.tasbih || typeof merged.tasbih !== 'object') merged.tasbih = { preset: 'subhan', count: 0, counts: {}, dayCounts: {}, day: todayKey() };
            if (!merged.tasbih.counts || typeof merged.tasbih.counts !== 'object') merged.tasbih.counts = {};
            if (!merged.tasbih.dayCounts || typeof merged.tasbih.dayCounts !== 'object') merged.tasbih.dayCounts = {};
            merged.level = clamp(Number(merged.level) || 0, 0, LEVEL_LAST);
            state = merged;
            ensureScores();
            save();
            applyTheme();
            renderView(currentView);
            updateHeader();
            toast('استُعيدت بياناتك بنجاح.', { type: 'good', title: 'تمّ' });
          }
        });
      } catch (e) {
        toast('الملف غير صالح. اختر نسخة وقفة الصحيحة.', { type: 'bad', title: 'خطأ' });
      }
    };
    reader.readAsText(file);
  }

  function resetAll() {
    confirmModal({
      title: 'تصفير كل البيانات',
      sub: 'سيُمحى كل سجلك: الأيام، الملاحظات، المستوى، التذكيرات.',
      body: `<p class="small" style="color:var(--danger)">لا يمكن التراجع. صدّر نسخة احتياطية أولًا إن أردت.</p>`,
      confirmText: 'امحُ الكل',
      danger: true,
      onConfirm: () => {
        createLocalBackup('pre-reset');
        try { localStorage.removeItem(STORE_KEY); } catch (e) {}
        setUnlocked(false);
        state = defaultState();
        applyTheme();
        updateHeader();
        $('#onboarding').hidden = true;
        go('today', { noScroll: true });
        renderOnboarding();
      }
    });
  }

  function ensureScores() {
    Object.keys(state.days).forEach(k => {
      const rec = state.days[k];
      if (!rec || typeof rec !== 'object') { delete state.days[k]; return; }
      if (typeof rec.level !== 'number' || isNaN(rec.level)) rec.level = state.level;
      rec.v = rec.v && typeof rec.v === 'object' ? rec.v : {};
      rec.score = calcScore(rec).score;
    });
  }

  function applyTheme() {
    const pref = state.settings.theme || 'dark';
    const system = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    const t = pref === 'auto' ? system : (pref === 'light' ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#F7F2E7' : '#07130F');
    const fs = clamp(Number(state.settings.fontScale) || 1, 0.85, 1.3);
    document.documentElement.style.setProperty('--fs', String(fs));
    return t;
  }

  function setFontScale(val) {
    const s = clamp(parseFloat(val) || 1, 0.85, 1.3);
    state.settings.fontScale = s;
    save();
    applyTheme();
    renderView('settings');
    toast('تمّ ضبط حجم الخط.', { icon: 'check' });
  }

  function toggleComfort(key, el) {
    state.settings[key] = el.checked;
    save();
    if (key === 'tapSound' && el.checked) tapSound();
    if (key === 'haptics' && el.checked) buzz(12);
  }

  /* ============================ السبحة ============================ */
  function syncTasbihToTask(presetId) {
    if (!state.tasbih.dayCounts || typeof state.tasbih.dayCounts !== 'object') state.tasbih.dayCounts = {};
    const dc = state.tasbih.dayCounts;
    let taskId = null, val = 0;
    if (presetId === 'istighfar') { taskId = 'istighfar'; val = dc.istighfar || 0; }
    else if (presetId === 'salawat') { taskId = 'salawat'; val = dc.salawat || 0; }
    else {
      const tas = (dc.subhan || 0) + (dc.hamd || 0) + (dc.akbar || 0) + (dc.subhanhamd || 0);
      if (tas) { taskId = 'tasbih'; val = tas; }
    }
    if (!taskId) return;
    const rec = ensureDay();
    const t = taskListFor(LEVELS[clamp(typeof rec.level === 'number' ? rec.level : state.level, 0, LEVEL_LAST)]).find(x => x.id === taskId);
    if (!t) return;
    const next = clamp(Math.max(Number(rec.v[taskId]) || 0, val), 0, targetOf(t));
    if (next !== Number(rec.v[taskId] || 0)) {
      rec.v[taskId] = next;
      markDirty(rec);
      if (currentView === 'today') updateTodayUI();
    }
  }

  function tapTasbih() {
    const { p, count } = getTasbih();
    if (count >= p.target) {
      state.tasbih.rounds = (Number(state.tasbih.rounds) || 0) + 1;
      state.tasbih.count = 0;
      save();
      updateTasbihUI();
      buzz([15, 50, 15]);
      toast(`جولة جديدة من «${p.phrase}».`, { title: 'تقبّل الله', type: 'good', icon: 'sparkle' });
      return;
    }
    const tk = todayKey();
    if (state.tasbih.lastDay !== tk) {
      state.tasbih.lastDay = tk;
      state.tasbih.totalToday = 0;
    }
    const next = count + 1;
    state.tasbih.count = next;
    state.tasbih.totalToday = (Number(state.tasbih.totalToday) || 0) + 1;
    state.tasbih.totalAll = (Number(state.tasbih.totalAll) || 0) + 1;
    if (!state.tasbih.counts || typeof state.tasbih.counts !== 'object') state.tasbih.counts = {};
    state.tasbih.counts[p.id] = next;
    if (state.tasbih.day !== todayKey()) { state.tasbih.day = todayKey(); state.tasbih.dayCounts = {}; }
    if (!state.tasbih.dayCounts || typeof state.tasbih.dayCounts !== 'object') state.tasbih.dayCounts = {};
    state.tasbih.dayCounts[p.id] = (Number(state.tasbih.dayCounts[p.id]) || 0) + 1;
    save();
    syncTasbihToTask(p.id);
    updateTasbihUI();
    buzz(next >= p.target ? [15, 50, 15, 50, 15] : 8);
    tapSound();
    if (next >= p.target) {
      toast(`أتممتَ ${arNum(p.target)} من «${p.phrase}» — تقبّل الله.`, { title: 'تمّ الورد', type: 'good', icon: 'sparkle' });
    }
  }

  function setTasbihPreset(id) {
    if (id === 'custom' && !state.settings.customTasbih) { customTasbihModal(); return; }
    const known = id === 'custom' ? state.settings.customTasbih : TASBIH_PRESETS.find(x => x.id === id);
    if (!known) return;
    if (!state.tasbih.counts || typeof state.tasbih.counts !== 'object') state.tasbih.counts = {};
    const currentKnown = state.tasbih.preset === 'custom' ? state.settings.customTasbih : TASBIH_PRESETS.find(x => x.id === state.tasbih.preset);
    if (currentKnown) state.tasbih.counts[state.tasbih.preset] = clamp(Number(state.tasbih.count) || 0, 0, Number(currentKnown.target) || 0);
    state.tasbih.preset = id;
    state.tasbih.count = clamp(Number(state.tasbih.counts[id]) || 0, 0, Number(known.target) || 0);
    save();
    renderWird();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function customTasbihModal() {
    const ct = state.settings.customTasbih || {};
    const veil = openModal({
      title: 'سبحة مخصصة',
      sub: 'اذكر بلا حدود.',
      body: `<div><label class="label" for="ctPhrase">الذِكر</label>
          <input class="input" id="ctPhrase" value="${esc(ct.phrase || '')}" placeholder="مثال: سُبْحَانَ اللهِ وَبِحَمْدِهِ" maxlength="80" /></div>
        <div style="margin-top:10px"><label class="label" for="ctTarget">الهدف (١–٩٩٩٩)</label>
          <input class="input" id="ctTarget" type="number" inputmode="numeric" min="1" max="9999" value="${ct.target || 100}" /></div>
        <p class="tiny muted mt-8">يُحفظ على جهازك محليًا.</p>`,
      actions: [
        { label: 'إلغاء', ghost: true },
        { label: 'حفظ وتفعيل', gold: true, fn: () => {
          const phrase = ($('#ctPhrase', veil) || {}).value?.trim() || '';
          const target = clamp(Number(($('#ctTarget', veil) || {}).value) || 100, 1, 9999);
          if (!phrase) { toast('اكتب الذِكر أولًا.', { type: 'bad', icon: 'edit' }); return false; }
          state.settings.customTasbih = { phrase: phrase.slice(0, 80), target };
          state.tasbih.preset = 'custom';
          state.tasbih.count = 0;
          save();
          renderWird();
          toast('فعّلتَ سبحتك المخصصة.', { type: 'good', icon: 'beads' });
        } }
      ]
    });
    setTimeout(() => { const inp = $('#ctPhrase', veil); if (inp) inp.focus(); }, 60);
  }

  /* ============================ الأحداث ============================ */
  let inputSaveTimer = null;

  function handleFieldInput(el) {
    const field = el.getAttribute('data-field');
    if (!field) return;
    const val = el.value;
    const rec = ensureDay();
    if (field === 'tad-ayah') rec.tadabbur.ayah = val;
    else if (field === 'tad-text') rec.tadabbur.text = val;
    else if (field === 'j-nima') rec.muhasabah.nima = val;
    else if (field === 'j-istighfar') rec.muhasabah.istighfar = val;
    else if (field === 'j-ghad') rec.muhasabah.ghad = val;
    else if (field === 'j-note') rec.note = val;
    else if (field === 'profile-name') { state.profile.name = val; save(); updateHeader(); return; }

    rec.updated = Date.now();
    rec.score = calcScore(rec).score;
    const hint = document.querySelector(`[data-save-hint="${field.indexOf('tad') === 0 ? 'tad' : field.indexOf('j-') === 0 ? 'journal' : ''}"]`);
    if (hint) { hint.classList.remove('saved'); hint.innerHTML = icon('sync') + ' يُحفظ…'; }
    clearTimeout(inputSaveTimer);
    inputSaveTimer = setTimeout(() => {
      rec.score = calcScore(rec).score;
      save();
      if (hint) { hint.classList.add('saved'); hint.innerHTML = icon('check') + ' حُفظ'; }
      updateHeader();
    }, 550);
  }

  function bindGlobal() {
    // التنقل
    const tabbar = $('#tabbar');
    tabbar.addEventListener('click', e => {
      const btn = e.target.closest('[data-go]');
      if (btn) go(btn.getAttribute('data-go'));
    });

    // نقرات عامة
    document.addEventListener('click', e => {
      const goBtn = e.target.closest('[data-go]');
      if (goBtn && !goBtn.closest('#tabbar')) { go(goBtn.getAttribute('data-go')); return; }
      const actEl = e.target.closest('[data-act]');
      if (!actEl) {
        const row = e.target.closest('.task');
        if (row && !e.target.closest('.chip') && !e.target.closest('button')) {
          toggleTask(row.getAttribute('data-task'));
          return;
        }
        const pick = e.target.closest('[data-pick-value]');
        if (pick) {
          const id = pick.getAttribute('data-pick-value');
          state.settings.valueOverride = { week: getWeeklyValue().weekIndex, id: id };
          save();
          closeModal();
          renderView(currentView);
          toast('اختَرت قيمة هذا الأسبوع: ' + (VALUES.find(v => v.id === id) || {}).title, { type: 'good', icon: 'star' });
        }
        return;
      }
      const act = actEl.getAttribute('data-act');
      switch (act) {
        case 'toggle-task': toggleTask(actEl.getAttribute('data-task')); break;
        case 'set-task': setTask(actEl.getAttribute('data-task'), actEl.getAttribute('data-val')); break;
        case 'step-task': stepTask(actEl.getAttribute('data-task'), actEl.getAttribute('data-delta')); break;
        case 'copy-yesterday': copyYesterday(); break;
        case 'undo-task': doUndo(); break;
        case 'reset-today': resetToday(); break;
        case 'dhikr-done': toggleDhikr(actEl.getAttribute('data-group'), actEl.getAttribute('data-index')); break;
        case 'open-dhikr': openDhikr(actEl.getAttribute('data-group')); break;
        case 'hm-day': dayDetail(actEl.getAttribute('data-day')); break;
        case 'dhikr-reset': resetDhikr(actEl.getAttribute('data-group')); break;
        case 'custom-tasbih': customTasbihModal(); break;
        case 'font-size': setFontScale(actEl.getAttribute('data-scale')); break;
        case 'toggle-haptics': toggleComfort('haptics', actEl); break;
        case 'toggle-sound': toggleComfort('tapSound', actEl); break;
        case 'weekly-report': weeklyReportModal(); break;
        case 'export-report': exportReport(); break;
        case 'change-value': valueModal(); break;
        case 'promote': promote(); break;
        case 'level-info': levelModal(Number(actEl.getAttribute('data-level'))); break;
        case 'open-guide': guideModal(); break;
        case 'tasbih': tapTasbih(); break;
        case 'journal-clear':
          state._journalQuery = '';
          renderJournal();
          break;
        case 'tasbih-reset':
          state.tasbih.count = 0;
          if (!state.tasbih.counts || typeof state.tasbih.counts !== 'object') state.tasbih.counts = {};
          state.tasbih.counts[state.tasbih.preset] = 0;
          save(); updateTasbihUI();
          toast('أُعيدت السبحة إلى الصفر.', { icon: 'refresh' });
          break;
        case 'tasbih-preset': setTasbihPreset(actEl.getAttribute('data-preset')); break;
        case 'theme':
          state.settings.theme = actEl.getAttribute('data-theme-set') || 'dark';
          save(); applyTheme(); renderView('settings');
          break;
        case 'digits-set':
          state.settings.digits = actEl.getAttribute('data-digits') === 'western' ? 'western' : 'arabic';
          save(); renderView('settings'); updateHeader();
          break;
        case 'use-location': useMyLocation(); break;
        case 'clear-location':
          state.settings.location = null; save(); renderView('settings');
          toast('حُذف الموقع المحفوظ.', { icon: 'mosque' });
          break;
        case 'asr-set':
          state.settings.asrMadhab = actEl.getAttribute('data-madhab') === 'hanafi' ? 'hanafi' : 'shafi';
          save(); renderView('settings');
          toast('حُفظت طريقة حساب العصر.', { type: 'good', icon: 'mosque' });
          break;
        case 'sync-prayer-reminders': syncPrayerReminders(); break;
        case 'pin-set': pinSetModal(); break;
        case 'pin-clear':
          confirmModal({
            title: 'إلغاء القفل المحلي',
            sub: 'لن يُطلب الرقم السري عند فتح التطبيق.',
            confirmText: 'إلغاء القفل',
            onConfirm: () => { state.settings.pinHash = null; save(); renderView('settings'); toast('أُلغي القفل المحلي.', { icon: 'lock', title: 'تمّ' }); }
          });
          break;
        case 'unlock': tryUnlock(); break;
        case 'toggle-light': toggleLight(); break;
        case 'dhikr-tap': tapDhikr(actEl.getAttribute('data-group'), actEl.getAttribute('data-idx'), actEl); break;
        case 'open-day': openDayModal(actEl.getAttribute('data-day')); break;
        case 'quran-page': {
          ensureQuranDay();
          const delta = Number(actEl.getAttribute('data-delta')) || 0;
          state.quran.page = clamp(state.quran.page + delta, 1, 604);
          save();
          const readToday = Math.max(0, state.quran.page - state.quran.dayStartPage);
          const rec = ensureDay();
          const t = taskListFor(level()).find(x => x.id === 'quran');
          if (t && readToday > 0) {
            const next = clamp(Math.max(Number(rec.v.quran) || 0, readToday), 0, targetOf(t));
            if (next !== Number(rec.v.quran || 0)) { rec.v.quran = next; markDirty(rec); }
          }
          const pageEl = document.querySelector('[data-quran-page]');
          if (pageEl) pageEl.textContent = 'الصفحة ' + arNum(state.quran.page);
          const infoEl = document.querySelector('[data-quran-info]');
          if (infoEl) {
            const remain = Math.max(0, 604 - state.quran.page);
            infoEl.textContent = remain ? `تبقّى ${arNum(remain)} صفحة لإتمام الختمة` : 'أتممتَ الختمة — تقبّل الله';
          }
          if (currentView === 'today') updateTodayUI();
          buzz(6);
          break;
        }
        case 'enable-notify': enableNotifications(); break;
        case 'test-notify':
          showSystemNotification('وقفة · تذكير تجريبي', 'حَاسِبُوا أَنْفُسَكُمْ قَبْلَ أَنْ تُحَاسَبُوا').then(ok => {
            if (!ok) toast('لم نتمكن من إظهار إشعار النظام. تأكد من الإذن.', { type: 'bad' });
          });
          toast('هذا تذكيرٌ تجريبي — تذكّر وردك.', { title: 'تذكير', icon: 'bell' });
          break;
        case 'add-reminder': addReminder(); break;
        case 'del-reminder': deleteReminder(actEl.getAttribute('data-id')); break;
        case 'export': exportData(); break;
        case 'share-app': shareApp(); break;
        case 'export-csv': exportCSV(); break;
        case 'create-local-backup': {
          const snap = createLocalBackup('manual');
          if (currentView === 'settings') renderView('settings');
          if (snap) toast('حُفظت نسخة احتياطية محلية.', { type: 'good', icon: 'shield', title: 'تمّ' });
          break;
        }
        case 'restore-backup':
          restoreLocalBackup(actEl.getAttribute('data-id'));
          break;
        case 'clear-local-backups':
          confirmModal({
            title: 'حذف النسخ الاحتياطية',
            sub: 'سيُحذف كل النسخ المحلية. لا يمكن التراجع.',
            confirmText: 'حذف',
            danger: true,
            onConfirm: () => {
              try { localStorage.removeItem(BACKUP_STORE_KEY); } catch (e) {}
              if (currentView === 'settings') renderView('settings');
              toast('حُذفت النسخ الاحتياطية.', { icon: 'trash', title: 'تمّ' });
            }
          });
          break;
        case 'import': $('#importFile').click(); break;
        case 'reset': resetAll(); break;
        case 'install': installApp(); break;
        case 'start-program': startProgram(); break;
        case 'close-onb': break;
      }
    });

    // الحقول
    document.addEventListener('input', e => {
      const el = e.target;
      if (el.matches('[data-field]')) handleFieldInput(el);
    });

    document.addEventListener('change', e => {
      const el = e.target;
      if (el.matches('[data-rem-toggle]')) {
        const r = state.settings.reminders.find(x => x.id === el.getAttribute('data-rem-toggle'));
        if (r) { r.enabled = el.checked; save(); }
        if (el.checked && notifyPermission() !== 'granted') {
          toast('التذكير مفعّل داخل التطبيق. فعّل إشعارات النظام من الزر أعلاه.', { icon: 'bell' });
        }
      }
      if (el.matches('[data-rem-time]')) {
        const r = state.settings.reminders.find(x => x.id === el.getAttribute('data-rem-time'));
        if (r) {
          r.time = el.value;
          delete state.settings.fired[todayKey() + ':' + r.id];
          save();
          toast('حُفظ وقت التذكير.', { icon: 'clock' });
        }
      }
      if (el.id === 'importFile' && el.files && el.files[0]) {
        importData(el.files[0]);
        el.value = '';
      }
      if (el.matches('[data-comfort]')) {
        toggleComfort(el.getAttribute('data-comfort'), el);
      }
      if (el.id === 'levelSelect') {        const i = clamp(Number(el.value) || 0, 0, LEVEL_LAST);
        if (i === state.level) return;
        confirmModal({
          title: 'تغيير المستوى',
          sub: 'إلى المستوى ' + LEVELS[i].name,
          body: '<p class="small muted">سيبدأ عدّ المستوى من اليوم. لن تُحذف سجلاتك السابقة.</p>',
          confirmText: 'انتقل',
          onConfirm: () => {
            state.level = i;
            state.levelStartedAt = todayKey();
            const rec = state.days[todayKey()];
            if (rec) { rec.level = i; rec.score = calcScore(rec).score; }
            save(); renderView('settings'); updateHeader();
            toast('بدأ المستوى ' + LEVELS[i].name + '.', { type: 'good', icon: 'route' });
          }
        });
        el.value = String(state.level);
      }
    });

    document.addEventListener('keydown', e => {
      if (e.target && e.target.id === 'lockPin' && e.key === 'Enter') { e.preventDefault(); tryUnlock(); return; }
      if (e.target && e.target.matches('textarea') && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        save();
        toast('حُفظت وقفتك.', { type: 'good', icon: 'check', duration: 2400 });
        return;
      }
      // اختصارات تنقّل سريعة (لا تعمل أثناء الكتابة)
      const inField = e.target && (e.target.matches('input, textarea, select') || e.target.isContentEditable);
      if (!inField && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const map = { '1': 'today', '2': 'path', '3': 'wird', '4': 'journal', '5': 'settings' };
        if (map[e.key]) { e.preventDefault(); go(map[e.key]); return; }
        if (e.key === 'z' || e.key === 'Z') { e.preventDefault(); doUndo(); return; }
      }
    });

    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredInstall = e;
      updateInstallHint();
      if (currentView === 'settings') renderView('settings');
    });
    window.addEventListener('appinstalled', () => {
      deferredInstall = null;
      toast('ثُبّت التطبيق. تجده على شاشتك الرئيسية.', { type: 'good', title: 'تمّ' });
    });

    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (document.visibilityState === 'visible') {
        checkReminders(true);
        if (state.settings.pinHash && window.__waqfaStarted && hiddenAt && Date.now() - hiddenAt > 60000) lockNow();
      }
    });

    // تغيّر اليوم
    let lastDay = todayKey();
    setInterval(() => {
      const now = todayKey();
      if (now !== lastDay) {
        lastDay = now;
        updateHeader();
        if (currentView === 'today' || currentView === 'path' || currentView === 'journal') renderView(currentView);
        toast('يومٌ جديد — جدّد النية.', { title: weekdayName(new Date()), icon: 'sun' });
        backupReminder();
      }
      checkReminders(false);
      updatePrayerCountdown();
    }, 30000);
  }

  function enableNotifications() {
    if (!('Notification' in window)) {
      toast('متصفحك لا يدعم الإشعارات. ستبقى التذكيرات داخل التطبيق.', { type: 'bad' });
      return;
    }
    requestNotifyPermission().then(ok => {
      state.settings.notify = ok;
      save();
      renderView('settings');
      if (ok) {
        toast('الإشعارات مفعّلة. سنُذكّرك بلطف.', { type: 'good', title: 'تمّ', icon: 'bell' });
        showSystemNotification('وقفة · تم تمكين التذكيرات', 'حَاسِبُوا أَنْفُسَكُمْ قَبْلَ أَنْ تُحَاسَبُوا').catch(() => {});
      } else {
        toast('لم يُسمح بالإشعارات. ستبقى التذكيرات ظاهرة داخل التطبيق.', { type: 'bad' });
      }
    });
  }

  function addReminder() {
    state.settings.reminders.push({
      id: 'r' + Date.now(),
      time: '20:00',
      title: 'تذكير جديد',
      body: 'وقفة قصيرة مع نفسك.',
      enabled: true
    });
    save();
    renderView('settings');
    toast('أُضيف تذكير. عدّل وقته ونصّه.', { icon: 'bell' });
  }

  function deleteReminder(id) {
    state.settings.reminders = state.settings.reminders.filter(r => r.id !== id);
    save();
    renderView('settings');
  }

  function installApp() {
    if (!deferredInstall) {
      toast('افتح قائمة المتصفح واختر «إضافة إلى الشاشة الرئيسية».', { title: 'تثبيت التطبيق', icon: 'download', duration: 7000 });
      return;
    }
    deferredInstall.prompt();
    deferredInstall.userChoice.then(choice => {
      if (choice && choice.outcome === 'accepted') toast('جارٍ التثبيت…', { icon: 'download' });
      deferredInstall = null;
    });
  }

  /* ============================ بدء التشغيل ============================ */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* يعمل التطبيق دون اتصال بلا SW أيضًا */ });
    });
  }

  function bindSync() {
    try {
      if ('BroadcastChannel' in window) {
        const ch = new BroadcastChannel('waqfa-sync');
        window._waqfaChan = ch;
        ch.onmessage = e => {
          const d = e.data || {};
          if (d.tasbih && currentView === 'wird') {
            state.tasbih = Object.assign(state.tasbih, d.tasbih);
            updateTasbihUI();
          }
        };
      }
      window.addEventListener('storage', e => {
        if (e.key !== STORE_KEY || !e.newValue) return;
        try {
          const p = JSON.parse(e.newValue);
          if (p.tasbih && currentView === 'wird') {
            state.tasbih = Object.assign(state.tasbih, p.tasbih);
            updateTasbihUI();
          }
        } catch (err) { /* تجاهل */ }
      });
    } catch (err) { /* تجاهل */ }
  }

  function startApp() {
    if (window.__waqfaStarted) return;
    window.__waqfaStarted = true;
    const firstRun = !state.profile.onboarded;
    if (firstRun) {
      renderView('today');
      renderOnboarding();
      $('#app').setAttribute('aria-hidden', 'false');
    } else {
      $('#onboarding').hidden = true;
      $('#app').removeAttribute('aria-hidden');
      const initial = (location.hash || '').replace('#', '');
      go(['today', 'path', 'wird', 'journal', 'settings'].includes(initial) ? initial : 'today', { noScroll: true });
    }
    updateHeader();
    bindSync();
    updateInstallHint();
    backupReminder();

    window.addEventListener('hashchange', () => {
      if (!state.profile.onboarded) return;
      const v = (location.hash || '').replace('#', '');
      const target = ['today', 'path', 'wird', 'journal', 'settings'].includes(v) ? v : 'today';
      if (target !== currentView) go(target);
    });

    // فحص التذكيرات عند البدء (استدراك ما فات خلال ٤ دقائق)
    setTimeout(() => checkReminders(true), 2500);

    // احتفال خفيف عند إتمام اليوم
    let celebrated = false;
    const checkDay = setInterval(() => {
      if (firstRun || celebrated) return;
      if (todayComplete()) {
        celebrated = true;
        if (currentView === 'today') {
          toast('أتممتَ أعمال اليوم. تقبّل الله منك، وثبّتك.', { title: 'يومٌ ناجح', type: 'good', icon: 'sparkle', duration: 6000 });
        }
        clearInterval(checkDay);
      }
    }, 20000);

    // تحديث المظهر التلقائي إن تغيّر النظام
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      const onChange = () => { if (state.settings.theme === 'auto') applyTheme(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
    }
  }

  function init() {
    loadState();
    ensureScores();
    applyTheme();
    bindGlobal();
    registerSW();
    if (isPinLocked()) { renderLock(); return; }
    startApp();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
