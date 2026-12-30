// Pure logic for the calibration tracker. No DOM. Used by the page and by node:test.

export const FIELDS = ['id', 'description', 'location', 'last', 'interval', 'unit', 'owner'];

const ALIASES = {
  id: ['id', 'asset', 'assetid', 'assetno', 'gage', 'gageid', 'gauge', 'gaugeid', 'instrument', 'instrumentid', 'tag', 'tagno', 'serial', 'serialno', 'serialnumber', 'number', 'no', 'code'],
  description: ['description', 'desc', 'name', 'instrumentname', 'gagename', 'gaugename', 'equipment', 'type', 'item'],
  location: ['location', 'loc', 'area', 'department', 'dept', 'site', 'cell', 'line'],
  last: ['lastcalibration', 'lastcalibrated', 'lastcal', 'lastcaldate', 'calibrationdate', 'caldate', 'datecalibrated', 'lastcalibrationdate', 'last', 'date'],
  interval: ['interval', 'calibrationinterval', 'calinterval', 'frequency', 'freq', 'period', 'intervalmonths', 'intervaldays', 'months', 'days', 'cycle'],
  unit: ['unit', 'intervalunit', 'units', 'frequencyunit', 'periodunit'],
  owner: ['owner', 'responsible', 'custodian', 'assignedto', 'user', 'person', 'contact'],
};

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Pick ; , or tab: the one that appears most often outside quotes on the first line. */
export function detectDelimiter(text) {
  const first = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let q = false;
  for (const ch of first) {
    if (ch === '"') q = !q;
    else if (!q && ch in counts) counts[ch]++;
  }
  let best = ',';
  for (const d of [';', '\t']) if (counts[d] > counts[best]) best = d;
  return best;
}

/** RFC 4180-ish parser: quoted fields, doubled quotes, newlines inside quotes, CRLF. Drops blank rows. */
export function parseCSV(text, delimiter) {
  const src = String(text).replace(/^\uFEFF/, '');
  const d = delimiter ?? detectDelimiter(src);
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += ch;
    } else if (ch === '"' && field === '') q = true;
    else if (ch === d) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

/** Map our fields to column indexes from a header row. Unmatched fields get -1. */
export function guessMapping(headers) {
  const h = headers.map(norm);
  const map = {};
  const used = new Set();
  for (const f of FIELDS) {
    map[f] = -1;
    for (const alias of ALIASES[f]) {
      const i = h.findIndex((x, j) => !used.has(j) && x === alias);
      if (i >= 0) { map[f] = i; used.add(i); break; }
    }
  }
  // Second pass: partial matches (e.g. "Last calibration date (yyyy-mm-dd)").
  for (const f of FIELDS) {
    if (map[f] >= 0) continue;
    for (const alias of ALIASES[f]) {
      if (alias.length < 4) continue;
      const i = h.findIndex((x, j) => !used.has(j) && x.includes(alias));
      if (i >= 0) { map[f] = i; used.add(i); break; }
    }
  }
  return map;
}

/** True when the mapping has the columns we cannot work without. */
export const mappingComplete = (m) => m.id >= 0 && m.last >= 0 && m.interval >= 0;

const pad = (n) => String(n).padStart(2, '0');
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysInMonth = (y, m) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

