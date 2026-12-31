// Pure logic for the calibration certificate template: presets, pass/fail, CSV, tracker item.
// No DOM. Used by page.js and node:test.
import { addInterval, mergeById, normalizeItem } from '../calib.js';

/** Fixed line printed on every certificate. Lives in the HTML too; the form cannot change it. */
export const FOOTER = 'Internal calibration record. Not an accredited calibration certificate.';

/** localStorage key of the tracker's list (same as app.js). */
export const TRACKER_KEY = 'jl-calibration-v1';

const MAX = 2000; // longest text kept per field; longer input is cut so typing and printing stay fast
const MAX_NOTES = 10000;
export const MAX_POINTS = 50;
// Objects (e.g. a hand-edited draft) become '' so String() never throws on {"toString":1}.
export const clip = (v, n = MAX) => String(v !== null && typeof v === 'object' ? '' : v ?? '').slice(0, n);

/**
 * Typical test points per instrument type. Tolerance is "±value" in the unit, or "N%" of the nominal value.
 * These are common starting points, not a standard: users should type the spec of their own instrument.
 */
export const PRESETS = {
  generic: { label: 'Generic instrument', description: '', unit: '', interval: 12, points: [
    ['', ''], ['', ''], ['', ''],
  ] },
  scale: { label: 'Weighing scale', description: 'Weighing scale, 30 kg capacity, 1 g readability', unit: 'kg', interval: 12, points: [
    ['0', '0.002'], ['5', '0.005'], ['10', '0.01'], ['20', '0.01'], ['30', '0.015'],
  ] },
  pressure: { label: 'Pressure gauge', description: 'Pressure gauge 0-10 bar, class 1.0', unit: 'bar', interval: 12, points: [
    ['0', '0.1'], ['2.5', '0.1'], ['5', '0.1'], ['7.5', '0.1'], ['10', '0.1'],
  ] },
  caliper: { label: 'Vernier caliper', description: 'Vernier / digital caliper 0-150 mm, 0.01 mm', unit: 'mm', interval: 12, points: [
    ['0', '0.02'], ['25', '0.03'], ['50', '0.03'], ['100', '0.03'], ['150', '0.03'],
  ] },
  micrometer: { label: 'Micrometer', description: 'Outside micrometer 0-25 mm, 0.001 mm', unit: 'mm', interval: 12, points: [
    ['0', '0.002'], ['5.1', '0.004'], ['10.3', '0.004'], ['15', '0.004'], ['20.2', '0.004'], ['25', '0.004'],
  ] },
  thermometer: { label: 'Thermometer', description: 'Digital thermometer -50 to 200 °C', unit: '°C', interval: 12, points: [
    ['0', '0.5'], ['25', '0.5'], ['50', '0.5'], ['100', '1'],
  ] },
  torque: { label: 'Torque wrench', description: 'Click-type torque wrench 20-100 N·m', unit: 'N·m', interval: 12, points: [
    ['20', '4%'], ['60', '4%'], ['100', '4%'],
  ] },
};

/** "1.5", "1,5", "-0.02", "+3" -> number; anything else -> null. */
export function num(v) {
  const s = String(v ?? '').trim().replace(/^\+/, '').replace(/^±/, '');
  if (!s || s.length > 40) return null;
  const t = /^-?\d+,\d+$/.test(s) ? s.replace(',', '.') : s;
  if (!/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Allowed deviation for a point: "0.02" -> 0.02, "4%" of nominal 60 -> 2.4. null when unusable. */
export function tolerance(tol, nominal) {
  const s = String(tol ?? '').trim();
  const pct = /^±?\s*([\d.,]+)\s*%$/.exec(s);
  if (pct) { const p = num(pct[1]); const n = num(nominal); return p == null || n == null ? null : Math.abs(n) * p / 100; }
  const t = num(s);
  return t == null ? null : Math.abs(t);
}

// Tiny slack so 10.01 - 10 <= 0.01 is not lost to floating point.
const within = (reading, nominal, tol) => Math.abs(reading - nominal) <= tol + 1e-9 * Math.max(1, Math.abs(nominal), tol);

/** 'pass' | 'fail' | '' (not enough numbers) for one reading. */
export function judge(reading, nominal, tol) {
  const r = num(reading), n = num(nominal), t = tolerance(tol, nominal);
  if (r == null || n == null || t == null) return '';
  return within(r, n, t) ? 'pass' : 'fail';
}

/** One test point with its error and results. As left defaults to as found when left blank (no adjustment). */
export function evalPoint(p) {
  const nominal = clip(p.nominal, 40), asFound = clip(p.asFound, 40), asLeftRaw = clip(p.asLeft, 40), tol = clip(p.tol, 40);
  const asLeft = asLeftRaw.trim() === '' ? asFound : asLeftRaw;
  const n = num(nominal), f = num(asFound), l = num(asLeft);
  const err = (v) => (v == null || n == null ? '' : String(Number((v - n).toPrecision(10))));
  return {
    nominal, asFound, asLeft: asLeftRaw, tol,
    errorFound: err(f), errorLeft: err(l),
    found: judge(asFound, nominal, tol), left: judge(asLeft, nominal, tol),
  };
}

/** Overall result: 'pass' if every judged as-left point passes, 'fail' if any fails, '' if none judged. */
export function overall(points) {
  const ev = points.map(evalPoint);
  const left = ev.map((e) => e.left).filter(Boolean);
  const found = ev.map((e) => e.found).filter(Boolean);
  return {
    result: !left.length ? '' : left.includes('fail') ? 'fail' : 'pass',
    foundOut: found.filter((r) => r === 'fail').length,
    judged: left.length,
  };
}

/** Tracker units are months and days: years -> months, weeks -> days. */
export function trackerInterval(n, unit) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v) || v <= 0 || v > 1200) return null;
  if (unit === 'years') return { n: v * 12, unit: 'months' };
  if (unit === 'weeks') return { n: v * 7, unit: 'days' };
  return { n: v, unit: unit === 'days' ? 'days' : 'months' };
}

