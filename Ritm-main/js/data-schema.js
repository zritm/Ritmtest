// Единая нормализация данных: localStorage, backup JSON, Supabase и импорты не должны ломать приложение.
// Это не замена проверкам на сервере, а дополнительный барьер перед render/store.

export const RECORD_KINDS = ['goals', 'tasks', 'events', 'eventPresets', 'habits', 'logs', 'calendars'];
export const DEFAULT_CALENDAR_ID = 'calendar-default';
export const DEFAULT_WIDGET_IDS = ['day', 'next', 'habits', 'agenda', 'tasks', 'goals', 'week', 'streak', 'overdue'];
export const COLOR_KEYS = ['blue', 'indigo', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'mint', 'teal'];
export const CAL_VIEWS = ['day', 'week', 'month', 'year', 'agenda'];

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const MAX_STRING = 20000;
const MAX_ID = 128;

export const isPlainObject = (value) => {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

export function safeString(value, max = MAX_STRING) {
  if (value == null) return '';
  const text = String(value).replace(/\u0000/g, '');
  return text.length > max ? text.slice(0, max) : text;
}

export function safeId(value, fallback = '') {
  const id = safeString(value, MAX_ID).trim();
  if (!id || FORBIDDEN_KEYS.has(id)) return fallback;
  // id используется только как строка, не как SQL/CSS/DOM код. CSS.escape вызывается отдельно.
  return id;
}

export function safeNumber(value, fallback = 0, min = -Infinity, max = Infinity) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function safeInteger(value, fallback = 0, min = -Infinity, max = Infinity) {
  const n = safeNumber(value, NaN, min, max);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(n);
}

export function safeBoolean(value, fallback = false) {
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

export function isValidDate(value) {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

export function isValidTime(value) {
  if (typeof value !== 'string') return false;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return false;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h >= 0 && h <= 23 && min >= 0 && min <= 59;
}

export function safeDate(value, fallback = null) {
  if (value == null || value === '') return fallback;
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? fallback : d.toISOString().slice(0, 10);
  }
  const s = safeString(value, 32);
  return isValidDate(s) ? s : fallback;
}

export function safeTime(value, fallback = null) {
  return value == null || value === '' ? fallback : isValidTime(value) ? value.trim() : fallback;
}

export function safeColor(value, fallback = 'blue') {
  const c = safeString(value, 32).trim().toLowerCase();
  return COLOR_KEYS.includes(c) ? c : fallback;
}

export function safeClone(value, depth = 0) {
  if (depth > 8) return null;
  if (value == null) return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return safeString(value);
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 5000).map((item) => safeClone(item, depth + 1));
  if (!isPlainObject(value)) return null;
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    out[key] = safeClone(val, depth + 1);
  }
  return out;
}

function safeArray(value, max = 1000) {
  return Array.isArray(value) ? value.slice(0, max).map((item) => safeClone(item)).filter((item) => item != null) : [];
}

function normalizeChecklist(value) {
  return safeArray(value, 500)
    .map((item, index) => ({
      id: safeId(item.id, `check-${index}`),
      text: safeString(item.text ?? item.title ?? '', 500),
      done: safeBoolean(item.done),
    }))
    .filter((item) => item.text.trim() !== '' || item.done);
}

function normalizeRepeat(value) {
  const r = isPlainObject(value) ? value : {};
  const freq = ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(r.freq) ? r.freq : 'none';
  if (freq === 'none') return { freq: 'none' };
  const out = {
    freq,
    interval: safeInteger(r.interval, 1, 1, 30),
    until: safeDate(r.until, null),
  };
  if (freq === 'weekly') {
    const days = safeArray(r.days, 7).map((d) => safeInteger(d, -1, 0, 6)).filter((d) => d >= 0);
    out.days = [...new Set(days)].sort((a, b) => a - b);
  }
  return out;
}

function normalizeSchedule(value) {
  const s = isPlainObject(value) ? value : {};
  const type = ['daily', 'days', 'weekly'].includes(s.type) ? s.type : 'daily';
  const out = { type };
  if (type === 'days') out.days = [...new Set(safeArray(s.days, 7).map((d) => safeInteger(d, -1, 0, 6)).filter((d) => d >= 0))].sort((a, b) => a - b);
  if (type === 'weekly') out.perWeek = safeInteger(s.perWeek, 3, 1, 7);
  return out;
}

