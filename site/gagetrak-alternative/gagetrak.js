// Pure logic: convert a GAGEtrak-style gage export (CSV, cells pasted from Excel, or an .xlsx file; a gage list or a
// calibration history) into the tracker's list and CSV. No DOM. Used by page.js and node:test.
import { parseCSV, parseDate, detectDateOrder, parseInterval, addInterval, nextDue, daysBetween, toCSV, mergeById, clipCell } from '../calib.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Ordered patterns per field, tested on the normalized header. First field wins a column.
const PATTERNS = {
  nextDue: [/^nextdue(date)?$/, /^(next)?(cal|calibration)?duedate$/, /^nextcal(ibration)?(due)?(date)?$/, /^duedate$/, /^due$/, /nextdue/, /duedate/],
  last: [/^last(cal|calibration|calibrated)(date)?$/, /^lastcaldate$/, /^(cal|calibration)date$/, /^datecalibrated$/, /^last(cal|calibration)/, /^lastdate$/,
    /^(cal|calibration)(event|performed|done)?(date|on)$/, /^calibratedon$/, /^(date|dateof)(cal|calibration)$/, /^(cal|calibration)completed(date|on)?$/],
  asFound: [/^asfound/, /^(condition|reading|result|status)asfound$/, /^asreceived/],
  asLeft: [/^asleft/, /^(condition|reading|result|status)asleft$/, /^asreturned/],
  result: [/^(cal|calibration)(result|results|status|outcome)$/, /^(result|results|passfail|outcome)$/],
  cert: [/^(cal|calibration)?cert(ificate)?(no|number|num|id)?$/, /^certificate(?!date)/, /^(cal|calibration)?report(no|number)?$/],
  by: [/^(calibrated|performed|done|checked)by$/, /^(cal|calibration)?(tech|technician|technicianname|calibrator)$/, /^(cal|calibration)(vendor|source|provider|lab)$/],
  unit: [/^(cal|calibration)?(frequency|freq|interval)units?$/, /^units?$/, /^(frequency|freq|interval)(unit|type)/, /^periodunits?$/],
  interval: [/^(cal|calibration)?(frequency|freq|interval)$/, /^(cal|calibration)?(frequency|freq|interval)(months|days|weeks|years)?$/, /^(cal|calibration)?cycle$/, /^period$/, /frequency|interval/],
  id: [/^(gage|gauge)id$/, /^(gage|gauge)(no|number|num)$/, /^(asset|instrument|equipment|tool)(id|no|number|tag)$/, /^id$/, /^tag(no|number)?$/, /^(gage|gauge)$/],
  serial: [/^(gage|gauge)?(sn|serial|serialno|serialnumber)$/, /serial/],
  description: [/^(gage|gauge)?(description|desc)$/, /^(gage|gauge)(name|type)$/, /^description/, /^(name|instrument|equipment|type|item)$/],
  location: [/^(current|storage|home)?location$/, /^(department|dept|area|site|cell|line)$/, /location/],
  owner: [/^(responsible|owner|custodian|assignedto|user|employee|issuedto|checkedoutto)$/, /^(gage|gauge)?owner$/, /responsible|custodian|assigned/],
};
const ORDER = ['nextDue', 'last', 'unit', 'interval', 'asFound', 'asLeft', 'result', 'cert', 'by', 'id', 'serial', 'description', 'location', 'owner'];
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

const FIELD_ROWS = ['description', 'location', 'owner', 'asFound', 'asLeft', 'result', 'cert', 'by'];
const isDigits = (s) => /^\d{5}(\.\d+)?$/.test(s);

/** Header row: the first of the top 20 non-blank rows that has an ID column and a date column. */
function findHeaderRow(rows) {
  let first = -1;
  for (let i = 0, seen = 0; i < rows.length && seen < 20; i++) {
    const r = rows[i] || [];
    if (!r.some((c) => String(c ?? '').trim() !== '')) continue;
    seen++;
    if (first < 0) first = i;
    const m = mapHeaders(r);
    if ((m.id >= 0 || m.serial >= 0) && (m.last >= 0 || m.nextDue >= 0)) return i;
  }
  return first;
}

/**
 * Interval from a gage's calibration dates (sorted ISO): the median gap between consecutive calibrations,
 * as whole months when it is within ~8% (at least 4 days) of a whole number of months, else days. Null if < 2 dates.
 */