function valid(y, m, d) {
  return y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

/**
 * Parse a date into YYYY-MM-DD, or null. order is 'mdy' or 'dmy' for slash/dot/dash dates
 * with the year last; ISO (YYYY-MM-DD, YYYY/MM/DD) always works. Two-digit years mean 20xx.
 * Excel serial numbers (e.g. 46036) are accepted too.
 */
export function parseDate(value, order = 'mdy') {
  const s = String(value ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    return valid(y, mo, d) ? iso(y, mo, d) : null;
  }
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:[ T].*)?$/);
  if (m) {
    let y = +m[3];
    if (m[3].length === 2) y += 2000;
    const [a, b] = [+m[1], +m[2]];
    const [mo, d] = order === 'dmy' ? [b, a] : [a, b];
    return valid(y, mo, d) ? iso(y, mo, d) : null;
  }
  m = s.match(/^(\d{5})(?:\.\d+)?$/);
  if (m) {
    const t = Date.UTC(1899, 11, 30) + +m[1] * 86400000;
    const dt = new Date(t);
    return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[A-Za-z]*\.?[ -,]*(\d{4})$/);
  if (m) {
    const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    return mo && valid(+m[3], mo, +m[1]) ? iso(+m[3], mo, +m[1]) : null;
  }
  m = s.match(/^([A-Za-z]{3})[A-Za-z]*\.? (\d{1,2}),? (\d{4})$/);
  if (m) {
    const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1;
    return mo && valid(+m[3], mo, +m[2]) ? iso(+m[3], mo, +m[2]) : null;
  }
  return null;
}

/** Look at many date strings: 'mdy', 'dmy', or 'ambiguous' (all could be either), or 'iso' if none use day/month order. */
export function detectDateOrder(values) {
  let sawDM = false, mdyOk = true, dmyOk = true;
  for (const v of values) {
    const m = String(v ?? '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})/);
    if (!m) continue;
    sawDM = true;
    const [a, b] = [+m[1], +m[2]];
    if (a > 12) mdyOk = false;
    if (b > 12) dmyOk = false;
  }
  if (!sawDM) return 'iso';
  if (mdyOk && !dmyOk) return 'mdy';
  if (dmyOk && !mdyOk) return 'dmy';
  return 'ambiguous';
}

/** "12", "12 months", "6m", "90 days", "1 year", "annual", "weekly" -> {n, unit} or null. */
export function parseInterval(value, unitHint = 'months') {
  const s = String(value ?? '').trim().toLowerCase();
  if (!s) return null;
  const words = { annual: [12, 'months'], annually: [12, 'months'], yearly: [12, 'months'], monthly: [1, 'months'],
    quarterly: [3, 'months'], semiannual: [6, 'months'], 'semi-annual': [6, 'months'], biannual: [6, 'months'],
    weekly: [7, 'days'], biennial: [24, 'months'] };
  if (words[s]) return { n: words[s][0], unit: words[s][1] };
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*([a-z]*)\.?$/);
  if (!m) return null;
  let n = parseFloat(m[1].replace(',', '.'));
  const u = m[2] || norm(unitHint);
  let unit;
  if (/^(d|day|days|dias?)$/.test(u)) unit = 'days';
  else if (/^(w|wk|wks|week|weeks)$/.test(u)) { unit = 'days'; n *= 7; }
  else if (/^(y|yr|yrs|year|years|anos?)$/.test(u)) { unit = 'months'; n *= 12; }
  else if (/^(m|mo|mos|mon|month|months|mes|meses)$/.test(u)) unit = 'months';
  else return null;
  n = Math.round(n);
  return n > 0 ? { n, unit } : null;
}

export function toUTC(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 86400000);