const isISO = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d ?? ''));

/** Next due date (YYYY-MM-DD) from the calibration date and interval, or ''. */
export function nextDueDate(date, n, unit) {
  const iv = trackerInterval(n, unit);
  return isISO(date) && iv ? addInterval(date, iv.n, iv.unit) : '';
}

/** Normalize the whole form: clipped text, at most MAX_POINTS points, computed due date. */
export function normalize(c = {}) {
  const out = {};
  for (const k of FIELDS) out[k] = clip(c[k], k === 'notes' ? MAX_NOTES : MAX);
  out.points = (Array.isArray(c.points) ? c.points : []).slice(0, MAX_POINTS).map((p) => ({
    nominal: clip(p?.nominal, 40), asFound: clip(p?.asFound, 40), asLeft: clip(p?.asLeft, 40), tol: clip(p?.tol, 40),
  }));
  out.due = out.dueOverride && isISO(out.dueOverride) ? out.dueOverride : nextDueDate(out.date, out.interval, out.unitInterval);
  return out;
}

/** Form fields, in the order used by the CSV. */
export const FIELDS = ['certNo', 'instrument', 'instrumentId', 'serial', 'manufacturer', 'location', 'date', 'interval',
  'unitInterval', 'dueOverride', 'refStandard', 'refId', 'traceability', 'temperature', 'humidity', 'technician', 'approvedBy',
  'units', 'notes'];

export const FIELD_LABEL = {
  certNo: 'Certificate no.', instrument: 'Instrument', instrumentId: 'Instrument ID', serial: 'Serial no.',
  manufacturer: 'Manufacturer / model', location: 'Location', date: 'Calibration date', interval: 'Interval',
  unitInterval: 'Interval unit', dueOverride: 'Next due (typed)', refStandard: 'Reference standard', refId: 'Reference standard ID',
  traceability: 'Traceability', temperature: 'Temperature', humidity: 'Relative humidity', technician: 'Calibrated by',
  approvedBy: 'Approved by', units: 'Units', notes: 'Notes',
};

export const RESULT_TEXT = { pass: 'Pass', fail: 'Fail', '': '' };