export function intervalFromHistory(dates) {
  const d = [...new Set(dates.filter(Boolean))].sort();
  if (d.length < 2) return null;
  const gaps = [];
  for (let i = 1; i < d.length; i++) gaps.push(daysBetween(d[i - 1], d[i]));
  gaps.sort((a, b) => a - b);
  const h = gaps.length >> 1;
  const med = gaps.length % 2 ? gaps[h] : (gaps[h - 1] + gaps[h]) / 2;
  const MONTH = 30.4375;
  const m = Math.round(med / MONTH);
  if (m >= 1 && Math.abs(med - m * MONTH) <= Math.max(4, m * MONTH * 0.08)) return { n: m, unit: 'months' };
  const n = Math.round(med);
  return n > 0 ? { n, unit: 'days' } : null;
}

/** Convert export text (CSV, TSV, cells pasted from Excel). See convertRows. */
export function convertExport(text, opts = {}) {
  return convertRows(parseCSV(String(text ?? '')), opts);
}

/**
 * Convert rows (array of arrays of strings; rows[i] is line i + 1). Returns
 * { items, errors, notes, mapping, headers, dateOrder, history }.
 * A gage LIST has one row per gage: a repeated Gage ID is a duplicate (the last row wins).
 * A calibration HISTORY export repeats the Gage ID once per calibration, each with its own date: the rows are
 * merged into one gage (last = newest date, every date kept in history with its As found / As left / certificate / by).
 * opts.dateOrder: 'auto' | 'mdy' | 'dmy' (auto falls back to mdy, GAGEtrak's US default, when ambiguous).
 * opts.date1904: Excel serial numbers use the 1904 date system.
 */
