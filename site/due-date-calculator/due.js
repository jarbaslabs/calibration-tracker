// Pure logic for the calibration due date calculator. No DOM. Reuses the tracker's date code.
import { formulaSafe, addInterval, daysBetween, daysInMonth, parseCSV, parseDate, parseInterval, detectDateOrder, foldLine, clipCell } from '../calib.js';

/** Last day of the month that contains isoDate. */
export function endOfMonth(isoDate) {
  const [y, m] = isoDate.split('-').map(Number);
  return `${y}-${String(m).padStart(2, '0')}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
}

/** Turn n + unit ('days' | 'weeks' | 'months' | 'years') into the tracker's {n, unit} (days or months). */
export function normalizeInterval(n, unit) {
  const k = Math.round(Number(n));
  if (!Number.isFinite(k) || k <= 0) return null;
  let iv = null;
  if (unit === 'days') iv = { n: k, unit: 'days' };
  else if (unit === 'weeks') iv = { n: k * 7, unit: 'days' };
  else if (unit === 'months') iv = { n: k, unit: 'months' };
  else if (unit === 'years') iv = { n: k * 12, unit: 'months' };
  // Same 100-year cap as the tracker's parseInterval: 1e12 days would give "NaN-NaN-undefined" dates and a broken .ics.
  return iv && iv.n <= (iv.unit === 'days' ? MAX_DAYS : 1200) ? iv : null;
}

/** 100 years in days: cap for intervals, reminder and grace days. */
const MAX_DAYS = 36525;

/**
 * Compute the due date.
 * opts: { last: 'YYYY-MM-DD', n, unit, monthEnd: bool, remindDays: number, graceDays: number, today: 'YYYY-MM-DD' }
 * Returns { due, daysLeft, status: 'overdue'|'due-today'|'grace'|'upcoming', reminder, graceEnd } or null.
 */
export function computeDue({ last, n, unit, monthEnd = false, remindDays = 0, graceDays = 0, today }) {
  if (!last) return null;
  const iv = normalizeInterval(n, unit);
  if (!iv) return null;
  let due = addInterval(last, iv.n, iv.unit);
  if (monthEnd) due = endOfMonth(due);
  const r = Math.min(MAX_DAYS, Math.max(0, Math.round(Number(remindDays) || 0)));
  const g = Math.min(MAX_DAYS, Math.max(0, Math.round(Number(graceDays) || 0)));
  const reminder = r ? addInterval(due, -r, 'days') : null;
  const graceEnd = g ? addInterval(due, g, 'days') : null;
  const daysLeft = today ? daysBetween(today, due) : null;
  let status = null;
  if (today) {
    if (daysLeft > 0) status = 'upcoming';
    else if (daysLeft === 0) status = 'due-today';
    else if (graceEnd && daysBetween(today, graceEnd) >= 0) status = 'grace';
    else status = 'overdue';
  }
  return { due, daysLeft, status, reminder, graceEnd };
}

/** Plain English for days left: "in 12 days", "today", "3 days overdue". */
export function describeDays(daysLeft) {
  if (daysLeft === 0) return 'Due today';
  const n = Math.abs(daysLeft);
  const d = n === 1 ? 'day' : 'days';
  return daysLeft > 0 ? `${n} ${d} left` : `${n} ${d} overdue`;
}

/**
 * Batch mode. Lines like "CAL-001, 2026-01-15, 12 months" (comma, semicolon or tab).
 * A first line whose date cannot be read is treated as a header and skipped.
 * Interval without a unit means months. Returns { rows, errors, dateOrder }.
 */
export function parseBatch(text, { order = 'auto', monthEnd = false, today } = {}) {
  const lines = parseCSV(text);
  let dateOrder = order;
  if (order === 'auto') {
    const d = detectDateOrder(lines.map((l) => l[1]));
    dateOrder = d === 'dmy' ? 'dmy' : 'mdy';
  }
  const rows = [], errors = [];
  lines.forEach((cells, k) => {
    const line = k + 1;
    const [id = '', rawDate = '', rawIv = '', ...rest] = cells;
    const ivText = rest.length && /^\d+([.,]\d+)?$/.test(rawIv) ? `${rawIv} ${rest[0]}` : rawIv;
    const last = parseDate(rawDate, dateOrder);
    if (!last) {
      if (k === 0) return; // header row
      errors.push({ line, reason: `could not read date "${clipCell(rawDate)}"` });
      return;
    }
    if (!id) { errors.push({ line, reason: 'missing ID' }); return; }
    const iv = parseInterval(ivText, 'months');
    if (!iv) { errors.push({ line, reason: `could not read interval "${clipCell(ivText)}"` }); return; }
    const res = computeDue({ last, n: iv.n, unit: iv.unit, monthEnd, today });
    rows.push({ id, last, interval: iv.n, unit: iv.unit, due: res.due, daysLeft: res.daysLeft, status: res.status });
  });
  rows.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  return { rows, errors, dateOrder };
}

const csvCell = (v) => {
  const s = formulaSafe(v, ','); // this file is always comma-separated
  return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function batchToCSV(rows) {
  const out = [['ID', 'Last calibration', 'Interval', 'Unit', 'Due date', 'Days left'].join(',')];
  for (const r of rows) out.push([r.id, r.last, r.interval, r.unit, r.due, r.daysLeft ?? ''].map(csvCell).join(','));
  return out.join('\r\n') + '\r\n';
}

const icsEscape = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');

/**
 * One all-day event on the due date, with an alarm remindDays before (if > 0). If the due date is
 * already past `today`, the event goes on today with OVERDUE in the title and an alarm at 9:00,
 * so it still reminds.
 */
export function dueICS({ due, title = 'Calibration due', remindDays = 0, now = new Date(), today = null }) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const overdue = !!today && due < today;
  const day = overdue ? today : due;
  if (overdue) title = `OVERDUE (was due ${due}): ${title}`;
  const start = day.replace(/-/g, '');
  const end = addInterval(day, 1, 'days').replace(/-/g, '');
  const uid = `${start}-${title.replace(/[^A-Za-z0-9._-]/g, '_')}@calibration.jarbaslabs.dev`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jarbas Labs//Calibration Due Date Calculator//EN',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, `SUMMARY:${icsEscape(title)}`, 'TRANSP:TRANSPARENT'];
  const r = Math.min(MAX_DAYS, Math.round(Number(remindDays) || 0));
  if (overdue) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(title)}`, 'TRIGGER:PT9H', 'END:VALARM');
  else if (r > 0) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(`${title} in ${r} days`)}`, `TRIGGER:-P${r}D`, 'END:VALARM');
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