// Copy of the tracker's formulaSafe (calib.js), kept here so this page does not depend on its CSV internals.
// Only a plain signed number ("+4.2%", "-0.02") skips the ' after the file's own separator: a sheet that splits
// pasted text on that separator ignoring quotes (Sheets "Split text to columns", Excel Text to Columns with no
// qualifier) would otherwise get a live =IMAGE(...) cell (seguranca 31/12 09:45). Sticky + no backtracking: linear.
const SIGNED_NUM = /[+\-][\d. %\u00a0]*(?=[,;]|$)/y;
const signedNum = (str, i) => { SIGNED_NUM.lastIndex = i; return SIGNED_NUM.test(str); };
export const formulaSafe = (v, sep) => {
  const s = String(v ?? '');
  // sep = the separator of the file being written (',' or ';'). Every cell holding , or ; leaves in quotes, so a
  // reader using that same separator never splits there: "Out of tolerance, +4.2%" stays clean in a ',' file.
  // The OTHER separators (a ',' file opened by a ';' Excel, tab, line breaks) still get the '. A tab in the run
  // keeps it protected, and so does a cell with a line break (a pasted CSV splits lines before honoring quotes).
  // No sep (or any other value) = protect after all of them, the safest default.
  const own = (sep === ',' || sep === ';') && !/[\r\n]/.test(s);
  // Also after a , ; tab or line break inside the text: Excel in a decimal-comma locale splits .csv on ';' (and a
  // ';' file opened in a ',' locale splits on ','), ignoring our quotes when they are not at the start of its field,
  // and a pasted CSV splits on line breaks, so "x;=HYPERLINK(...)" would start a live cell there.
  // Full-width ＝＋－＠ too: Excel in CJK locales treats them as formula starts. A run of quotes counts too:
  // ";""=1" would reopen a quoted field that starts with "=" in a ";" reader (seguranca 31/12 03:45).
  return (/^'*[ \t\r\n"\u00a0\u3000]*[=+\-@＝＋－＠]|^'*[\t\r]/.test(s) ? `'${s}` : s) // also behind spaces/NBSP/U+3000/quotes; apostrophes counted for round-trip (seguranca 31/12 06:15)
  // Each match takes the whole delimiter/space run and checks the next char (no lookahead), so a long run of
  // tabs stays linear instead of being rescanned from every tab (quadratic, seguranca 31/12 04:30).
    .replace(/[,;\t\r\n][ \t"\u00a0\u3000]*/g, (m, at, str) => (/[=+\-@＝＋－＠]/.test(str[at + m.length] || '') && !(own && m[0] === sep && !m.includes('\t') && signedNum(str, at + m.length)) ? `${m}'` : m));
};
const cell = (v) => {
  const s = formulaSafe(v, ','); // this file is always comma-separated
  return /[",;\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV: certificate fields as Field,Value lines, a blank line, then the test points table, then the footer. */
export function certCSV(raw) {
  const c = normalize(raw);
  const o = overall(c.points);
  const lines = [['Field', 'Value'].map(cell).join(',')];
  for (const k of FIELDS) if (k !== 'dueOverride') lines.push([FIELD_LABEL[k], c[k]].map(cell).join(','));
  lines.push(['Next due', c.due].map(cell).join(','));
  lines.push(['Result', RESULT_TEXT[o.result]].map(cell).join(','));
  lines.push('');
  lines.push(['Nominal', 'As found', 'Error as found', 'As found result', 'As left', 'Error as left', 'Tolerance (±)', 'As left result'].map(cell).join(','));
  for (const p of c.points.map(evalPoint)) {
    if (![p.nominal, p.asFound, p.asLeft, p.tol].some((s) => s.trim())) continue;
    lines.push([p.nominal, p.asFound, p.errorFound, RESULT_TEXT[p.found], p.asLeft, p.errorLeft, p.tol, RESULT_TEXT[p.left]].map(cell).join(','));
  }
  lines.push('');
  lines.push(cell(FOOTER));
  return `${lines.join('\r\n')}\r\n`;
}

/** Short as-found / as-left text for the tracker's history. */
export function summary(points) {
  const ev = points.map(evalPoint);
  const f = ev.filter((e) => e.found), l = ev.filter((e) => e.left);
  const txt = (arr, k) => {
    if (!arr.length) return '';
    const bad = arr.filter((e) => e[k] === 'fail').length;
    return bad ? `Out of tolerance (${bad} of ${arr.length} points)` : 'In tolerance';
  };
  const adjusted = ev.some((e) => e.asLeft.trim() !== '' && e.asLeft.trim() !== e.asFound.trim());
  const left = txt(l, 'left');
  return { asFound: txt(f, 'found'), asLeft: left && adjusted ? `${left}, adjusted` : left };
}

/** The certificate as one tracker instrument ({id, description, location, last, interval, unit, history}). */
export function trackerItem(raw) {
  const c = normalize(raw);
  const id = c.instrumentId.trim();
  if (!id) return { error: 'Type the instrument ID first: the tracker lists instruments by ID.' };
  if (!isISO(c.date)) return { error: 'Pick the calibration date first.' };
  const iv = trackerInterval(c.interval, c.unitInterval);
  if (!iv) return { error: 'Type the calibration interval first (for example 12 months).' };
  const s = summary(c.points);
  const by = [c.technician.trim(), c.approvedBy.trim() ? `approved ${c.approvedBy.trim()}` : ''].filter(Boolean).join(', ');
  const item = { id, last: c.date, interval: iv.n, unit: iv.unit,
    history: [{ date: c.date, asFound: s.asFound, asLeft: s.asLeft, cert: c.certNo.trim(), by }] };
  // Empty fields are left out so a merge does not blank what the tracker already has (owner, location...).
  if (c.instrument.trim()) item.description = c.instrument.trim();
  if (c.location.trim()) item.location = c.location.trim();
  return { item };
}

/** Merge the item into a stored tracker list (any JSON text, possibly broken). */
export function addToTrackerList(storedText, item) {
  let list = [];
  try { list = JSON.parse(storedText) || []; } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  // Same cleanup the tracker does on load, so odd stored values (history: {} or 5) cannot break the merge.
  list = list.map((i) => { try { return normalizeItem(i); } catch { return null; } }).filter(Boolean);
  // A certificate for an older calibration adds to the history but does not move "last" back in time.
  const old = list.find((i) => i.id === item.id);
  let inc = old && typeof old.last === 'string' && old.last > item.last ? { ...item, last: old.last } : item;
  // An instrument already in the tracker keeps its own interval, description and location: the form's defaults
  // (12 months) must never silently move a due date. The certificate only adds its record and the newer date.
  if (old) {
    inc = { ...inc };
    for (const k of ['description', 'location']) {
      if (old[k] !== undefined && old[k] !== null && old[k] !== '') delete inc[k];
    }
    // Interval and unit go together: the tracker's default unit ('months') must not relabel the form's "90 days".
    if (old.interval != null) { delete inc.interval; delete inc.unit; }
  }
  return mergeById(list, [inc]);
}
