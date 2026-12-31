// Pure logic: convert a GAGEtrak-style gage export (CSV / pasted from Excel) into the tracker's list and CSV.
// No DOM. Used by page.js and node:test.
import { parseCSV, parseDate, detectDateOrder, parseInterval, addInterval, nextDue, daysInMonth, toCSV, mergeById } from '../calib.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Ordered patterns per field, tested on the normalized header. First field wins a column.
const PATTERNS = {
  nextDue: [/^nextdue(date)?$/, /^(next)?(cal|calibration)?duedate$/, /^nextcal(ibration)?(due)?(date)?$/, /^duedate$/, /^due$/, /nextdue/, /duedate/],
  last: [/^last(cal|calibration|calibrated)(date)?$/, /^lastcaldate$/, /^(cal|calibration)date$/, /^datecalibrated$/, /^last(cal|calibration)/, /^lastdate$/],
  unit: [/^(cal|calibration)?(frequency|freq|interval)units?$/, /^units?$/, /^(frequency|freq|interval)(unit|type)/, /^periodunits?$/],
  interval: [/^(cal|calibration)?(frequency|freq|interval)$/, /^(cal|calibration)?(frequency|freq|interval)(months|days|weeks|years)?$/, /^(cal|calibration)?cycle$/, /^period$/, /frequency|interval/],
  id: [/^(gage|gauge)id$/, /^(gage|gauge)(no|number|num)$/, /^(asset|instrument|equipment|tool)(id|no|number|tag)$/, /^id$/, /^tag(no|number)?$/, /^(gage|gauge)$/],
  serial: [/^(gage|gauge)?(sn|serial|serialno|serialnumber)$/, /serial/],
  description: [/^(gage|gauge)?(description|desc)$/, /^(gage|gauge)(name|type)$/, /^description/, /^(name|instrument|equipment|type|item)$/],
  location: [/^(current|storage|home)?location$/, /^(department|dept|area|site|cell|line)$/, /location/],
  owner: [/^(responsible|owner|custodian|assignedto|user|employee|issuedto|checkedoutto)$/, /^(gage|gauge)?owner$/, /responsible|custodian|assigned/],
};
const ORDER = ['nextDue', 'last', 'unit', 'interval', 'id', 'serial', 'description', 'location', 'owner'];
export const FIELDS_GT = ORDER;

/** Map our fields to column indexes from GAGEtrak-like headers. Unmatched = -1. */
export function mapHeaders(headers) {
  const h = headers.map(norm);
  const used = new Set();
  const map = {};
  for (const f of ORDER) {
    map[f] = -1;
    for (const re of PATTERNS[f]) {
      const i = h.findIndex((x, j) => !used.has(j) && x && re.test(x));
      if (i >= 0) { map[f] = i; used.add(i); break; }
    }
  }
  return map;
}

/** Interval between two ISO dates as months when the day matches (month end aware), else days. */
export function intervalBetween(a, b) {
  if (!a || !b || b <= a) return null;
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  const months = (yb * 12 + mb) - (ya * 12 + ma);
  if (months > 0 && addInterval(a, months, 'months') === b) return { n: months, unit: 'months' };
  const days = Math.round((Date.UTC(...b.split('-').map((v, k) => (k === 1 ? v - 1 : +v))) - Date.UTC(ya, ma - 1, da)) / 86400000);
  return { n: days, unit: 'days' };
}

/**
 * Convert export text. Returns { items, errors, notes, mapping, headers, dateOrder }.
 * opts.dateOrder: 'auto' | 'mdy' | 'dmy' (auto falls back to mdy, GAGEtrak's US default, when ambiguous).
 */