export function convertRows(rows, opts = {}) {
  const out = { items: [], errors: [], notes: [], mapping: {}, headers: [], dateOrder: 'mdy', history: false };
  const h = findHeaderRow(rows || []);
  if (h < 0) { out.errors.push({ line: 0, reason: 'nothing to read' }); return out; }
  const headers = rows[h].map((c) => String(c ?? ''));
  const m = mapHeaders(headers);
  out.headers = headers; out.mapping = m;
  if (m.id < 0 && m.serial < 0) { out.errors.push({ line: h + 1, reason: 'no Gage ID column found in the header row' }); return out; }
  if (m.last < 0 && m.nextDue < 0) { out.errors.push({ line: h + 1, reason: 'no Last Calibration Date or Next Due Date column found' }); return out; }
  const get = (r, f) => (m[f] >= 0 ? String(r[m[f]] ?? '').trim() : '');
  const body = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    if (r.some((c) => String(c ?? '').trim() !== '')) body.push({ r, line: i + 1 });
  }
  let order = opts.dateOrder && opts.dateOrder !== 'auto' ? opts.dateOrder : null;
  if (!order) {
    const d = detectDateOrder(body.flatMap(({ r }) => [get(r, 'last'), get(r, 'nextDue')]));
    order = d === 'dmy' ? 'dmy' : 'mdy';
    if (d === 'ambiguous') out.notes.push('Dates like 03/04/2026 were read as month/day (US). Change "Dates like" if they are day/month.');
  }
  out.dateOrder = order;
  const readDate = (s) => (isDigits(s) ? excelSerialToISO(+s, !!opts.date1904) : parseDate(s, order));
  const resultAsLeft = m.asLeft < 0 && m.result >= 0;

  // 1. Read every row.
  const recs = [];
  for (const { r, line } of body) {
    const id = get(r, 'id') || get(r, 'serial');
    if (!id) { out.errors.push({ line, reason: 'missing Gage ID' }); continue; }
    const rawLast = get(r, 'last'), rawDue = get(r, 'nextDue'), rawIv = get(r, 'interval');
    const last = rawLast ? readDate(rawLast) : null;
    const due = rawDue ? readDate(rawDue) : null;
    if (rawLast && !last) out.errors.push({ line, reason: `could not read date "${clipCell(rawLast)}"` });
    if (rawDue && !due) out.errors.push({ line, reason: `could not read next due date "${clipCell(rawDue)}"` });
    const unitCol = get(r, 'unit');
    const iv = rawIv ? parseInterval(rawIv, unitCol || 'months') : null;
    if (rawIv && !iv) out.errors.push({ line, reason: `could not read frequency "${clipCell(rawIv + (unitCol ? ' ' + unitCol : ''))}"` });
    const f = {};
    for (const k of FIELD_ROWS) f[k] = get(r, k);
    if (resultAsLeft) f.asLeft = f.result;
    recs.push({ line, id, last, due, iv, ...f });
  }

  // 2. List or history? History = some Gage ID has two or more different calibration dates, and the date column
  // is not called "Last ..." (a "Last Calibration Date" column means one row per gage).
  const groups = new Map();
  for (const x of recs) { if (!groups.has(x.id)) groups.set(x.id, []); groups.get(x.id).push(x); }
  const lastHeader = m.last >= 0 ? norm(headers[m.last]) : '';
  const multi = [...groups.values()].some((g) => new Set(g.map((x) => x.last).filter(Boolean)).size > 1);
  out.history = multi && !/^last/.test(lastHeader);

  let derivedLast = 0, derivedInterval = 0, medianInterval = 0, mismatch = 0;
  const record = (x) => ({ date: x.last, asFound: x.asFound, asLeft: x.asLeft, cert: x.cert, by: x.by });
  const build = (x, history, ivFallback) => {
    let iv = x.iv, last = x.last;
    if (!iv && last && x.due) { iv = intervalBetween(last, x.due); if (iv) derivedInterval++; }
    if (!iv && ivFallback) { iv = ivFallback(); if (iv) medianInterval++; }
    if (!last && x.due && iv) { last = addInterval(x.due, -iv.n, iv.unit); derivedLast++; }
    const item = { id: x.id, description: x.description, location: x.location, owner: x.owner,
      last, interval: iv ? iv.n : null, unit: iv ? iv.unit : 'months', history: last ? (history.length ? history : [{ ...record(x), date: last }]) : history };
    if (x.due && nextDue(item) && nextDue(item) !== x.due) mismatch++;
    return item;
  };

  if (!out.history) {
    const seen = new Set();
    for (const x of recs) {
      if (seen.has(x.id)) out.errors.push({ line: x.line, reason: `duplicate Gage ID "${clipCell(x.id)}" (the last row wins)` });
      seen.add(x.id);
      out.items.push(build(x, x.last ? [record(x)] : []));
    }
  } else {
    let merged = 0;
    for (const g of groups.values()) {
      const dated = g.filter((x) => x.last);
      // Newest calibration; on a tie the later row wins.
      const newest = dated.reduce((a, b) => (b.last >= a.last ? b : a), dated[0] || g[g.length - 1]);
      const pick = (k) => newest[k] || [...g].reverse().find((x) => x[k])?.[k] || '';
      const x = { ...newest, description: pick('description'), location: pick('location'), owner: pick('owner'),
        iv: newest.iv || [...g].reverse().find((y) => y.iv)?.iv || null };
      if (g.length > 1) merged += g.length;
      const hist = dated.map(record).sort((a, b) => a.date.localeCompare(b.date));
      out.items.push(build(x, hist, () => intervalFromHistory(dated.map((y) => y.last))));
    }
    out.notes.push(`Calibration history export: ${merged} row(s) were merged into one gage per Gage ID. Last calibration = the newest date; every date is kept in the gage's history with its As found, As left, certificate and calibrated by.`);
  }
  // Duplicates in a list: keep the last row for each ID (history of both rows is kept).
  out.items = mergeById([], out.items);
  if (resultAsLeft && recs.some((x) => x.result)) out.notes.push(`There is no As left column, so "${headers[m.result]}" was copied to As left. A gage whose newest result says Fail shows as "Failed - do not use".`);
  if (derivedLast) out.notes.push(`${derivedLast} gage(s) had no last calibration date: it was set to next due date minus the frequency.`);
  if (derivedInterval) out.notes.push(`${derivedInterval} gage(s) had no frequency: it was taken from last calibration to next due date.`);
  if (medianInterval) out.notes.push(`${medianInterval} gage(s) had no frequency: it was set to the median time between their calibrations (rounded to whole months when close). Check it in the preview.`);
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

// ---------------------------------------------------------------------------------------------------------------
// .xlsx reader, no dependencies: ZIP central directory + DecompressionStream('deflate-raw') + a linear XML scanner
// (same code in the browser and in node 18+). Built for hostile files: every size and count is capped.

export const LIMITS = {
  fileBytes: 15 * 1024 * 1024, // the .xlsx itself
  entryBytes: 60 * 1024 * 1024, // one unzipped part (zip bomb guard)
  totalBytes: 120 * 1024 * 1024, // all unzipped parts we read
  entries: 5000,
  rows: 50000,
  cols: 200,
};

