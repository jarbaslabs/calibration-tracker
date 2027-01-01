// Pure logic for the calibration schedule template: 12-month view of due dates, CSV and .ics.
// No DOM. Dates and intervals come from ../calib.js so every page agrees on the same rules.
import {
  formulaSafe, parseCSV, guessMapping, mappingComplete, importRows, detectDateOrder, parseInterval,
  addInterval, nextDue, daysBetween, daysInMonth, foldLine,
} from '../calib.js';

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MAX_PER_ITEM = 400; // a 1-day interval over 12 months, with room to spare

/**
 * Read a pasted list or CSV. With a header row, columns are matched by name (ID, Description,
 * Last calibration, Interval, Unit...). Without one, columns are by position:
 * ID, Description, Last calibration, Interval[, Unit] (or ID, Last calibration, Interval for 3 columns).
 * Returns {items, errors, dateOrder}.
 */
export function parseList(text, { order = 'auto', unitHint = 'months' } = {}) {
  let rows = parseCSV(String(text ?? ''));
  if (!rows.length) return { items: [], errors: [], dateOrder: 'mdy' };
  let mapping = guessMapping(rows[0]);
  if (!mappingComplete(mapping)) {
    const width = Math.max(...rows.map((r) => r.length));
    mapping = { id: 0, description: -1, location: -1, last: -1, interval: -1, unit: -1, owner: -1 };
    if (width <= 3) Object.assign(mapping, { last: 1, interval: 2 });
    else Object.assign(mapping, { description: 1, last: 2, interval: 3, unit: width >= 5 ? 4 : -1 });
    rows = [[], ...rows]; // no header: every row is data
  }
  let dateOrder = order;
  if (order === 'auto') {
    const found = detectDateOrder(rows.slice(1).map((r) => r[mapping.last]));
    dateOrder = found === 'dmy' ? 'dmy' : 'mdy';
  }
  const { items, errors } = importRows(rows, mapping, { dateOrder, unitHint });
  return { items, errors, dateOrder };
}

