const DAY_CODES: Record<number, string> = { 0: 'SU', 1: 'MO', 2: 'TU', 3: 'WE', 4: 'TH', 5: 'FR', 6: 'SA' };
const encoder = new TextEncoder();
const zoneCache = new Map<string, string>();
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function pad(value: number, size = 2) { return String(value).padStart(size, '0'); }
function icsDate(value: string) { return value.replaceAll('-', ''); }
function icsDateTime(value: string, time: string) {
  const [hour = '0', minute = '0'] = String(time || '00:00').split(':');
  return icsDate(value) + 'T' + pad(Number(hour)) + pad(Number(minute)) + '00';
}
function parseDate(value: string) {
  const [year, month, day] = String(value || '').split('-').map(Number);
  if (!year || !month || !day) throw new Error('Некорректная дата в календаре.');
  return { year, month, day };
}
function addDays(value: string, count: number) {
  const { year, month, day } = parseDate(value);
  const date = new Date(Date.UTC(year, month - 1, day + count));
  return date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate());
}
function addMinutes(value: string, time: string, minutes: number) {
  const { year, month, day } = parseDate(value);
  const [hour = '0', minute = '0'] = String(time || '00:00').split(':');
  const date = new Date(Date.UTC(year, month - 1, day, Number(hour), Number(minute) + minutes));
  return {
    date: date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate()),
    time: pad(date.getUTCHours()) + ':' + pad(date.getUTCMinutes()),
  };
}
function escapeText(value: unknown) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}
function foldLine(line: string) {
  const parts: string[] = [];
  let chunk = '';
  let bytes = 0;
  for (const char of Array.from(line)) {
    const length = encoder.encode(char).length;
    if (bytes + length > 75 && chunk) {
      parts.push(chunk);
      chunk = ' ' + char;
      bytes = 1 + length;
    } else {
      chunk += char;
      bytes += length;
    }
  }
  parts.push(chunk);
  return parts.join('\r\n');
}
function formatUtc(ms: number) {
  const date = new Date(ms);
  return date.getUTCFullYear() + pad(date.getUTCMonth() + 1) + pad(date.getUTCDate())
    + 'T' + pad(date.getUTCHours()) + pad(date.getUTCMinutes()) + pad(date.getUTCSeconds()) + 'Z';
}
function zoneParts(ms: number, timeZone: string) {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    formatterCache.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(new Date(ms));
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)])) as Record<string, number>;
}
function offsetAt(ms: number, timeZone: string) {
  const parts = zoneParts(ms, timeZone);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - ms;
}
function wallTimeToUtc(date: string, time: string, timeZone: string) {
  const { year, month, day } = parseDate(date);
  const [hour = '0', minute = '0'] = String(time || '00:00').split(':');
  const wall = Date.UTC(year, month - 1, day, Number(hour), Number(minute));
  let guess = wall;
  for (let i = 0; i < 5; i++) {
    const parts = zoneParts(guess, timeZone);
    const represented = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const next = wall - (represented - guess);
    if (next === guess) break;
    guess = next;
  }
  return guess;
}
function offsetText(offsetMs: number) {
  const total = Math.round(offsetMs / 60000);
  const sign = total < 0 ? '-' : '+';
  const amount = Math.abs(total);
  return sign + pad(Math.floor(amount / 60)) + pad(amount % 60);
}
function wallStamp(ms: number) {
  const date = new Date(ms);
  return date.getUTCFullYear() + pad(date.getUTCMonth() + 1) + pad(date.getUTCDate())
    + 'T' + pad(date.getUTCHours()) + pad(date.getUTCMinutes()) + pad(date.getUTCSeconds());
}
function safeTimeZone(value: unknown) {
  const candidate = String(value || 'UTC').trim();
  if (!/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(candidate)) return 'UTC';
  try { new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date()); return candidate; }
  catch { return 'UTC'; }
}
function buildVtimezone(timeZone: string) {
  const cached = zoneCache.get(timeZone);
  if (cached) return cached;
  const nowYear = new Date().getUTCFullYear();
  const firstYear = 2020;
  const lastYear = Math.max(nowYear + 8, 2034);
  const start = Date.UTC(firstYear, 0, 1);
  const end = Date.UTC(lastYear + 1, 0, 1);
  const groups = new Map<string, { from: number; to: number; dates: string[] }>();
  let previousOffset = offsetAt(start, timeZone);
  let previousSample = start;
  for (let sample = start + 7 * 86400000; sample <= end; sample += 7 * 86400000) {
    const sampleOffset = offsetAt(sample, timeZone);
    if (sampleOffset === previousOffset) { previousSample = sample; continue; }
    let low = Math.floor(previousSample / 60000);
    let high = Math.floor(sample / 60000);
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (offsetAt(middle * 60000, timeZone) === previousOffset) low = middle;
      else high = middle;
    }
    const transition = high * 60000;
    const nextOffset = offsetAt(transition, timeZone);
    const localBefore = wallStamp(transition + previousOffset);
    const key = previousOffset + ':' + nextOffset;
    const group = groups.get(key) || { from: previousOffset, to: nextOffset, dates: [] };
    group.dates.push(localBefore);
    groups.set(key, group);
    previousOffset = nextOffset;
    previousSample = sample;
  }
  const lines = ['BEGIN:VTIMEZONE', 'TZID:' + timeZone, 'X-LIC-LOCATION:' + timeZone];
  if (!groups.size) {
    const offset = offsetAt(Date.UTC(nowYear, 0, 1), timeZone);
    lines.push('BEGIN:STANDARD', 'DTSTART:19700101T000000',
      'TZOFFSETFROM:' + offsetText(offset), 'TZOFFSETTO:' + offsetText(offset),
      'TZNAME:' + escapeText('UTC' + offsetText(offset)), 'END:STANDARD');
  } else {
    for (const group of groups.values()) {
      const component = group.to > group.from ? 'DAYLIGHT' : 'STANDARD';
      lines.push('BEGIN:' + component, 'DTSTART:' + group.dates[0],
        'TZOFFSETFROM:' + offsetText(group.from), 'TZOFFSETTO:' + offsetText(group.to),
        'TZNAME:' + escapeText('UTC' + offsetText(group.to)));
      if (group.dates.length > 1) lines.push('RDATE:' + group.dates.slice(1).join(','));
      lines.push('END:' + component);
    }
  }
  lines.push('END:VTIMEZONE');
  const result = lines.map(foldLine).join('\r\n');
  zoneCache.set(timeZone, result);
  return result;
}
function formatRule(event: any, timeZone: string) {
  const repeat = event.repeat || {};
  const frequencies: Record<string, string> = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' };
  const frequency = frequencies[repeat.freq];
  if (!frequency) return '';
  const parts = ['FREQ=' + frequency];
  const interval = Math.max(1, Number(repeat.interval) || 1);
  if (interval > 1) parts.push('INTERVAL=' + interval);
  if (repeat.freq === 'weekly' && Array.isArray(repeat.days) && repeat.days.length) {
    const days = [...new Set(repeat.days.map(Number).filter((day: number) => Number.isInteger(day) && DAY_CODES[day] !== undefined))]
      .sort((a: number, b: number) => a - b).map((day: number) => DAY_CODES[day]);
    if (days.length) parts.push('BYDAY=' + days.join(','));
  }
  if (repeat.until && /^\d{4}-\d{2}-\d{2}$/.test(repeat.until)) {
    parts.push('UNTIL=' + (event.allDay ? icsDate(repeat.until) : formatUtc(wallTimeToUtc(repeat.until, event.start || '09:00', timeZone))));
  }
  return parts.join(';');
}
function reminderTrigger(reminder: any) {
  const amount = Math.max(0, Number(reminder.amount) || 0);
  switch (reminder.unit) {
    case 'weeks': return '-P' + amount + 'W';
    case 'days': return '-P' + amount + 'D';
    case 'hours': return '-PT' + amount + 'H';
    default: return '-PT' + amount + 'M';
  }
}
function eventLines(event: any, stamp: string, timeZone: string) {
  if (!event || event.deleted || !/^\d{4}-\d{2}-\d{2}$/.test(String(event.date || ''))) return [];
  const uid = String(event.icsUid || (String(event.id || crypto.randomUUID()) + '@ritm.local'));
  const updatedAt = Number(event.updatedAt || 0);
  const eventStamp = Number.isFinite(updatedAt) && updatedAt > 0 ? formatUtc(updatedAt) : '19700101T000000Z';
  const lines = ['BEGIN:VEVENT', 'UID:' + escapeText(uid), 'DTSTAMP:' + eventStamp, 'LAST-MODIFIED:' + eventStamp];
  if (event.allDay) {
    const endDate = event.endDate && /^\d{4}-\d{2}-\d{2}$/.test(event.endDate) ? event.endDate : event.date;
    lines.push('DTSTART;VALUE=DATE:' + icsDate(event.date), 'DTEND;VALUE=DATE:' + icsDate(addDays(endDate, 1)));
  } else {
    const start = String(event.start || '09:00');
    const endDate = event.endDate && /^\d{4}-\d{2}-\d{2}$/.test(event.endDate) ? event.endDate : event.date;
    const end = String(event.end || start);
    lines.push('DTSTART;TZID=' + timeZone + ':' + icsDateTime(event.date, start));
    lines.push('DTEND;TZID=' + timeZone + ':' + icsDateTime(endDate, end));
  }
  lines.push('SUMMARY:' + escapeText(event.title || 'Без названия'));
  if (event.location) lines.push('LOCATION:' + escapeText(event.location));
  if (event.notes) lines.push('DESCRIPTION:' + escapeText(event.notes));
  if (event.isTask) lines.push('CATEGORIES:TASK', 'X-RITM-ITEM-TYPE:TASK');
  const rule = formatRule(event, timeZone);
  if (rule) lines.push('RRULE:' + rule);
  if (Array.isArray(event.exdates) && event.exdates.length) {
    const dates = event.exdates.filter((date: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(date)));
    if (dates.length) lines.push((event.allDay ? 'EXDATE;VALUE=DATE:' : 'EXDATE;TZID=' + timeZone + ':')
      + dates.map((date: string) => event.allDay ? icsDate(date) : icsDateTime(date, event.start || '09:00')).join(','));
  }
  for (const reminder of Array.isArray(event.reminders) ? event.reminders : []) {
    if (!reminder || !['minutes', 'hours', 'days', 'weeks'].includes(reminder.unit)) continue;
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY',
      'DESCRIPTION:' + escapeText(event.title || 'Напоминание'),
      'TRIGGER:' + reminderTrigger(reminder), 'END:VALARM');
  }
  lines.push('END:VEVENT');
  return lines;
}
function taskAsEvent(task: any) {
  if (!task || task.deleted || task.done || !/^\d{4}-\d{2}-\d{2}$/.test(String(task.date || ''))) return null;
  const title = String(task.title || 'Без названия').trim().slice(0, 300);
  if (!title) return null;
  const event: any = {
    id: 'task-' + String(task.id || 'item'),
    icsUid: 'task-' + String(task.id || 'item') + '@ritm.local',
    title: 'Задача: ' + title,
    notes: String(task.notes || '').slice(0, 4000),
    date: task.date,
    allDay: !task.time,
    isTask: true,
    updatedAt: task.updatedAt,
    repeat: { freq: 'none' },
  };
  if (task.time) {
    const end = addMinutes(task.date, task.time, 30);
    event.start = task.time;
    event.endDate = end.date;
    event.end = end.time;
  }
  return event;
}
export function buildRitmCalendarFeed(rows: Array<{ kind: string; id: string; data: any }>, zone: unknown) {
  const timeZone = safeTimeZone(zone);
  const now = new Date();
  const stamp = formatUtc(now.getTime());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ritm//Personal Calendar Feed 1.0//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Мой календарь Ritm',
    'X-WR-TIMEZONE:' + timeZone,
    'X-PUBLISHED-TTL:PT15M',
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
  ];
  lines.push(...buildVtimezone(timeZone).split('\r\n'));
  for (const row of rows) {
    const data = row.data || {};
    if (row.kind === 'events') lines.push(...eventLines({ ...data, id: row.id }, stamp, timeZone));
    if (row.kind === 'tasks') {
      const task = taskAsEvent({ ...data, id: row.id });
      if (task) lines.push(...eventLines(task, stamp, timeZone));
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map((line) => line ? foldLine(line) : '').join('\r\n') + '\r\n';
}