/** Error with a message meant for the user. */
export class FileError extends Error {}

/**
 * Excel serial day number -> YYYY-MM-DD, or null. 1900 system: serial 1 = 1900-01-01 and Excel's fake
 * 1900-02-29 (serial 60) does not exist, so it is null; 1904 system (Mac): serial 0 = 1904-01-01.
 */
export function excelSerialToISO(serial, date1904 = false) {
  const n = Math.floor(Number(serial));
  if (!Number.isFinite(n) || n < (date1904 ? 0 : 1) || n > 2958465) return null;
  let t;
  if (date1904) t = Date.UTC(1904, 0, 1) + n * 86400000;
  else if (n === 60) return null;
  else t = (n < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30)) + n * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/** What kind of file the bytes are: 'xlsx' | 'zip' | 'ole' (old .xls, password-protected Excel) | 'access' | 'text'. */
export function sniffFile(bytes) {
  const b = bytes;
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4) return 'zip';
  if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'ole';
  const head = new TextDecoder('latin1').decode(b.subarray(0, 32));
  if (/Standard (Jet|ACE) DB/.test(head)) return 'access';
  return 'text';
}

export const HOW_TO_SAVE = {
  xls: 'This is an old Excel .xls file (or a password-protected workbook), which this page cannot read. Open it in Excel, remove any password, then choose File > Save As > Excel Workbook (*.xlsx) or CSV UTF-8 (*.csv) and open that file here. Or select the cells, copy and paste them in the box.',
  access: 'This is a Microsoft Access database (.mdb or .accdb), which a browser cannot read. In GAGEtrak, export or copy the gage list or calibration history to Excel. Or open the file in Microsoft Access, select the gage or calibration table, and choose External Data > Export > Excel. Then open the .xlsx here.',
  xlsb: 'This is an Excel Binary Workbook (.xlsb). Open it in Excel and choose File > Save As > Excel Workbook (*.xlsx) or CSV UTF-8 (*.csv), then open that file here.',
  ods: 'This is an OpenDocument spreadsheet (.ods). Save it as Excel Workbook (.xlsx) or CSV, then open that file here.',
  notXlsx: 'This file is not an Excel workbook we can read. Save it from Excel as Excel Workbook (*.xlsx) or CSV UTF-8 (*.csv), or paste the cells in the box.',
};

/** Pick the message for a file we will not parse, from its name and first bytes. Null when we can read it. */
export function unsupportedFileMessage(name, bytes) {
  const ext = (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  const kind = sniffFile(bytes);
  if (kind === 'access' || ext === 'mdb' || ext === 'accdb') return HOW_TO_SAVE.access;
  if (kind === 'ole' || ext === 'xls') return HOW_TO_SAVE.xls;
  if (ext === 'xlsb') return HOW_TO_SAVE.xlsb;
  if (ext === 'ods') return HOW_TO_SAVE.ods;
  if ((ext === 'xlsx' || ext === 'xlsm') && kind !== 'zip') return HOW_TO_SAVE.notXlsx;
  return null;
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** A zip member name we accept: relative, forward slashes, no '..', no drive letters, no control characters. */
export function safeEntryName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 300 && !/[\\:\u0000-\u001f\u007f]/.test(name)
    && !name.startsWith('/') && !name.split('/').some((p) => p === '..' || p === '.');
}

/**
 * List the members of a zip file from its central directory. Returns Map name -> {method, flags, csize, usize, offset}.
 * Throws FileError for anything odd (ZIP64, encryption, unsafe names, duplicates, out-of-range offsets).
 */
export function zipEntries(bytes, limits = LIMITS) {
  const b = bytes;
  if (b.length > limits.fileBytes) throw new FileError(`The file is larger than ${Math.round(limits.fileBytes / 1048576)} MB. Save only the gage sheet, or export a CSV.`);
  if (b.length < 22) throw new FileError('This .xlsx file is damaged or empty.');
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) { eocd = i; break; }
  }
  if (eocd < 0) throw new FileError('This .xlsx file is damaged (no zip directory).');
  const count = u16(b, eocd + 10), cdSize = u32(b, eocd + 12), cdOff = u32(b, eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) throw new FileError('This workbook is too large to open here (ZIP64). Export a CSV instead.');
  if (count > limits.entries) throw new FileError('This file has too many parts to be a normal workbook.');
  if (cdOff + cdSize > eocd) throw new FileError('This .xlsx file is damaged (bad zip directory).');
  const dec = new TextDecoder('utf-8');
  const out = new Map();
  let p = cdOff;
  for (let k = 0; k < count; k++) {
    if (p + 46 > eocd || u32(b, p) !== 0x02014b50) throw new FileError('This .xlsx file is damaged (bad zip entry).');
    const flags = u16(b, p + 8), method = u16(b, p + 10), csize = u32(b, p + 20), usize = u32(b, p + 24);
    const nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32), offset = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!safeEntryName(name.replace(/\/$/, '') || '')) throw new FileError('This file has unusual internal paths and was not opened.');
    if (out.has(name)) throw new FileError('This file has repeated internal parts and was not opened.');
    if (flags & 1) throw new FileError('This workbook is encrypted. Remove the password in Excel, save as .xlsx, and open it again.');
    if (csize === 0xffffffff || usize === 0xffffffff || offset === 0xffffffff) throw new FileError('This workbook is too large to open here (ZIP64). Export a CSV instead.');
    if (offset + 30 > b.length || u32(b, offset) !== 0x04034b50) throw new FileError('This .xlsx file is damaged (bad zip entry).');
    const data = offset + 30 + u16(b, offset + 26) + u16(b, offset + 28);
    if (data + csize > b.length) throw new FileError('This .xlsx file is damaged or cut short.');
    out.set(name, { method, flags, csize, usize, data });
  }
  return out;
}