/** Add an interval. Months clamp to the month end: Jan 31 + 1 month = Feb 28 (or 29). */
export function addInterval(isoDate, n, unit) {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (unit === 'days') {
    const dt = new Date(Date.UTC(y, m - 1, d) + n * 86400000);
    return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  const total = (y * 12 + (m - 1)) + n;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  return iso(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function nextDue(inst) {
  if (!inst.last || !inst.interval) return null;
  return addInterval(inst.last, inst.interval, inst.unit || 'months');
}

/** overdue | due30 | due60 | due90 | ok | unknown */
export function statusOf(inst, today) {
  const due = nextDue(inst);
  if (!due) return 'unknown';
  const left = daysBetween(today, due);
  if (left < 0) return 'overdue';
  if (left <= 30) return 'due30';
  if (left <= 60) return 'due60';
  if (left <= 90) return 'due90';
  return 'ok';
}

export function summarize(list, today) {
  const out = { overdue: 0, due30: 0, due60: 0, due90: 0, ok: 0, unknown: 0, total: list.length };
  for (const i of list) out[statusOf(i, today)]++;
  return out;
}

export const todayISO = (d = new Date()) => iso(d.getFullYear(), d.getMonth() + 1, d.getDate());

/** Turn parsed rows into instruments. rows[0] is the header. Returns {items, errors}. */
export function importRows(rows, mapping, { dateOrder = 'mdy', unitHint = 'months' } = {}) {
  const items = [], errors = [];
  const get = (r, f) => (mapping[f] >= 0 ? (r[mapping[f]] ?? '').trim() : '');
  rows.slice(1).forEach((r, k) => {
    const line = k + 2;
    const id = get(r, 'id');
    if (!id) { errors.push({ line, reason: 'missing ID' }); return; }
    const rawLast = get(r, 'last');
    const last = rawLast ? parseDate(rawLast, dateOrder) : null;
    if (rawLast && !last) errors.push({ line, reason: `could not read date "${rawLast}"` });
    const unitCol = get(r, 'unit');
    const iv = parseInterval(get(r, 'interval'), unitCol || unitHint);
    if (get(r, 'interval') && !iv) errors.push({ line, reason: `could not read interval "${get(r, 'interval')}"` });
    items.push({
      id, description: get(r, 'description'), location: get(r, 'location'), owner: get(r, 'owner'),
      last, interval: iv ? iv.n : null, unit: iv ? iv.unit : unitHint, history: last ? [last] : [],
    });
  });
  return { items, errors };
}

/** Merge imported items into a list by ID (imported wins). */
export function mergeById(list, incoming) {
  const map = new Map(list.map((i) => [i.id, i]));
  for (const i of incoming) map.set(i.id, { ...(map.get(i.id) || {}), ...i });
  return [...map.values()];
}

/** Record a calibration: new last date, keep a short history. */
export function recordCalibration(inst, dateISO) {
  const history = [...(inst.history || [])];
  if (!history.includes(dateISO)) history.push(dateISO);
  history.sort();
  return { ...inst, last: dateISO, history };
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",;\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCSV(list, today) {
  const head = ['ID', 'Description', 'Location', 'Last calibration', 'Interval', 'Unit', 'Owner', 'Next due', 'Status'];
  const lines = [head.join(',')];
  for (const i of list) {
    lines.push([i.id, i.description, i.location, i.last, i.interval, i.unit, i.owner, nextDue(i),
      today ? statusOf(i, today) : ''].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

const icsEscape = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fold lines to 75 octets as RFC 5545 asks (continuation lines start with a space). */
export function foldLine(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '', curLen = 0, limit = 75;
  for (const ch of line) {
    const l = new TextEncoder().encode(ch).length;
    if (curLen + l > limit) { out.push(cur); cur = ''; curLen = 0; limit = 74; }
    cur += ch; curLen += l;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** All-day events on each next-due date, with a reminder 7 days before. */
export function toICS(list, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jarbas Labs//Calibration Tracker//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Calibration due dates'];
  for (const i of list) {
    const due = nextDue(i);
    if (!due) continue;
    const start = due.replace(/-/g, '');
    const end = addInterval(due, 1, 'days').replace(/-/g, '');
    const uidPart = String(i.id).replace(/[^A-Za-z0-9._-]/g, '_');
    const desc = [i.description, i.location && `Location: ${i.location}`, i.owner && `Owner: ${i.owner}`,
      i.last && `Last calibration: ${i.last}`, i.interval && `Interval: ${i.interval} ${i.unit}`].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${uidPart}-${start}@calibration.jarbaslabs.dev`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${icsEscape(`Calibration due: ${i.id}${i.description ? ' ' + i.description : ''}`)}`,
      `DESCRIPTION:${icsEscape(desc)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(`Calibration due in 7 days: ${i.id}`)}`, 'TRIGGER:-P7D', 'END:VALARM',
      'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
