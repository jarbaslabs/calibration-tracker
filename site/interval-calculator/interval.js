// Pure logic for the calibration interval calculator. No DOM, no network. Used by page.js and node:test.
// Method ("staircase" / simple response), applied to the most recent As found results at the current interval:
//   newest result out of tolerance            -> shorten (never lengthen; at the floor: say so) by `decrease` %
//   the last `streak` results all in tolerance -> lengthen by `increase` %
//   anything else (or too few results)        -> keep the interval
// The result is a whole number of units, at least one unit different when it changes, and kept between floor and ceiling.
import { isFailResult, normalizeItem, formulaSafe, parseDate } from '../calib.js';

export const LIMITS = { chars: 50000, lines: 1000, lineChars: 300, items: 5000 };
export const DEFAULTS = { streak: 3, increase: 25, decrease: 50, floor: { n: 1, unit: 'months' }, ceiling: { n: 24, unit: 'months' } };
// A date at the start of a cell (ISO or slash/dot/dash); the rest of the cell is the result.
const LEAD_DATE = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})(?:\s+(.*))?$/;
export const UNITS = ['days', 'weeks', 'months', 'years'];
const DAYS = { days: 1, weeks: 7, months: 30.4375, years: 365.25 };

const IN_CODES = new Set(['it', 'in', 'p', 'pass', 'passed', 'ok', 'okay', 'y', 'yes', 'good', 'g', 'in tol', 'in tolerance',
  'within tolerance', 'within tol', 'in spec', 'within spec', 'conforming', 'acceptable', '✓', '✔']);
const OUT_CODES = new Set(['oot', 'out', 'f', 'fail', 'failed', 'x', 'n', 'no', 'nok', 'ng', 'bad', 'out of tol', 'out of tolerance',
  'out of spec', 'nonconforming', 'non-conforming', '✗', '✘']);

/** 'in' | 'out' | null for one As found result in free text ("In tolerance", "OOT", "Failed as found, adjusted"). */
export function classify(text) {
  let s = String(text ?? '').slice(0, LIMITS.lineChars).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return null;
  // "as found" is a label here, not a clause to ignore: "Failed as found" means the As found result failed.
  s = s.replace(/\bas[\s-]?found\b\s*[:=]?/g, ' ').replace(/[()[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '');
  if (!s) return null;
  if (OUT_CODES.has(s)) return 'out';
  if (IN_CODES.has(s)) return 'in';
  if (isFailResult(s)) return 'out';
  if (/\b(pass|passed|ok|okay|in[\s-]tol\w*|within[\s-]tol\w*|in[\s-]spec\w*|within[\s-]spec\w*|conforming|acceptable)\b/.test(s)) return 'in';
  return null;
}

/**
 * Pasted history -> { results: ['in'|'out'] oldest first, unread: [line numbers], truncated }.
 * One result per line; a line may also hold a date and notes in other cells (comma, semicolon or tab).
 * A line of short codes only ("IT IT OOT IT") gives one result per code. When every result line has a
 * date, results are sorted by date; otherwise they keep the pasted order (oldest first).
 */
export function parseHistory(text) {
  let s = String(text ?? '');
  let truncated = false;
  if (s.length > LIMITS.chars) { s = s.slice(0, LIMITS.chars); truncated = true; }
  let lines = s.split(/\r\n|\r|\n/);
  if (lines.length > LIMITS.lines) { lines = lines.slice(0, LIMITS.lines); truncated = true; }
  const found = [];
  const unread = [];
  lines.forEach((raw, idx) => {
    const line = raw.slice(0, LIMITS.lineChars).trim();
    if (!line) return;
    const cells = line.split(/[,;\t|]/).map((c) => c.trim()).filter(Boolean);
    if (cells.length === 1) {
      const words = line.split(' ').filter(Boolean);
      if (words.length > 1 && words.every((w) => /^[a-z✓-✘]{1,4}$/i.test(w) && classify(w))) {
        for (const w of words) found.push({ r: classify(w), date: null, idx });
        return;
      }
    }
    let r = null; let date = null;
    for (let c of cells) {
      const m = c.match(LEAD_DATE);
      if (m) { const d = parseDate(m[1]); if (d) { if (!date) date = d; c = m[2] || ''; } }
      if (!r && c) r = classify(c);
    }
    if (r) found.push({ r, date, idx }); else unread.push(idx + 1);
  });
  if (found.length && found.every((f) => f.date)) found.sort((a, b) => a.date.localeCompare(b.date) || a.idx - b.idx);
  return { results: found.map((f) => f.r), unread, truncated };
}

/** Number + unit from user input; null when not a usable positive interval. Weeks and years stay as typed. */
export function parseCurrent(n, unit) {
  const u = String(unit ?? '').toLowerCase().trim();
  if (!UNITS.includes(u)) return null;
  const s = String(n ?? '').trim();
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(s)) return null;
  const v = Number(s);
  return v > 0 && v <= 100000 ? { n: v, unit: u } : null;
}

export const toDays = (iv) => iv.n * DAYS[iv.unit];
const fromDays = (days, unit) => days / DAYS[unit];

export function intervalLabel(iv) {
  if (!iv) return '';
  const n = Math.round(iv.n * 1000) / 1000;
  const u = iv.unit.replace(/s$/, '');
  return `${n} ${u}${n === 1 ? '' : 's'}`;
}

function cleanOptions(o = {}) {
  const num = (v, d, lo, hi) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi && String(v).trim() !== '' ? x : d; };
  const lim = (v, d) => (v && typeof v === 'object' && parseCurrent(v.n, v.unit)) || d;
  return {
    streak: Math.round(num(o.streak, DEFAULTS.streak, 1, 20)),
    increase: num(o.increase, DEFAULTS.increase, 1, 200),
    decrease: num(o.decrease, DEFAULTS.decrease, 1, 90),
    floor: lim(o.floor, DEFAULTS.floor),
    ceiling: lim(o.ceiling, DEFAULTS.ceiling),
  };
}