/** Inflate raw deflate data, stopping as soon as the output passes max bytes. */
export async function inflateRaw(data, max) {
  if (typeof DecompressionStream !== 'function') throw new FileError('This browser cannot unzip files. Save the sheet as CSV and open that, or paste the cells.');
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  w.write(data).catch(() => {});
  w.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) { reader.cancel().catch(() => {}); throw new FileError('A part of this file unzips to more than the size limit. It was not opened.'); }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof FileError) throw e;
    throw new FileError('This .xlsx file is damaged (could not unzip it).');
  }
  const outb = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { outb.set(c, o); o += c.length; }
  return outb;
}

/** Read zip members as text, with a per-entry and a total budget. */
export function zipReader(bytes, limits = LIMITS) {
  const entries = zipEntries(bytes, limits);
  let used = 0;
  return {
    names: [...entries.keys()],
    has: (n) => entries.has(n),
    async text(name) {
      const e = entries.get(name);
      if (!e) return null;
      if (e.usize > limits.entryBytes || used + e.usize > limits.totalBytes) throw new FileError('This workbook is too large to open here. Save only the gage sheet, or export a CSV.');
      let raw;
      const comp = bytes.subarray(e.data, e.data + e.csize);
      if (e.method === 0) raw = comp;
      else if (e.method === 8) raw = await inflateRaw(comp, Math.min(limits.entryBytes, limits.totalBytes - used));
      else throw new FileError('This workbook uses a zip method we cannot read. Save it again from Excel as .xlsx.');
      used += raw.length;
      if (used > limits.totalBytes) throw new FileError('This workbook is too large to open here. Save only the gage sheet, or export a CSV.');
      return new TextDecoder('utf-8').decode(raw).replace(/^﻿/, '');
    },
  };
}

// ---- tiny XML scanner (linear: every search moves forward) ----

/** Decode XML character references; invalid ones become U+FFFD. */
export function xmlDecode(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g, (_, e) => {
    if (e[0] !== '#') return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
    const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '�';
  });
}

/** Attributes of a start tag body: {name: value}. Prefixes kept (r:id). Linear scan (no backtracking regex). */
export function xmlAttrs(s) {
  const a = {};
  s = String(s);
  const n = s.length;
  const isStart = (c) => /[A-Za-z_]/.test(c), isName = (c) => /[\w:.-]/.test(c), isWs = (c) => /\s/.test(c);
  let i = 0;
  while (i < n) {
    if (!isStart(s[i]) || (i > 0 && isName(s[i - 1]))) { i++; continue; }
    let j = i + 1;
    while (j < n && isName(s[j])) j++;
    const name = s.slice(i, j);
    let k = j;
    while (k < n && isWs(s[k])) k++;
    if (s[k] !== '=') { i = j; continue; }
    k++;
    while (k < n && isWs(s[k])) k++;
    const q = s[k];
    if (q !== '"' && q !== "'") { i = k; continue; }
    const end = s.indexOf(q, k + 1);
    if (end < 0) break;
    if (name !== '__proto__') a[name] = xmlDecode(s.slice(k + 1, end));
    i = end + 1;
  }
  return a;
}

