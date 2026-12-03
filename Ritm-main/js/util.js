// Общие утилиты: даты, DOM-хелпер h(), форматирование, цвета.

export const pad = (n) => String(Number.isFinite(Number(n)) ? n : 0).padStart(2, '0');

// ---------- Даты (строки YYYY-MM-DD в локальном времени) ----------
export const ymd = (d) => {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
export const parseYmd = (s) => {
  if (typeof s !== 'string') return new Date(NaN);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return new Date(NaN);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? d : new Date(NaN);
};
export const todayStr = () => ymd(new Date());
export const addDays = (s, n) => {
  const d = parseYmd(s);
  if (Number.isNaN(d.getTime())) return '';
  const count = Number.isFinite(Number(n)) ? Number(n) : 0;
  d.setDate(d.getDate() + count);
  return ymd(d);
};
export const addMonths = (s, n) => {
  const d = parseYmd(s);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.getDate();
  const count = Number.isFinite(Number(n)) ? Number(n) : 0;
  d.setDate(1);
  d.setMonth(d.getMonth() + count);
  const max = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, max));
  return ymd(d);
};
export const diffDays = (a, b) => {
  const da = parseYmd(a), db = parseYmd(b);
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return 0;
  return Math.round((db - da) / 864e5);
};
export const dow = (s) => {
  const d = parseYmd(s);
  return Number.isNaN(d.getTime()) ? 0 : d.getDay(); // 0 = воскресенье
}; // 0 = воскресенье
export const weekStart = (s, start = 1) => addDays(s, -((dow(s) - start + 7) % 7));
export const monthStart = (s) => typeof s === 'string' && s.length >= 7 ? s.slice(0, 8) + '01' : '';
export const daysInMonth = (s) => {
  const d = parseYmd(typeof s === 'string' && s.length >= 7 ? s.slice(0, 7) + '-01' : s);
  return Number.isNaN(d.getTime()) ? 31 : new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
};
export const monthEnd = (s) => s.slice(0, 8) + pad(daysInMonth(s));
export const monthsBetween = (a, b) => {
  const x = parseYmd(a), y = parseYmd(b);
  if (Number.isNaN(x.getTime()) || Number.isNaN(y.getTime())) return 0;
  return (y.getFullYear() - x.getFullYear()) * 12 + (y.getMonth() - x.getMonth());
};
export const dayOfMonth = (s) => {
  const d = parseYmd(s);
  return Number.isNaN(d.getTime()) ? 0 : d.getDate();
};
export const range = (from, to, maxDays = 10000) => {
  const out = [];
  if (!from || !to || from > to) return out;
  let d = from;
  while (d && d <= to && out.length < maxDays) {
    out.push(d);
    const next = addDays(d, 1);
    if (!next || next <= d) break;
    d = next;
  }
  return out;
};

// ---------- Время (минуты от полуночи) ----------
export const toMin = (t) => {
  if (typeof t !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!match) return null;
  const h = Number(match[1]), m = Number(match[2]);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? h * 60 + m : null;
};
export const fromMin = (m) => {
  if (!Number.isFinite(Number(m))) return '00:00';
  const minutes = Math.max(0, Math.min(1439, Math.round(Number(m))));
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
};
export const nowMin = () => {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
};
export const localDate = (dateStr, timeStr = '00:00') => {
  const date = parseYmd(dateStr);
  if (Number.isNaN(date.getTime())) return new Date(NaN);
  const mins = toMin(timeStr || '00:00');
  if (mins == null) return new Date(NaN);
  date.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return date;
};

// ---------- Форматирование (ru) ----------
export const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const WD_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
export const WD_LONG = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