// When records have dates (the tracker), an in-tolerance result only counts toward lengthening if it was taken
// after a gap close to the current interval: up to 25% above it, and below it only down to halfway to the interval
// it was lengthened from, so the gaps of the interval used before a lengthening never count again.
const GAP_ABOVE = 0.25;
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

/**
 * current {n, unit}, results ['in'|'out'] oldest first, dates (optional, ISO strings parallel to results)
 * -> { suggested {n, unit}, change, reasons[] }.
 * change: 'increase' | 'decrease' | 'keep' | 'floor' (out of tolerance but already at or below the floor) | 'invalid'.
 */
export function suggestInterval(current, results, options, dates) {
  const o = cleanOptions(options);
  const reasons = [];
  if (!current || !parseCurrent(current.n, current.unit)) return { suggested: null, change: 'invalid', reasons: ['Enter the current interval as a number above 0 and a unit.'] };
  const cur = { n: Number(current.n), unit: current.unit };
  let floor = o.floor; let ceiling = o.ceiling;
  if (toDays(floor) > toDays(ceiling)) { [floor, ceiling] = [ceiling, floor]; reasons.push('The floor was above the ceiling, so the two were swapped.'); }
  const raw = Array.isArray(results) ? results : [];
  const ds = Array.isArray(dates) ? dates : [];
  const recs = [];
  raw.forEach((r, i) => { if (r === 'in' || r === 'out') recs.push({ r, date: typeof ds[i] === 'string' && Number.isFinite(Date.parse(ds[i])) ? ds[i] : null }); });
  const list = recs.map((x) => x.r);
  const ins = list.filter((r) => r === 'in').length;
  reasons.push(list.length
    ? `Read ${list.length} As found result${list.length === 1 ? '' : 's'}: ${ins} in tolerance, ${list.length - ins} out of tolerance.`
    : 'No As found results to read.');
  const lo = Math.max(1, Math.ceil(fromDays(toDays(floor), cur.unit) - 1e-9));
  const hi = Math.max(lo, Math.floor(fromDays(toDays(ceiling), cur.unit) + 1e-9));
  const arrow = (a, b) => `${intervalLabel(a)} → ${intervalLabel(b)}`;
  let n = cur.n; let change = 'keep';
  const last = list[list.length - 1];
  let streak = 0; let gapStop = null;
  const curDays = toDays(cur);
  // Lower edge: halfway between the current interval and the interval it was most likely lengthened from (the
  // whole-unit step this rule would have taken), and never more than 25% below. Rounding makes real steps smaller
  // than the nominal %, so a fixed % would let the old gaps count again (7 -> 8 -> 10).
  const step = (m) => Math.max(Math.floor(m * (1 + o.increase / 100)), Math.floor(m) + 1);
  let prevN = cur.n / (1 + o.increase / 100);
  const guess = Math.floor(cur.n / (1 + o.increase / 100));
  for (let m = Math.min(Math.ceil(cur.n) - 1, guess + 2); m >= Math.max(1, guess - 2); m--) {
    if (step(m) <= cur.n) { prevN = m; break; }
  }
  const lowDays = Math.max(curDays * (1 - GAP_ABOVE), toDays({ n: (prevN + cur.n) / 2, unit: cur.unit }));
  for (let i = recs.length - 1; i >= 0 && recs[i].r === 'in'; i--) {
    if (i > 0 && recs[i].date && recs[i - 1].date) {
      const gap = daysBetween(recs[i - 1].date, recs[i].date);
      if (gap < lowDays || gap > curDays * (1 + GAP_ABOVE)) { gapStop = gap; break; }
    }
    streak++;
  }
  if (last === 'out') {
    const shortened = Math.min(Math.floor(cur.n * (1 - o.decrease / 100)), Math.ceil(cur.n) - 1);
    if (cur.n < lo) {
      change = 'floor';
      reasons.push(`The newest result is out of tolerance, and ${intervalLabel(cur)} is already below the floor of ${intervalLabel(floor)}. After an out of tolerance result the interval is never lengthened, so keep ${intervalLabel(cur)} (or shorten it) and check whether the floor is right for this instrument.`);
    } else if (cur.n <= lo) {
      change = 'floor';
      reasons.push(`The newest result is out of tolerance, but ${intervalLabel(cur)} is already at the floor of ${intervalLabel(floor)}, so it cannot be shortened here. Consider a shorter unit (days) or a lower floor.`);
    } else {
      n = Math.max(shortened, lo);
      change = 'decrease';
      reasons.push(`The newest result is out of tolerance, so shorten by ${o.decrease}%: ${arrow(cur, { n, unit: cur.unit })}${shortened < lo ? ` (limited by the floor of ${intervalLabel(floor)})` : ''}.`);
    }
    reasons.push('Also check whether measurements made with this instrument since its last good calibration are still valid.');
  } else if (streak >= o.streak) {
    n = Math.max(Math.floor(cur.n * (1 + o.increase / 100)), Math.floor(cur.n) + 1);
    change = 'increase';
    reasons.push(`The last ${streak} results are in tolerance (rule: ${o.streak} in a row), so lengthen by ${o.increase}%: ${arrow(cur, { n, unit: cur.unit })}.`);
  } else if (list.length) {
    reasons.push(`Only ${streak} in-tolerance result${streak === 1 ? '' : 's'} in a row at the current interval; the rule needs ${o.streak}. Keep the interval.`);
  } else {
    reasons.push(`Keep the current interval until you have ${o.streak} As found results at this interval.`);
  }
  if (gapStop !== null && last !== 'out' && streak < o.streak) {
    reasons.push(`Older results were taken about ${Math.round(gapStop)} days apart, not close to the current interval of ${intervalLabel(cur)} (${Math.round(curDays)} days), so they were made at a different interval and do not count toward lengthening.`);
  }
  if (change !== 'floor') {
    if (n < lo) { n = lo; reasons.push(`Raised to the floor of ${intervalLabel(floor)} (${intervalLabel({ n: lo, unit: cur.unit })}).`); }
    if (n > hi) { n = hi; reasons.push(`Capped at the ceiling of ${intervalLabel(ceiling)} (${intervalLabel({ n: hi, unit: cur.unit })}).`); }
    // After an out of tolerance result the interval never grows, whatever the limits say.
    if (last === 'out' && n > cur.n) n = cur.n;
    if (n === cur.n) change = 'keep';
    else if (n > cur.n) change = 'increase';
    else change = 'decrease';
  }
  reasons.push(`Suggested interval: ${intervalLabel({ n, unit: cur.unit })}.`);
  return { suggested: { n, unit: cur.unit }, change, reasons };
}