const monthKey = (iso) => iso.slice(0, 7);
const lastDayOf = (y, m) => `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;

/** The 12 (or n) calendar months starting with the month of `today`. */
export function monthWindow(today, months = 12) {
  const [y, m] = today.split('-').map(Number);
  const out = [];
  for (let k = 0; k < months; k++) {
    const t = y * 12 + (m - 1) + k;
    const yy = Math.floor(t / 12), mm = (t % 12) + 1;
    out.push({ key: `${yy}-${pad(mm)}`, year: yy, month: mm, label: `${MONTHS[mm - 1]} ${yy}`, start: `${yy}-${pad(mm)}-01`, end: lastDayOf(yy, mm) });
  }
  return out;
}

/**
 * Build the schedule. Each instrument gets every due date inside the window, counted from its last
 * calibration (k x interval, so Jan 31 monthly stays on month ends instead of drifting to the 28th).
 * An instrument already overdue goes in `overdue`; its later dates assume it is calibrated today
 * and are marked `projected`. Items without a date or interval go in `unscheduled`.
 */
export function buildSchedule(items, today, months = 12) {
  const win = monthWindow(today, months);
  const end = win[win.length - 1].end;
  const byMonth = new Map(win.map((w) => [w.key, []]));
  const overdue = [], unscheduled = [], occurrences = [];
  for (const it of items) {
    const due = nextDue(it);
    if (!due) { unscheduled.push(it); continue; }
    const n = it.interval, unit = it.unit || 'months';
    let base = it.last, projected = false, k = 1;
    if (due < today) {
      overdue.push({ item: it, due, daysOverdue: daysBetween(due, today) });
      base = today; projected = true;
    }
    for (let count = 0; count < MAX_PER_ITEM; count++, k++) {
      const d = addInterval(base, k * n, unit);
      if (d > end) break;
      if (d < today && !projected) continue; // never happens for a non-overdue item, kept as a guard
      const occ = { item: it, due: d, projected, daysLeft: daysBetween(today, d) };
      occurrences.push(occ);
      byMonth.get(monthKey(d))?.push(occ);
    }
  }
  const sortOcc = (a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : String(a.item.id).localeCompare(String(b.item.id)));
  occurrences.sort(sortOcc);
  overdue.sort(sortOcc);
  return {
    today, start: win[0].start, end,
    months: win.map((w) => ({ ...w, items: byMonth.get(w.key).sort(sortOcc) })),
    overdue, unscheduled, occurrences,
  };
}

/** One row per instrument for the grid: the overdue date (or null) and the due days in each month. */
export function gridRows(schedule) {
  const rows = new Map();
  const row = (it) => {
    if (!rows.has(it)) rows.set(it, { item: it, overdue: null, cells: schedule.months.map(() => []) });
    return rows.get(it);
  };
  for (const o of schedule.overdue) row(o.item).overdue = o.due;
  const idx = new Map(schedule.months.map((m, i) => [m.key, i]));
  for (const o of schedule.occurrences) row(o.item).cells[idx.get(monthKey(o.due))].push(o);
  return [...rows.values()].sort((a, b) => {
    const first = (r) => r.overdue || r.cells.flat()[0]?.due || '9999';
    return first(a) < first(b) ? -1 : first(a) > first(b) ? 1 : String(a.item.id).localeCompare(String(b.item.id));
  });
}

const csvCell = (v, sep) => {
  const s = formulaSafe(v, sep);
  return /[",;\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const intervalText = (it) => { const u = it.unit || 'months'; return `${it.interval} ${it.interval === 1 ? u.replace(/s$/, '') : u}`; };

/** CSV of the schedule, one line per due date, overdue first. Opens in Excel and Google Sheets. */
export function scheduleCSV(schedule, sep = ',') {
  const head = ['Month', 'Due date', 'ID', 'Description', 'Location', 'Owner', 'Last calibration', 'Interval', 'Status'];
  const line = (o, status) => [monthKey(o.due), o.due, o.item.id, o.item.description, o.item.location, o.item.owner,
    o.item.last, intervalText(o.item), status].map((v) => csvCell(v, sep)).join(sep);
  const lines = [head.join(sep)];
  for (const o of schedule.overdue) lines.push(line(o, `Overdue ${o.daysOverdue} days`));
  for (const o of schedule.occurrences) lines.push(line(o, o.projected ? 'Due (if calibrated today)' : 'Due'));
  return lines.join('\r\n') + '\r\n';
}

const icsEscape = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
const compact = (iso) => iso.replace(/-/g, '');

/**
 * .ics with an all-day event for every due date in the schedule, each with a reminder `remindDays`
 * before (0 = none). Overdue ones go on the schedule's today with OVERDUE in the title and a reminder
 * at 9:00, so they still remind. UIDs are stable (ID + date) and unique.
 */
export function scheduleICS(schedule, { remindDays = 7, now = new Date() } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jarbas Labs//Calibration Schedule//EN', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', 'X-WR-CALNAME:Calibration schedule'];
  const seen = new Set();
  const remind = Math.min(36525, Math.max(0, Math.floor(Number(remindDays) || 0))); // 1e21 would print TRIGGER:-P1e+21D
  const add = (o, overdueFlag) => {
    const it = o.item, day = overdueFlag ? schedule.today : o.due, start = compact(day);
    let uid = `${String(it.id).replace(/[^A-Za-z0-9._-]/g, '_')}-${start}`;
    for (let k = 2; seen.has(uid); k++) uid = `${uid.replace(/~\d+$/, '')}~${k}`;
    seen.add(uid);
    const desc = [it.description, it.location && `Location: ${it.location}`, it.owner && `Owner: ${it.owner}`,
      it.last && `Last calibration: ${it.last}`, `Interval: ${intervalText(it)}`,
      overdueFlag && 'OVERDUE: tag it out of use until it is calibrated.',
      o.projected && 'Projected: assumes the overdue calibration is done today.'].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${uid}@calibration.jarbaslabs.dev`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${compact(addInterval(day, 1, 'days'))}`,
      `SUMMARY:${icsEscape(`${overdueFlag ? `OVERDUE calibration (was due ${o.due})` : 'Calibration due'}: ${it.id}${it.description ? ' ' + it.description : ''}`)}`,
      `DESCRIPTION:${icsEscape(desc)}`, 'TRANSP:TRANSPARENT');
    if (remind && !overdueFlag) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(`Calibration due in ${remind} days: ${it.id}`)}`,
        `TRIGGER:-P${remind}D`, 'END:VALARM');
    }
    if (overdueFlag) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(`OVERDUE calibration: ${it.id}`)}`, 'TRIGGER:PT9H', 'END:VALARM');
    }
    lines.push('END:VEVENT');
  };
  for (const o of schedule.overdue) add(o, true);
  for (const o of schedule.occurrences) add(o, false);
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** Example list relative to today, so the demo always shows overdue, this month and later months. */
export function exampleText(today) {
  const back = (n, unit) => addInterval(today, -n, unit);
  return [
    'ID,Description,Last calibration,Interval',
    `CAL-001,Digital caliper 0-150 mm,${back(345, 'days')},12 months`,
    `MIC-014,Outside micrometer 25-50 mm,${back(13, 'months')},12 months`,
    `TW-007,Torque wrench 20-100 Nm,${back(2, 'months')},6 months`,
    `PG-003,Pressure gauge 0-10 bar,${back(20, 'days')},3 months`,
    `SC-021,Bench scale 30 kg,${back(5, 'months')},1 year`,
    `TH-002,Thermometer probe,${back(10, 'days')},90 days`,
    `HG-005,Height gauge 300 mm,${back(1, 'months')},2 years`,
  ].join('\n');
}

const textCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * The tracker's saved list as CSV text for the box, so "Build schedule" builds from what is shown.
 * parseList(listToText(list)) gives the same instruments back.
 */
export function listToText(list) {
  const lines = ['ID,Description,Location,Last calibration,Interval,Unit,Owner'];
  for (const i of list) {
    lines.push([i.id, i.description, i.location, i.last || '', i.interval || '', i.interval ? (i.unit || 'months') : '', i.owner].map(textCell).join(','));
  }
  return lines.join('\n');
}

export { parseInterval };
