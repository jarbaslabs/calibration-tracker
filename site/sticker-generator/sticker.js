// Pure logic for the calibration sticker generator. No DOM. Reuses the tracker's date logic.
import { parseCSV, detectDelimiter, parseDate, detectDateOrder, parseInterval, addInterval, daysBetween } from '../calib.js';

export const VARIANTS = {
  calibrated: 'CALIBRATED',
  due: 'CALIBRATION DUE',
  donotuse: 'DO NOT USE',
  oos: 'OUT OF SERVICE',
};

// Real label sizes. cols/rows: how many fit on one printed page; page: @page rule for printing.
export const SIZES = {
  '2x1': { name: '2 x 1 in (Letter sheet or label printer)', w: '2in', h: '1in', gap: '0.125in', page: 'letter', margin: '0.5in 0.375in', round: false },
  '70x38': { name: '70 x 38 mm (A4 sheet, 3 x 7 = 21)', w: '70mm', h: '38mm', gap: '0', page: 'A4', margin: '15.5mm 0', round: false },
  dot: { name: '1 in round dot', w: '1in', h: '1in', gap: '0.125in', page: 'letter', margin: '0.5in', round: true },
};

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Escape text for HTML element content and attribute values. */
export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** ISO date -> display text. fmt: iso | mdy | dmy | dmonY */
export function formatDate(isoDate, fmt = 'iso') {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-');
  if (fmt === 'mdy') return `${m}/${d}/${y}`;
  if (fmt === 'dmy') return `${d}/${m}/${y}`;
  if (fmt === 'dmonY') return `${d}-${MONTHS[+m - 1]}-${y}`;
  return isoDate;
}

/** Due date from last calibration (ISO) and an interval like "12", "6 months", "90 days", "1 year". */
export function dueFrom(lastISO, interval, unitHint = 'months') {
  if (!lastISO) return null;
  const iv = parseInterval(interval, unitHint);
  return iv ? addInterval(lastISO, iv.n, iv.unit) : null;
}

/** Color for "auto by status": red when overdue or not usable, yellow when due within warnDays, else green. */
export function autoColor(dueISO, today, variant = 'calibrated', warnDays = 30) {
  if (variant === 'donotuse' || variant === 'oos') return 'red';
  if (!dueISO) return variant === 'due' ? 'yellow' : 'green';
  const left = daysBetween(today, dueISO);
  if (left < 0) return 'red';
  if (left <= warnDays || variant === 'due') return 'yellow';
  return 'green';
}

export const resolveColor = (choice, dueISO, today, variant) =>
  ['green', 'yellow', 'red'].includes(choice) ? choice : autoColor(dueISO, today, variant);

/**
 * Batch lines "ID,last date,interval,by" (comma, semicolon or tab; header row optional).
 * Returns {labels: [{id,last,interval,due,by,line}], errors: [string], dateOrder}.
 */
export function parseBatch(text, { dateOrder = 'auto', unitHint = 'months' } = {}) {
  const src = String(text ?? '').trim();
  if (!src) return { labels: [], errors: [], dateOrder: 'mdy' };
  const rows = parseCSV(src, detectDelimiter(src));
  let start = 0;
  if (rows.length && !parseDate(rows[0][1]) && /id|tag|instrument|gage|gauge|date|last/i.test(rows[0].join(' '))) start = 1;
  let order = dateOrder;
  if (order === 'auto') {
    const found = detectDateOrder(rows.slice(start).map((r) => r[1]));
    order = found === 'dmy' ? 'dmy' : 'mdy';
  }
  const labels = [], errors = [];
  rows.slice(start).forEach((r, i) => {
    const line = i + start + 1;
    const id = (r[0] ?? '').trim();
    if (!id) { errors.push(`Line ${line}: missing instrument ID`); return; }
    const rawDate = (r[1] ?? '').trim();
    const last = parseDate(rawDate, order);
    if (rawDate && !last) { errors.push(`Line ${line}: cannot read the date "${rawDate}"`); return; }
    const interval = (r[2] ?? '').trim();
    if (interval && !parseInterval(interval, unitHint)) { errors.push(`Line ${line}: cannot read the interval "${interval}"`); return; }
    labels.push({ id, last, interval, due: dueFrom(last, interval, unitHint), by: (r[3] ?? '').trim(), line });
  });
  return { labels, errors, dateOrder: order };
}

/**
 * One label as an HTML string. Every piece of user text goes through escapeHTML.
 * label: {id, last, due, by, note}; opts: {variant, color, size, fmt}
 */
export function labelHTML(label, { variant = 'calibrated', color = 'green', size = '2x1', fmt = 'iso' } = {}) {
  const e = escapeHTML;
  const v = VARIANTS[variant] ? variant : 'calibrated';
  const c = ['green', 'yellow', 'red'].includes(color) ? color : 'green';
  const s = SIZES[size] ? size : '2x1';
  const row = (k, val) => (val ? `<div class="lr"><span class="lk">${k}</span> <span class="lv">${e(val)}</span></div>` : '');
  if (SIZES[s].round) {
    const short = { calibrated: 'CAL', due: 'CAL DUE', donotuse: 'DO NOT USE', oos: 'OUT OF SERVICE' }[v];
    return `<div class="label sz-${s} c-${c}"><div class="lh">${short}</div>`
      + `<div class="lid">${e(label.id)}</div>`
      + (label.due ? `<div class="ldue">DUE ${e(formatDate(label.due, fmt))}</div>` : '') + '</div>';
  }
  return `<div class="label sz-${s} c-${c}"><div class="lh">${VARIANTS[v]}</div><div class="lb">`
    + row('ID', label.id)
    + row('Cal', formatDate(label.last, fmt))
    + row('Due', formatDate(label.due, fmt))
    + row('By', label.by)
    + (label.note ? `<div class="lnote">${e(label.note)}</div>` : '')
    + '</div></div>';
}