/**
 * Call fn(attrs, inner) for each <name> element (any namespace prefix) in xml, top to bottom, not nested.
 * Self-closing elements get inner ''. An element that never closes ends the scan.
 */
export function eachElement(xml, name, fn) {
  // Only the tag start is a regex; the tag end is found with indexOf, so a file full of unclosed '<c ' stays linear.
  const re = new RegExp(`<((?:[A-Za-z_][\\w.-]*:)?${name})(?=[\\s/>])`, 'g');
  let m;
  while ((m = re.exec(xml))) {
    const gt = xml.indexOf('>', re.lastIndex);
    if (gt < 0) return;
    const attrs = xml.slice(re.lastIndex, gt);
    re.lastIndex = gt + 1;
    if (attrs.endsWith('/')) { if (fn(xmlAttrs(attrs.slice(0, -1)), '') === false) return; continue; }
    const close = `</${m[1]}>`;
    const end = xml.indexOf(close, re.lastIndex);
    if (end < 0) return;
    const inner = xml.slice(re.lastIndex, end);
    re.lastIndex = end + close.length;
    if (fn(xmlAttrs(attrs), inner) === false) return;
  }
}

/** Text of a rich string (<si> or <is>): all <t> runs, without phonetic (<rPh>) runs. */
export function richText(inner) {
  // Drop phonetic runs with indexOf (a lazy regex is quadratic on many unclosed <rPh>).
  const re = /<((?:[\w.-]+:)?rPh)\b/g;
  let s = '', from = 0, m;
  while ((m = re.exec(inner))) {
    const close = `</${m[1]}>`;
    const end = inner.indexOf(close, re.lastIndex);
    if (end < 0) break;
    s += inner.slice(from, m.index);
    from = end + close.length;
    re.lastIndex = from;
  }
  s += inner.slice(from);
  let t = '';
  eachElement(s, 't', (_, x) => { t += xmlDecode(x); });
  return t;
}