export function convertExport(text, opts = {}) {
  const rows = parseCSV(text);
  const out = { items: [], errors: [], notes: [], mapping: {}, headers: [], dateOrder: 'mdy' };
  if (!rows.length) { out.errors.push({ line: 0, reason: 'nothing to read' }); return out; }
  const headers = rows[0];
  const m = mapHeaders(headers);
  out.headers = headers; out.mapping = m;
  if (m.id < 0 && m.serial < 0) { out.errors.push({ line: 1, reason: 'no Gage ID column found in the header row' }); return out; }
  if (m.last < 0 && m.nextDue < 0) { out.errors.push({ line: 1, reason: 'no Last Calibration Date or Next Due Date column found' }); return out; }
  const get = (r, f) => (m[f] >= 0 ? String(r[m[f]] ?? '').trim() : '');
  let order = opts.dateOrder && opts.dateOrder !== 'auto' ? opts.dateOrder : null;
  if (!order) {
    const d = detectDateOrder(rows.slice(1).flatMap((r) => [get(r, 'last'), get(r, 'nextDue')]));
    order = d === 'dmy' ? 'dmy' : 'mdy';
    if (d === 'ambiguous') out.notes.push('Dates like 03/04/2026 were read as month/day (US). Change "Dates like" if they are day/month.');
  }
  out.dateOrder = order;
  let derivedLast = 0, derivedInterval = 0, mismatch = 0;
  const seen = new Set();
  rows.slice(1).forEach((r, k) => {
    const line = k + 2;
    const id = get(r, 'id') || get(r, 'serial');
    if (!id) { out.errors.push({ line, reason: 'missing Gage ID' }); return; }
    if (seen.has(id)) out.errors.push({ line, reason: `duplicate Gage ID "${id}" (the last row wins)` });
    seen.add(id);
    const rawLast = get(r, 'last'), rawDue = get(r, 'nextDue'), rawIv = get(r, 'interval');
    let last = rawLast ? parseDate(rawLast, order) : null;
    const due = rawDue ? parseDate(rawDue, order) : null;
    if (rawLast && !last) out.errors.push({ line, reason: `could not read date "${rawLast}"` });
    if (rawDue && !due) out.errors.push({ line, reason: `could not read next due date "${rawDue}"` });
    const unitCol = get(r, 'unit');
    let iv = rawIv ? parseInterval(rawIv, unitCol || 'months') : null;
    if (rawIv && !iv) out.errors.push({ line, reason: `could not read frequency "${rawIv}${unitCol ? ' ' + unitCol : ''}"` });
    if (!iv && last && due) { iv = intervalBetween(last, due); if (iv) derivedInterval++; }
    if (!last && due && iv) { last = addInterval(due, -iv.n, iv.unit); derivedLast++; }
    const item = { id, description: get(r, 'description'), location: get(r, 'location'), owner: get(r, 'owner'),
      last, interval: iv ? iv.n : null, unit: iv ? iv.unit : 'months', history: last ? [last] : [] };
    if (due && nextDue(item) && nextDue(item) !== due) mismatch++;
    out.items.push(item);
  });
  // Duplicates: keep the last row for each ID.
  out.items = mergeById([], out.items);
  if (derivedLast) out.notes.push(`${derivedLast} gage(s) had no last calibration date: it was set to next due date minus the frequency.`);
  if (derivedInterval) out.notes.push(`${derivedInterval} gage(s) had no frequency: it was taken from last calibration to next due date.`);
  if (mismatch) out.notes.push(`${mismatch} gage(s) have a next due date in the export that differs from last calibration + frequency. The tracker uses last calibration + frequency.`);
  return out;
}

export const trackerCSV = (items, today) => toCSV(items, today);

export const EXAMPLE = [
  'Gage ID,Gage SN,Description,Gage Type,Current Location,Responsible,Last Calibration Date,Calibration Frequency,Frequency Units,Next Due Date,Status',
  'CAL-0001,SN48213,0-6 in digital caliper,Caliper,QC Lab,M. Ortiz,03/15/2026,12,Months,03/15/2027,Active',
  'MIC-0007,SN11902,0-1 in outside micrometer,Micrometer,Cell 2,J. Park,10/02/2025,6,Months,04/02/2026,Active',
  'TW-0112,TW-77310,20-100 Nm torque wrench,Torque Wrench,Assembly,,,90,Days,01/20/2027,Active',
  'PG-0031,PG-5521,0-300 psi pressure gauge,Pressure Gauge,Hydraulics,R. Singh,12/01/2025,1,Years,12/01/2026,Active',
  '"RG-0204","RG-0204","Thread ring gage 1/2""-13 UNC GO","Ring Gage","Crib",,"07/31/2026",,,"01/31/2027","Active"',
].join('\n');