/**
 * Raw localStorage text of the tracker -> one row per instrument. Read only; never throws.
 * Uses each calibration record's As found; records without one are skipped.
 */
export function trackerRows(rawText, options) {
  if (rawText == null || String(rawText).trim() === '') return { rows: [], error: 'empty' };
  let raw;
  try { raw = JSON.parse(String(rawText ?? '').slice(0, 5_000_000)); } catch { return { rows: [], error: 'unreadable' }; }
  if (!Array.isArray(raw)) return { rows: [], error: raw == null ? 'empty' : 'unreadable' };
  const rows = [];
  for (const r of raw.slice(0, LIMITS.items)) {
    let item = null;
    try { item = normalizeItem(r); } catch { item = null; }
    if (!item) continue;
    const recs = (item.history || []).slice(-LIMITS.lines).map((h) => ({ r: classify(h.asFound), date: h.date })).filter((x) => x.r);
    const results = recs.map((x) => x.r);
    const current = item.interval ? { n: item.interval, unit: item.unit === 'days' ? 'days' : 'months' } : null;
    const base = { id: item.id, description: item.description || '', current, results };
    if (!current) { rows.push({ ...base, suggested: null, change: 'invalid', reasons: ['No interval saved for this instrument.'] }); continue; }
    rows.push({ ...base, ...suggestInterval(current, results, options, recs.map((x) => x.date)) });
  }
  return { rows, error: raw.length ? null : 'empty' };
}

const cell = (v) => {
  const s = formulaSafe(v, ','); // this file is always comma-separated
  return /[",;\t\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CHANGE_TEXT = { increase: 'Lengthen', decrease: 'Shorten', keep: 'Keep', floor: 'At floor, review', invalid: 'No interval' };

export function rowsToCSV(rows) {
  const head = ['ID', 'Description', 'Current interval', 'Suggested interval', 'Change', 'As found in tolerance', 'As found out of tolerance', 'Why'];
  const lines = [head.join(',')];
  for (const r of rows) {
    const ins = r.results.filter((x) => x === 'in').length;
    lines.push([r.id, r.description, intervalLabel(r.current), intervalLabel(r.suggested), CHANGE_TEXT[r.change] || '',
      ins, r.results.length - ins, r.reasons.join(' ').replace(/→/g, '->')].map(cell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