export function parseSharedStrings(xml) {
  const out = [];
  if (xml) eachElement(xml, 'si', (_, inner) => { out.push(richText(inner)); });
  return out;
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
/** Is an Excel number format a date (or date-time)? */
export function isDateFormat(id, code) {
  if (BUILTIN_DATE.has(Number(id))) return true;
  if (!code) return false;
  const c = String(code).slice(0, 300).replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
  if (/general/i.test(c)) return false;
  return /[dy]|mmm/i.test(c);
}

/** styles.xml -> array: cell style index -> true when it is a date format. */
export function parseDateStyles(xml) {
  if (!xml) return [];
  const fmts = {};
  eachElement(xml, 'numFmt', (a) => { fmts[a.numFmtId] = a.formatCode; });
  const out = [];
  eachElement(xml, 'cellXfs', (_, inner) => {
    eachElement(inner, 'xf', (a) => { out.push(isDateFormat(a.numFmtId, fmts[a.numFmtId])); });
    return false;
  });
  return out;
}

/** "C5" -> column index 2; null if not a cell reference. */
export function colIndex(ref) {
  const m = String(ref || '').match(/^([A-Za-z]{1,3})\d*$/);
  if (!m) return null;
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Worksheet XML -> rows (array of arrays of strings; rows[i] is Excel row i + 1, gaps filled with []).
 * opts: {shared, dateStyles, date1904, limits}. Date-formatted numbers become YYYY-MM-DD.
 * Returns {rows, clippedCols}.
 */
export function parseSheet(xml, opts = {}) {
  const { shared = [], dateStyles = [], date1904 = false, limits = LIMITS } = opts;
  const rows = [];
  let prevRow = 0, clippedCols = false;
  eachElement(xml, 'row', (ra, inner) => {
    let rn = parseInt(ra.r, 10);
    if (!(rn > prevRow)) rn = prevRow + 1;
    if (rn > limits.rows) throw new FileError(`This sheet has more than ${limits.rows.toLocaleString('en-US')} rows. Split it or export a CSV.`);
    prevRow = rn;
    const row = [];
    let col = -1;
    eachElement(inner, 'c', (ca, cin) => {
      const ci = ca.r != null ? colIndex(ca.r) : col + 1;
      col = ci == null ? col + 1 : ci;
      if (col >= limits.cols) { clippedCols = true; return; }
      let v = '';
      const t = ca.t || 'n';
      if (t === 'inlineStr') {
        eachElement(cin, 'is', (_, x) => { v = richText(x); return false; });
      } else {
        let raw = null;
        eachElement(cin, 'v', (_, x) => { raw = xmlDecode(x); return false; });
        if (raw != null) {
          if (t === 's') v = shared[parseInt(raw, 10)] ?? '';
          else if (t === 'b') v = raw.trim() === '1' ? 'TRUE' : 'FALSE';
          else if (t === 'd') v = raw.trim().slice(0, 10);
          else if (t === 'n' && dateStyles[parseInt(ca.s, 10) || 0] && /^\s*-?\d+(\.\d+)?([eE][-+]?\d+)?\s*$/.test(raw)) v = excelSerialToISO(+raw, date1904) ?? raw.trim();
          else v = raw;
        }
      }
      row[col] = v;
    });
    for (let i = 0; i < row.length; i++) if (row[i] == null) row[i] = '';
    while (row.length && String(row[row.length - 1]).trim() === '') row.pop();
    rows[rn - 1] = row;
  });
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return { rows, clippedCols };
}

/** Resolve a relationship target against xl/, refusing anything outside the package. */
function resolveTarget(target) {
  let t = String(target || '');
  t = t.startsWith('/') ? t.slice(1) : 'xl/' + t;
  const parts = [];
  for (const p of t.split('/')) {
    if (p === '..') { if (!parts.length) return null; parts.pop(); } else if (p && p !== '.') parts.push(p);
  }
  const out = parts.join('/');
  return safeEntryName(out) ? out : null;
}

/**
 * Read the first worksheet of an .xlsx (bytes: Uint8Array). Returns {rows, sheet, date1904, notes}.
 * Throws FileError with a message for the user.
 */
export async function readXlsx(bytes, limits = LIMITS) {
  const z = zipReader(bytes, limits);
  if (z.has('xl/workbook.bin')) throw new FileError(HOW_TO_SAVE.xlsb);
  const wb = await z.text('xl/workbook.xml');
  if (wb == null) throw new FileError(z.has('content.xml') ? HOW_TO_SAVE.ods : HOW_TO_SAVE.notXlsx);
  let date1904 = false, sheet = null;
  eachElement(wb, 'workbookPr', (a) => { date1904 = a.date1904 === '1' || a.date1904 === 'true'; return false; });
  eachElement(wb, 'sheet', (a) => { sheet = { name: a.name || 'Sheet1', rid: a['r:id'] || Object.entries(a).find(([k]) => /:id$/.test(k))?.[1] }; return false; });
  const rels = {};
  const relXml = await z.text('xl/_rels/workbook.xml.rels');
  let stylesPath = 'xl/styles.xml', sstPath = 'xl/sharedStrings.xml';
  if (relXml) eachElement(relXml, 'Relationship', (a) => {
    const p = a.TargetMode === 'External' ? null : resolveTarget(a.Target);
    if (!p) return;
    rels[a.Id] = p;
    if (/\/styles$/.test(a.Type || '')) stylesPath = p;
    if (/\/sharedStrings$/.test(a.Type || '')) sstPath = p;
  });
  let path = sheet && rels[sheet.rid];
  if (!path || !z.has(path)) path = z.names.find((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)) || null;
  if (!path) throw new FileError('This workbook has no worksheet we can read. Save it as CSV and open that, or paste the cells.');
  const shared = parseSharedStrings(await z.text(sstPath));
  const dateStyles = parseDateStyles(await z.text(stylesPath));
  const { rows, clippedCols } = parseSheet(await z.text(path), { shared, dateStyles, date1904, limits });
  const notes = [];
  let sheets = 0;
  eachElement(wb, 'sheet', () => { sheets++; });
  if (sheets > 1) notes.push(`Read the first sheet only ("${sheet?.name || 'Sheet1'}"). If your gages are on another sheet, move it first or save that sheet as CSV.`);
  if (clippedCols) notes.push(`Only the first ${limits.cols} columns were read.`);
  return { rows, sheet: sheet?.name || 'Sheet1', date1904, notes };
}
