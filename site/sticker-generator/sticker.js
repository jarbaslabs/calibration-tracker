// Pure logic for the calibration sticker generator. No DOM. Reuses the tracker's date logic.
import { parseCSV, detectDelimiter, parseDate, detectDateOrder, parseInterval, addInterval, daysBetween, guessMapping, isFailResult, clipCell } from '../calib.js';

export const VARIANTS = {
  calibrated: 'CALIBRATED',
  due: 'CALIBRATION DUE',
  donotuse: 'DO NOT USE',
  oos: 'OUT OF SERVICE',
  overdue: 'OVERDUE \u2013 DO NOT USE',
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
 * What to print for one label. A "Calibrated" or "Calibration due" label needs a calibration date:
 * without one the label is skipped with a reason (never a green CALIBRATED label). With "Auto by status",
 * an overdue instrument prints as "OVERDUE - DO NOT USE" in red, and one the tracker marks failed as "DO NOT USE" in red.
 * Returns {variant, color} or {skip: 'reason'}.
 */
export function resolveLabel(label, { colorChoice = 'auto', variant = 'calibrated', today }) {
  const v = VARIANTS[variant] ? variant : 'calibrated';
  const needsDate = v === 'calibrated' || v === 'due';
  if (needsDate && !label.last) return { skip: `${clipCell(label.id) || 'Label'} skipped: no calibration date` };
  if (colorChoice === 'auto' && needsDate && label.failed) return { variant: 'donotuse', color: 'red' };
  if (colorChoice === 'auto' && needsDate && label.due && today && label.due < today) return { variant: 'overdue', color: 'red' };
  return { variant: v, color: resolveColor(colorChoice, label.due, today, v) };
}

const BY_NAMES = ['calibratedby', 'by', 'calibrator', 'technician', 'performedby', 'lab', 'provider'];
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Batch lines "ID,last date,interval,by" (comma, semicolon or tab; header row optional).
 * With a header row, columns are matched by name (ID, Last calibration, Interval, Unit, Calibrated by or
 * Owner), so the tracker's own CSV export works as is. Returns {labels: [{id,last,interval,due,by,line}], errors: [string], dateOrder}.
 */
export function parseBatch(text, { dateOrder = 'auto', unitHint = 'months' } = {}) {
  const src = String(text ?? '').trim();
  if (!src) return { labels: [], errors: [], dateOrder: 'mdy' };
  const rows = parseCSV(src, detectDelimiter(src));
  let start = 0;
  if (rows.length && !parseDate(rows[0][1]) && /id|tag|instrument|gage|gauge|date|last/i.test(rows[0].join(' '))) start = 1;
  // Column positions: by header name when there is a header with ID and a date, else ID, date, interval, by.
  let col = { id: 0, last: 1, interval: 2, unit: -1, by: 3, status: -1 };
  if (start === 1) {
    const m = guessMapping(rows[0]);
    if (m.id >= 0 && m.last >= 0) {
      const heads = rows[0].map(norm);
      const byIdx = heads.findIndex((h) => BY_NAMES.includes(h));
      const stIdx = heads.findIndex((h) => h === 'status' || h === 'statuscode');
      col = { id: m.id, last: m.last, interval: m.interval, unit: m.unit, by: byIdx >= 0 ? byIdx : m.owner, status: stIdx };
    }
  }
  const cell = (r, k) => (col[k] >= 0 ? (r[col[k]] ?? '').trim() : '');
  let order = dateOrder;
  if (order === 'auto') {
    const found = detectDateOrder(rows.slice(start).map((r) => r[col.last]));
    order = found === 'dmy' ? 'dmy' : 'mdy';
  }
  const labels = [], errors = [];
  rows.slice(start).forEach((r, i) => {
    const line = i + start + 1;
    if (!r.some((c) => String(c ?? '').trim())) return; // blank line
    const id = cell(r, 'id');
    if (!id) { errors.push(`Line ${line}: missing instrument ID`); return; }
    const rawDate = cell(r, 'last');
    const last = parseDate(rawDate, order);
    if (rawDate && !last) { errors.push(`Line ${line}: cannot read the date "${clipCell(rawDate)}"`); return; }
    const rawIv = cell(r, 'interval'), unit = cell(r, 'unit');
    const interval = rawIv && unit && /^\d+(\.\d+)?$/.test(rawIv) ? `${rawIv} ${unit}` : rawIv;
    if (interval && !parseInterval(interval, unitHint)) { errors.push(`Line ${line}: cannot read the interval "${clipCell(interval)}"`); return; }
    const st = cell(r, 'status'); // tracker handoff/export: 'failed' or 'Failed - do not use'
    const failed = /^failed$/i.test(st) || isFailResult(st);
    labels.push({ id, last, interval, due: dueFrom(last, interval, unitHint), by: cell(r, 'by'), line, ...(failed ? { failed: true } : {}) });
  });
  if (!labels.length) errors.push('No labels: no row could be read. Use columns ID, Last calibration, Interval and Calibrated by (a header row is optional), or paste the tracker CSV export.');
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
    const short = { calibrated: 'CAL', due: 'CAL DUE', donotuse: 'DO NOT USE', oos: 'OUT OF SERVICE', overdue: 'OVERDUE' }[v];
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