function normalizeReminders(value, { event = false } = {}) {
  return safeArray(value, 100).map((r, index) => {
    if (event) {
      return {
        id: safeId(r.id, `rem-${index}`),
        amount: safeInteger(r.amount, event ? 5 : 0, 0, 9999),
        unit: ['minutes', 'hours', 'days', 'weeks'].includes(r.unit) ? r.unit : 'minutes',
        // старые абсолютные напоминания сохраняем, но не позволяем мусору ломать модель
        date: safeDate(r.date, null),
        time: safeTime(r.time, null),
      };
    }
    return { id: safeId(r.id, `rem-${index}`), date: safeDate(r.date, null), time: safeTime(r.time, null) };
  });
}

function normalizeMetric(value) {
  const m = isPlainObject(value) ? value : {};
  const start = safeNumber(m.start, 0, -1e15, 1e15);
  const target = safeNumber(m.target, 0, -1e15, 1e15);
  const current = safeNumber(m.current, start, -1e15, 1e15);
  return {
    start,
    target,
    current,
    unit: safeString(m.unit, 60),
    weight: safeInteger(m.weight, 3, 1, 5),
    history: safeArray(m.history, 500).map((x) => ({ date: safeDate(x.date, null), value: safeNumber(x.value, 0, -1e15, 1e15) })),
  };
}

export function normalizeSettings(value = {}) {
  const s = isPlainObject(value) ? value : {};
  const rawWidgets = safeArray(s.widgets, 100);
  const byId = new Map();
  for (const w of rawWidgets) {
    const id = safeString(w.id, 64);
    if (!DEFAULT_WIDGET_IDS.includes(id) || byId.has(id)) continue;
    byId.set(id, { id, on: safeBoolean(w.on, true) });
  }
  const widgets = [...byId.values()];
  for (const id of DEFAULT_WIDGET_IDS) if (!byId.has(id)) widgets.push({ id, on: true });
  const calFilters = isPlainObject(s.calFilters) ? s.calFilters : {};
  return {
    ...safeClone(s),
    weekStart: safeInteger(s.weekStart, 1, 0, 1),
    calView: CAL_VIEWS.includes(s.calView) ? s.calView : 'day',
    calFilters: {
      ...safeClone(calFilters),
      events: safeBoolean(calFilters.events, true),
      tasks: safeBoolean(calFilters.tasks, true),
      habits: safeBoolean(calFilters.habits, true),
      goals: safeBoolean(calFilters.goals, true),
      calendarId: calFilters.calendarId == null ? null : safeId(calFilters.calendarId, null),
    },
    widgets,
    defaultRemindAt: isValidTime(s.defaultRemindAt) ? s.defaultRemindAt : '09:00',
    notifyTasks: safeBoolean(s.notifyTasks, true),
    notifyEvents: safeBoolean(s.notifyEvents, true),
    onboarded: safeBoolean(s.onboarded, false),
    updatedAt: safeNumber(s.updatedAt, 0, 0),
  };
}

