// Pure logic for the calibration tracker. No DOM. Used by the page and by node:test.

export const FIELDS = ['id', 'description', 'location', 'last', 'interval', 'unit', 'owner', 'asFound', 'asLeft', 'cert', 'by'];
/** Audit fields kept per calibration record (our log template has them too). */
export const AUDIT = ['asFound', 'asLeft', 'cert', 'by'];

const ALIASES = {
  id: ['id', 'asset', 'assetid', 'assetno', 'gage', 'gageid', 'gauge', 'gaugeid', 'instrument', 'instrumentid', 'tag', 'tagno', 'serial', 'serialno', 'serialnumber', 'number', 'no', 'code'],
  description: ['description', 'desc', 'name', 'instrumentname', 'gagename', 'gaugename', 'equipment', 'type', 'item'],
  location: ['location', 'loc', 'area', 'department', 'dept', 'site', 'cell', 'line'],
  last: ['lastcalibration', 'lastcalibrated', 'lastcal', 'lastcaldate', 'calibrationdate', 'caldate', 'datecalibrated', 'lastcalibrationdate', 'last', 'date'],
  interval: ['interval', 'calibrationinterval', 'calinterval', 'frequency', 'freq', 'period', 'intervalmonths', 'intervaldays', 'months', 'days', 'cycle'],
  unit: ['unit', 'intervalunit', 'units', 'frequencyunit', 'periodunit'],
  owner: ['owner', 'responsible', 'custodian', 'assignedto', 'user', 'person', 'contact'],
  asFound: ['asfound', 'found', 'asfoundcondition', 'asfoundresult', 'asfoundstatus', 'conditionasfound', 'asreceived'],
  asLeft: ['asleft', 'left', 'asleftcondition', 'asleftresult', 'asleftstatus', 'conditionasleft', 'asreturned'],
  cert: ['certificateno', 'certificatenumber', 'certificate', 'certno', 'certnumber', 'certificateid', 'cert', 'certid', 'calibrationcertificate', 'report', 'reportno'],
  by: ['calibratedby', 'technician', 'performedby', 'calibrator', 'tech', 'by', 'calibrationby', 'doneby', 'calibrationlab', 'calibrationprovider'],
};
// Too short or too generic for the "contains" pass ("Days left" must not become As left).
const NO_PARTIAL = new Set(['found', 'left', 'cert', 'tech', 'report', 'certid']);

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
  // Second pass: partial matches (e.g. "Last calibration date (yyyy-mm-dd)"). Audit fields first, so
  // "Certificate number" is never taken as the ID.
  for (const f of [...AUDIT, ...FIELDS.filter((x) => !AUDIT.includes(x))]) {
    if (map[f] >= 0) continue;
    for (const alias of ALIASES[f]) {
      if (alias.length < 4 || NO_PARTIAL.has(alias)) continue;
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
    if (m[3].length === 2) y += y < 30 ? 2000 : 1900; // Excel's two-digit-year rule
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
  // 14-Mar-2025, 14 Mar 2025, 14-Mar-25 (Excel d-mmm-yy), 14.Mar.2025. Hyphen goes last in the class (a range otherwise).
  const yr = (t) => (t.length === 2 ? (+t < 30 ? 2000 : 1900) + +t : +t);
  m = s.match(/^(\d{1,2})[ ./-]?([A-Za-z]{3})[A-Za-z]*\.?[ .,/-]{0,3}(\d{4}|\d{2})$/);
  if (m) {
    const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    const y = yr(m[3]);
    return mo && valid(y, mo, +m[1]) ? iso(y, mo, +m[1]) : null;
  }
  // Mar 14, 2025 / Mar-14-2025 / March 14 25
  m = s.match(/^([A-Za-z]{3})[A-Za-z]*\.?[ -](\d{1,2})(?:st|nd|rd|th)?,?[ -](\d{4}|\d{2})$/);
  if (m) {
    const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1;
    const y = yr(m[3]);
    return mo && valid(y, mo, +m[2]) ? iso(y, mo, +m[2]) : null;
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
  n = Number(n); // lists saved by older versions may hold the interval as text ("12")
  const [y, m, d] = isoDate.split('-').map(Number);
  if (unitKey(unit) === 'days') {
    const dt = new Date(Date.UTC(y, m - 1, d) + n * 86400000);
    return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  const total = (y * 12 + (m - 1)) + n;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  return iso(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** 'days' for "days", "Days", "d", "dias"; 'months' for anything else. */
export const unitKey = (unit) => (/^\s*d/i.test(typeof unit === 'string' ? unit : '') ? 'days' : 'months');

export function nextDue(inst) {
  if (!inst.last || !inst.interval) return null;
  return addInterval(inst.last, inst.interval, inst.unit || 'months');
}

/**
 * True when free text says the instrument failed: Fail, Failed, Out of tolerance, OOT, Out of spec, Reject(ed),
 * Not OK, NOK, NG, Do not use, Non-conforming, Out of service, Scrapped, Retired. Conservative: empty text, numbers,
 * any pass wording (Pass, OK, In/Within tolerance, "Pass after adjustment") and negated failures ("Not failed") are false.
 */
export function isFailResult(text) {
  let s = String(prim(text) ?? '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  if (s.length > 2000) s = s.slice(0, 2000); // bound regex work on hostile input
  if (!s || (/\d/.test(s) && /^[-+\u00b1]?[\d.,\s]*[a-z%\u00b5\u03bc\u00b0/]{0,4}$/.test(s))) return false; // empty or a reading like "10.002 mm"
  // Clauses about the As found condition do not describe As left ("Failed as found, adjusted", "Fail (as found)").
  s = s.replace(/\s*[([]\s*(as[\s-]?found)\s*[)\]]/g, ' $1').split(/[,;()\[\]]+|\s+-\s+|\s+\u2013\s+/).filter((c) => !/\bas[\s-]?found\b/.test(c)).join(', ').trim();
  if (!s) return false;
  // Negated pass wording is a failure.
  if (/\b(not|isn't|is not|wasn't|was not)\s+(pass|passed|ok|okay|in tol\w*|within tol\w*|in spec\w*|within spec\w*|acceptable)\b/.test(s)) return true;
  if (/\bnon[\s-]?conform\w*/.test(s)) return true;
  // Drop negated failures ("not failed", "no failures", "did not fail") before looking for pass or fail words.
  s = s.replace(/\b(not|no|never|non|didn't|did not|without)[\s-]+(fail\w*|out of \w+|oot|reject\w*)/g, ' ');
  if (/\b(pass|passed|passes|ok|okay|in tol\w*|within tol\w*|in spec\w*|within spec\w*|acceptable)\b/.test(s)) return false;
  return /\bfail(s|ed|ing|ure)?\b/.test(s)
    || /\bout[\s-]+of[\s-]+(tol\w*|spec\w*|cal\w*|service|limits?)\b/.test(s)
    || /\b(exceed\w*|beyond|outside)\s+(the\s+)?(tol\w*|spec\w*|limits?)\b/.test(s)
    || /\b(oot|nok|rejected|reject|scrapped|scrap|retired|condemned|inoperative)\b/.test(s)
    || /\bdo(?: not|n't) use\b/.test(s)
    || /^n\.?g\.?$/.test(s);
}

/**
 * failed | overdue | due30 | due60 | due90 | ok | unknown.
 * 'failed' (ISO 9001 7.1.5: not fit for use) wins over the due date when the newest record's As left fails.
 * Only As left counts: As found "Fail" with As left empty is ambiguous (it may have been adjusted), so the
 * due date decides. Recording a new calibration with a passing As left brings the due-date status back.
 */
export function statusOf(inst, today) {
  if (isFailResult(latestRecord(inst).asLeft)) return 'failed';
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
  const out = { failed: 0, overdue: 0, due30: 0, due60: 0, due90: 0, ok: 0, unknown: 0, total: list.length };
  for (const i of list) out[statusOf(i, today)]++;
  return out;
}

export const todayISO = (d = new Date()) => iso(d.getFullYear(), d.getMonth() + 1, d.getDate());

/** Turn parsed rows into instruments. rows[0] is the header. Returns {items, errors}. */
export function importRows(rows, mapping, { dateOrder = 'mdy', unitHint = 'months' } = {}) {
  const items = [], errors = [], seen = new Map();
  const get = (r, f) => (mapping[f] >= 0 ? (r[mapping[f]] ?? '').trim() : '');
  rows.slice(1).forEach((r, k) => {
    const line = k + 2;
    const id = get(r, 'id');
    if (!id) { errors.push({ line, reason: 'missing ID' }); return; }
    if (seen.has(id)) errors.push({ line, reason: `duplicate ID "${id}" (also on row ${seen.get(id)}): rows were merged, this later row wins`, duplicate: true });
    else seen.set(id, line);
    const rawLast = get(r, 'last');
    const last = rawLast ? parseDate(rawLast, dateOrder) : null;
    if (rawLast && !last) errors.push({ line, reason: `could not read date "${rawLast}"` });
    const unitCol = get(r, 'unit');
    const iv = parseInterval(get(r, 'interval'), unitCol || unitHint);
    if (get(r, 'interval') && !iv) errors.push({ line, reason: `could not read interval "${get(r, 'interval')}"` });
    const rec = { date: last, asFound: get(r, 'asFound'), asLeft: get(r, 'asLeft'), cert: get(r, 'cert'), by: get(r, 'by') };
    items.push({
      id, description: get(r, 'description'), location: get(r, 'location'), owner: get(r, 'owner'),
      last, interval: iv ? iv.n : null, unit: iv ? iv.unit : unitKey(unitHint), history: last ? [rec] : [],
    });
  });
  return { items, errors };
}

const hasDetails = (r) => AUDIT.some((k) => r[k]);
// Stored data can be anything (hand-edited or hostile localStorage): objects become '' so String() never throws.
const prim = (v) => (v !== null && typeof v === 'object' ? '' : v);
const clean = (v) => String(prim(v) ?? '').trim();

/** One history record {date, asFound, asLeft, cert, by}. Older versions saved plain date strings. */
export function normalizeRecord(r) {
  if (typeof r === 'string') return { date: r, asFound: '', asLeft: '', cert: '', by: '' };
  if (!r || typeof r !== 'object') return null;
  const date = parseDate(prim(r.date));
  if (!date) return null;
  return { date, asFound: clean(r.asFound), asLeft: clean(r.asLeft), cert: clean(r.cert), by: clean(r.by) };
}

/**
 * Bring an instrument saved by any version up to date: history as records sorted by date, interval as a
 * number (old lists may hold "12" or "12 months"), unit as 'months' or 'days'. Returns null when unusable.
 */
export function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object' || clean(raw.id) === '') return null;
  const item = { ...raw, id: clean(raw.id) };
  for (const k of ['description', 'location', 'owner']) item[k] = clean(raw[k]);
  item.last = raw.last ? parseDate(prim(raw.last)) : null;
  if (raw.interval == null || raw.interval === '') item.interval = null;
  else {
    const iv = parseInterval(prim(raw.interval), unitKey(raw.unit));
    item.interval = iv ? iv.n : null;
    item.unit = iv ? iv.unit : unitKey(raw.unit);
  }
  item.unit = item.unit ? unitKey(item.unit) : 'months';
  const recs = (Array.isArray(raw.history) ? raw.history : []).map(normalizeRecord).filter(Boolean);
  const byDate = new Map();
  for (const r of recs) { const o = byDate.get(r.date); if (!o || hasDetails(r) || !hasDetails(o)) byDate.set(r.date, r); }
  if (item.last && !byDate.has(item.last)) byDate.set(item.last, normalizeRecord(item.last));
  item.history = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return item;
}

/** The newest calibration record, or an empty one. */
export function latestRecord(inst) {
  const h = inst.history || [];
  const r = h.length ? normalizeRecord(h[h.length - 1]) : null;
  return r || { date: inst.last || '', asFound: '', asLeft: '', cert: '', by: '' };
}

const blank = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/**
 * Merge imported items into a list by ID (imported wins; calibration records of both are kept).
 * A blank imported cell never erases a saved value: a sheet without a Location column, or with an empty cell,
 * keeps the old location. The unit only comes with an interval, so '90' days is never re-read as 90 months.
 */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function mergeById(list, incoming) {
  const map = new Map(list.map((i) => [i.id, i]));
  for (const i of incoming) {
    const old = map.get(i.id) || {};
    const merged = { ...old };
    for (const [k, v] of Object.entries(i)) {
      if (k === 'history' || UNSAFE_KEYS.has(k) || blank(v)) continue;
      if (k === 'unit' && blank(i.interval) && !blank(old.interval)) continue;
      merged[k] = v;
    }
    const arr = (h) => (Array.isArray(h) ? h : []);
    if (old.history || i.history) merged.history = [...arr(old.history), ...arr(i.history)];
    map.set(i.id, normalizeItem(merged) || merged);
  }
  return [...map.values()];
}

/**
 * Record a calibration: new last date, and a history record with the optional audit details
 * {asFound, asLeft, cert, by}. A bare record on the same date (from an import or an edit) is replaced.
 */
export function recordCalibration(inst, dateISO, details = {}) {
  const rec = { date: dateISO, asFound: clean(details.asFound), asLeft: clean(details.asLeft), cert: clean(details.cert), by: clean(details.by) };
  const history = (inst.history || []).map(normalizeRecord).filter(Boolean)
    .filter((r) => !(r.date === dateISO && !hasDetails(r)));
  history.push(rec);
  history.sort((a, b) => a.date.localeCompare(b.date));
  return { ...inst, last: dateISO, history };
}

/**
 * Neutralize spreadsheet formulas in user text (CSV/formula injection): a cell starting with = + - @ tab or CR
 * gets a leading apostrophe, so Excel and Sheets show it as text instead of running it.
 */
export const formulaSafe = (v) => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };

const csvCell = (v) => {
  const s = formulaSafe(v);
  return /[",;\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Plain-English status for people; the short code (overdue, due30...) stays for formulas and filters. */
export const STATUS_TEXT = {
  failed: 'Failed - do not use', overdue: 'Overdue', due30: 'Due within 30 days', due60: 'Due in 31-60 days', due90: 'Due in 61-90 days',
  ok: 'OK', unknown: 'No date or interval',
};

/** "1 month", "12 months", "1 day", "90 days". */
export function intervalText(n, unit = 'months') {
  if (!n) return '';
  const u = unit === 'days' ? 'day' : 'month';
  return `${n} ${u}${Number(n) === 1 ? '' : 's'}`;
}

export function toCSV(list, today) {
  const head = ['ID', 'Description', 'Location', 'Last calibration', 'Interval', 'Unit', 'Owner', 'Next due', 'Status', 'Status code',
    'As found', 'As left', 'Certificate no.', 'Calibrated by'];
  const lines = [head.join(',')];
  for (const i of list) {
    const st = today ? statusOf(i, today) : '';
    const r = latestRecord(i);
    lines.push([i.id, i.description, i.location, i.last, i.interval, i.unit, i.owner, nextDue(i),
      st ? STATUS_TEXT[st] : '', st, r.asFound, r.asLeft, r.cert, r.by].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

/** Every calibration record, one row each, oldest first per instrument: the audit trail. */
export function historyCSV(list) {
  const head = ['ID', 'Description', 'Location', 'Calibration date', 'As found', 'As left', 'Certificate no.', 'Calibrated by'];
  const lines = [head.join(',')];
  for (const i of list) {
    for (const r of (i.history || []).map(normalizeRecord).filter(Boolean)) {
      lines.push([i.id, i.description, i.location, r.date, r.asFound, r.asLeft, r.cert, r.by].map(csvCell).join(','));
    }
  }
  return lines.join('\r\n') + '\r\n';
}

/** localStorage key the sticker generator reads once when opened with ?from=tracker. */
export const STICKER_HANDOFF_KEY = 'jl-calibration-sticker-handoff';

/**
 * CSV for the sticker generator: ID, last date, interval, unit, calibrated by (latest record, else owner), and
 * Status = 'failed' when the latest As left failed, so the sticker prints DO NOT USE.
 */
export function stickerCSV(list) {
  const lines = [['ID', 'Last calibration', 'Interval', 'Unit', 'Calibrated by', 'Status'].join(',')];
  // Only our own parser reads this (never a spreadsheet), so no formula apostrophe: it would print on the sticker.
  const cellQ = (v) => { const s = String(v ?? ''); return /[",;\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  for (const i of list) {
    const r = latestRecord(i);
    lines.push([i.id, i.last, i.interval, i.unit, r.by || i.owner, isFailResult(r.asLeft) ? 'failed' : ''].map(cellQ).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

const icsEscape = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');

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

/**
 * Where an .ics event goes. A due date already past would land in the past and never remind,
 * so overdue items go on `today` and are flagged. Returns {date, overdue}.
 */
export function icsDate(due, today) {
  if (today && due < today) return { date: today, overdue: true };
  return { date: due, overdue: false };
}

/**
 * All-day events on each next-due date, with a reminder 7 days before. Overdue items go on today,
 * with OVERDUE in the title and a reminder at 9:00 that day.
 */
export function toICS(list, now = new Date(), today = todayISO(now)) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jarbas Labs//Calibration Tracker//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Calibration due dates'];
  for (const i of list) {
    const due = nextDue(i);
    if (!due) continue;
    const at = icsDate(due, today);
    const start = at.date.replace(/-/g, '');
    const end = addInterval(at.date, 1, 'days').replace(/-/g, '');
    const uidPart = String(i.id).replace(/[^A-Za-z0-9._-]/g, '_');
    const desc = [at.overdue && `OVERDUE since ${due}: tag it out of use until it is calibrated.`,
      i.description, i.location && `Location: ${i.location}`, i.owner && `Owner: ${i.owner}`,
      i.last && `Last calibration: ${i.last}`, i.interval && `Interval: ${intervalText(i.interval, i.unit)}`].filter(Boolean).join('\n');
    const title = `${at.overdue ? `OVERDUE calibration (was due ${due})` : 'Calibration due'}: ${i.id}${i.description ? ' ' + i.description : ''}`;
    lines.push('BEGIN:VEVENT', `UID:${uidPart}-${at.overdue ? 'overdue' : start}@calibration.jarbaslabs.dev`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${icsEscape(title)}`, `DESCRIPTION:${icsEscape(desc)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY',
      ...(at.overdue ? [`DESCRIPTION:${icsEscape(`OVERDUE calibration: ${i.id}`)}`, 'TRIGGER:PT9H']
        : [`DESCRIPTION:${icsEscape(`Calibration due in 7 days: ${i.id}`)}`, 'TRIGGER:-P7D']), 'END:VALARM',
      'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