export const plural = (n, forms) => {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
};
export const fmtLong = (s) => {
  const d = parseYmd(s);
  if (Number.isNaN(d.getTime())) return '';
  return `${WD_LONG[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
export const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
export const fmtShort = (s) => {
  const d = parseYmd(s);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
};
export const fmtDayMonth = (s) => {
  const d = parseYmd(s);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
export const relativeDay = (s, today = todayStr()) => {
  const n = diffDays(today, s);
  if (n === 0) return 'Сегодня';
  if (n === 1) return 'Завтра';
  if (n === -1) return 'Вчера';
  return null;
};
export const fmtDateSmart = (s, today = todayStr()) => relativeDay(s, today) || fmtDayMonth(s) + (s.slice(0, 4) !== today.slice(0, 4) ? ' ' + s.slice(0, 4) : '');
export const fmtDuration = (min) => {
  if (min < 60) return `${min} мин`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
};
export const fmtRemain = (ms) => {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'сейчас';
  if (m < 60) return `через ${m} мин`;
  const h = Math.floor(m / 60);
  if (h < 24) return `через ${h} ч${m % 60 ? ' ' + (m % 60) + ' мин' : ''}`;
  const d = Math.round(h / 24);
  return `через ${d} ${plural(d, ['день', 'дня', 'дней'])}`;
};
export const greeting = () => {
  const h = new Date().getHours();
  if (h < 5) return 'Доброй ночи';
  if (h < 12) return 'Доброе утро';
  if (h < 18) return 'Добрый день';
  return 'Добрый вечер';
};

// ---------- Разное ----------
export const clamp = (v, a, b) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return a;
  return Math.min(b, Math.max(a, n));
};
export const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2) + Date.now().toString(36));
export const pct = (v) => Math.round(clamp(v, 0, 1) * 100);
export const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

// Цветовая палитра в стиле Apple
export const COLORS = {
  blue: '#0A84FF',
  indigo: '#5E5CE6',
  purple: '#BF5AF2',
  pink: '#FF375F',
  red: '#FF453A',
  orange: '#FF9F0A',
  yellow: '#FFD60A',
  green: '#30D158',
  mint: '#66D4CF',
  teal: '#40C8E0',
};
export const COLOR_KEYS = Object.keys(COLORS);
export const colorOf = (key) => COLORS[key] || COLORS.blue;

// ---------- DOM ----------
const SVG_NS = 'http://www.w3.org/2000/svg';
export function h(tag, props, ...children) {
  const isSvg = tag.startsWith('svg:');
  const el = isSvg ? document.createElementNS(SVG_NS, tag.slice(4)) : document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      const key = String(k);
      // Не даём случайно превратить строковый пропс в inline-event handler.
      if (key.toLowerCase().startsWith('on') && typeof v !== 'function') continue;
      if (key === '__proto__' || key === 'prototype' || key === 'constructor') continue;
      if (key === 'class') el.setAttribute('class', v);
      else if (key === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v);
        else for (const [sk, sv] of Object.entries(v || {})) {
          if (sk.startsWith('--')) el.style.setProperty(sk, String(sv ?? ''));
          else el.style[sk] = sv;
        }
      } else if (key.toLowerCase().startsWith('on') && typeof v === 'function') el.addEventListener(key.slice(2).toLowerCase(), v);
      else if (key === 'value' && !isSvg) el.value = v;
      else if (key === 'checked' && !isSvg) el.checked = !!v;
      else if (key === 'disabled' && !isSvg) el.disabled = !!v;
      else if (v === true) el.setAttribute(key, '');
      else el.setAttribute(key, v);
    }
  }
  if (!isSvg && tag === 'button' && !el.hasAttribute('type')) el.setAttribute('type', 'button');
  append(el, children);
  return el;
}
export function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}
export const clear = (el) => {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
};


// ---------- Устойчивое сохранение позиции прокрутки при перерисовке ----------
export function captureScrollPosition(scroller) {
  if (!scroller) return null;
  const viewport = scroller.getBoundingClientRect();
  const anchors = [];
  for (const el of scroller.querySelectorAll('[data-scroll-anchor]')) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom <= viewport.top + 1 || rect.top >= viewport.bottom) continue;
    anchors.push({ key: el.getAttribute('data-scroll-anchor'), offset: rect.top - viewport.top });
  }
  return { top: scroller.scrollTop, anchors };
}

export function restoreScrollPosition(scroller, saved) {
  if (!scroller || !saved) return;
  const restore = () => {
    if (!scroller.isConnected) return;
    for (const anchor of saved.anchors || (saved.anchor ? [saved.anchor] : [])) {
      const el = [...scroller.querySelectorAll('[data-scroll-anchor]')]
        .find((node) => node.getAttribute('data-scroll-anchor') === anchor.key);
      if (!el) continue; // Удалённый якорь заменяем следующим видимым элементом
      const viewport = scroller.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      scroller.scrollTop += rect.top - viewport.top - anchor.offset;
      return;
    }
    scroller.scrollTop = saved.top;
  };
  // WebKit на iOS пересчитывает высоту контейнера после обновления DOM.
  requestAnimationFrame(() => {
    restore();
    requestAnimationFrame(restore);
  });
}