export function normalizeRecord(kind, value, { updatedAt } = {}) {
  if (!RECORD_KINDS.includes(kind)) return null;
  if (!isPlainObject(value)) return null;
  const rec = safeClone(value);
  const id = safeId(rec.id);
  if (!id) return null;
  rec.id = id;
  rec.updatedAt = safeNumber(rec.updatedAt, updatedAt ?? Date.now(), 0);
  rec.createdAt = rec.createdAt == null ? null : safeNumber(rec.createdAt, null, 0) ?? null;
  rec.deleted = safeBoolean(rec.deleted, false);
  rec.title = safeString(rec.title ?? rec.name ?? '', 500);
  rec.name = safeString(rec.name ?? rec.title ?? '', 120);
  rec.notes = safeString(rec.notes ?? '', MAX_STRING);
  rec.location = safeString(rec.location ?? '', 1000);
  rec.emoji = safeString(rec.emoji ?? '', 16);
  rec.unit = safeString(rec.unit ?? '', 60);
  rec.category = safeString(rec.category ?? '', 120);
  rec.color = safeColor(rec.color, kind === 'habits' ? 'green' : 'blue');
  rec.colorOverride = safeBoolean(rec.colorOverride, false);
  rec.calendarId = rec.calendarId == null ? null : safeId(rec.calendarId, null);
  rec.done = safeBoolean(rec.done, false);
  rec.doneAt = rec.doneAt == null ? null : safeNumber(rec.doneAt, null, 0) ?? null;
  rec.archived = safeBoolean(rec.archived, false);
  rec.visible = safeBoolean(rec.visible, true);
  rec.isDefault = safeBoolean(rec.isDefault, false);
  rec.enabled = safeBoolean(rec.enabled, true);
  rec.remind = safeBoolean(rec.remind, false);
  rec.externalReadOnly = safeBoolean(rec.externalReadOnly, false);
  rec.priority = safeInteger(rec.priority, 0, 0, 3);
  rec.weight = safeInteger(rec.weight, 3, 1, 5);
  rec.date = safeDate(rec.date, null);
  rec.start = rec.start == null ? null : safeTime(rec.start, null);
  rec.end = rec.end == null ? null : safeTime(rec.end, null);
  rec.startDate = safeDate(rec.startDate, null);
  rec.endDate = safeDate(rec.endDate, null);
  rec.deadline = safeDate(rec.deadline, null);
  rec.time = rec.time == null ? null : safeTime(rec.time, null);
  rec.remindAt = rec.remindAt == null ? null : safeTime(rec.remindAt, null);
  rec.reminderMin = rec.reminderMin == null ? null : safeInteger(rec.reminderMin, 0, 0, 525600);
  rec.allDay = safeBoolean(rec.allDay, false);
  rec.repeat = normalizeRepeat(rec.repeat);
  rec.exdates = safeArray(rec.exdates, 5000).map((d) => safeDate(d, null)).filter(Boolean);
  rec.reminders = normalizeReminders(rec.reminders, { event: kind === 'events' || kind === 'eventPresets' });
  rec.checklist = kind === 'tasks' ? normalizeChecklist(rec.checklist) : rec.checklist;
  rec.goalId = rec.goalId == null ? null : safeId(rec.goalId, null);
  rec.parentId = rec.parentId == null ? null : safeId(rec.parentId, null);
  rec.schedule = normalizeSchedule(rec.schedule);
  rec.scheduleHistory = safeArray(rec.scheduleHistory, 100);
  rec.scheduleEffectiveFrom = safeDate(rec.scheduleEffectiveFrom, null);
  rec.goalLinkedAt = safeDate(rec.goalLinkedAt, null);
  rec.type = kind === 'habits' ? (['check', 'count', 'timer'].includes(rec.type) ? rec.type : 'check') : rec.type;
  rec.target = kind === 'habits' ? safeNumber(rec.target, 1, 1, 1e9) : rec.target;
  rec.progressMode = rec.progressMode === 'metric' ? 'metric' : 'tasks';
  rec.metric = rec.progressMode === 'metric' ? normalizeMetric(rec.metric) : (rec.metric ? normalizeMetric(rec.metric) : rec.metric);
  rec.allDay = kind === 'events' ? rec.allDay : rec.allDay;
  rec.deleted = safeBoolean(rec.deleted, false);
  return rec;
}

export function normalizeState(value = {}) {
  const s = isPlainObject(value) ? value : {};
  const out = { ...safeClone(s) };
  for (const kind of RECORD_KINDS) {
    const list = Array.isArray(s[kind]) ? s[kind] : [];
    const seen = new Set();
    out[kind] = [];
    for (const item of list) {
      const rec = normalizeRecord(kind, item);
      if (!rec || seen.has(rec.id)) continue;
      seen.add(rec.id);
      out[kind].push(rec);
    }
  }
  out.settings = normalizeSettings(s.settings || {});
  out.dirty = isPlainObject(s.dirty) ? safeClone(s.dirty) : {};
  out.sync = isPlainObject(s.sync) ? safeClone(s.sync) : { cursor: null, lastSyncAt: 0 };
  out.timers = isPlainObject(s.timers) ? safeClone(s.timers) : {};
  out.v = 1;
  return out;
}
