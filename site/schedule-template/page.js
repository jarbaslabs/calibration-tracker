// Page wiring for the calibration schedule template. Nothing leaves the browser.
import { parseList, buildSchedule, gridRows, scheduleCSV, scheduleICS, exampleText, listToText } from './schedule.js';
import { todayISO } from '../calib.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const today = todayISO();
let schedule = null;

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function render(items, errors = [], note = '') {
  schedule = buildSchedule(items, today, 12);
  const rows = gridRows(schedule);
  const months = schedule.months;
  const dueSoon = schedule.occurrences.filter((o) => o.daysLeft <= 30).length;
  $('summary').innerHTML = items.length
    ? `<strong>${items.length}</strong> instrument${items.length === 1 ? '' : 's'}: <span class="pill red">${schedule.overdue.length} overdue</span>
       <span class="pill orange">${dueSoon} due in 30 days</span> <span class="pill">${schedule.occurrences.length} due dates in the next 12 months</span>`
    : '';
  const head = `<thead><tr><th scope="col">ID</th><th scope="col">Description</th><th scope="col">Interval</th><th scope="col" class="od">Overdue</th>${
    months.map((m) => `<th scope="col">${m.label.replace(' ', '<br>')}</th>`).join('')}</tr></thead>`;
  const body = rows.map((r) => `<tr${r.overdue ? ' class="is-overdue"' : ''}><th scope="row">${esc(r.item.id)}</th><td>${esc(r.item.description)}</td>
    <td class="nw">${r.item.interval} ${r.item.unit === 'days' ? 'd' : 'mo'}</td>
    <td class="od">${r.overdue ? `<span class="due over" title="Was due ${r.overdue}">${r.overdue}</span>` : ''}</td>${
    r.cells.map((c, i) => `<td>${c.map((o) => `<span class="due${o.daysLeft <= 30 ? ' soon' : ''}${o.projected ? ' proj' : ''}" title="Due ${o.due}${o.projected ? ' (if calibrated today)' : ''}">${+o.due.slice(8)}<span class="sr"> ${months[i].label}</span></span>`).join(' ')}</td>`).join('')}</tr>`).join('');
  const totals = `<tfoot><tr><th scope="row" colspan="3">Due this month</th><td class="od">${schedule.overdue.length || ''}</td>${
    months.map((m) => `<td>${m.items.length || ''}</td>`).join('')}</tr></tfoot>`;
  $('grid').innerHTML = rows.length ? `<table class="sched"><caption>Calibration schedule, ${months[0].label} to ${months[11].label} (printed ${today}). Numbers are the day of the month the calibration is due.</caption>${head}<tbody>${body}</tbody>${totals}</table>` : '';
  const msgs = [];
  if (note) msgs.push(note);
  const shown = new Set(rows.map((r) => r.item));
  const later = items.filter((i) => !shown.has(i) && !schedule.unscheduled.includes(i));
  if (later.length) msgs.push(`Not due in the next 12 months: ${later.map((i) => esc(i.id)).join(', ')}.`);
  if (schedule.unscheduled.length) msgs.push(`No date or interval for: ${schedule.unscheduled.map((i) => esc(i.id)).join(', ')}.`);
  // Rows without an interval are already listed in "No date or interval for" above.
  const notes = errors.filter((e) => e.note && !e.missing), bad = errors.filter((e) => !e.note);
  if (bad.length) msgs.push(`Skipped or unclear: ${bad.slice(0, 8).map((e) => `line ${e.line} ${esc(e.reason)}`).join('; ')}${bad.length > 8 ? '...' : ''}.`);
  if (notes.length) msgs.push(`Kept exact: ${notes.slice(0, 8).map((e) => `line ${e.line} ${esc(e.reason)}`).join('; ')}${notes.length > 8 ? '...' : ''}.`);
  $('msg').innerHTML = msgs.join(' ');
  for (const b of ['ics', 'csv', 'print']) $(b).disabled = !schedule.occurrences.length && !schedule.overdue.length;
}

function fromText(text, note) {
  const { items, errors, dateOrder } = parseList(text, { order: $('order').value });
  render(items, errors, items.length ? `${note || ''}Dates read as ${dateOrder === 'dmy' ? 'DD/MM/YYYY' : 'MM/DD/YYYY or ISO'}.` : 'No instruments found. Paste ID, description, last calibration date and interval.');
}

$('go').addEventListener('click', () => {
  if (!$('list').value.trim()) { $('msg').textContent = 'The box is empty. Paste your list, open a CSV, use the tracker list or load the example.'; $('list').focus(); return; }
  fromText($('list').value);
});
$('example').addEventListener('click', () => {
  const cur = $('list').value.trim();
  if (cur && cur !== exampleText(today).trim() && !confirm('Replace the list in the box with the example?')) return;
  $('list').value = exampleText(today); fromText($('list').value, 'Example list loaded. ');
});
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (/\.xlsx?$/i.test(f.name)) { $('msg').textContent = 'Excel files: select the cells in Excel and paste them in the box, or save as CSV first.'; return; }
  $('list').value = await f.text();
  fromText($('list').value, `${esc(f.name)} loaded. `);
});
function trackerList() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('jl-calibration-v1')) || []; } catch { /* nothing saved */ }
  if (!Array.isArray(list)) list = [];
  // Older or hand-edited saves may hold numbers as text: normalize before scheduling.
  list = list.filter((i) => i && typeof i === 'object' && i.id != null).map((i) => ({
    ...i, id: String(i.id), interval: Number(i.interval) > 0 ? Math.round(Number(i.interval)) : null,
    unit: i.unit === 'days' ? 'days' : 'months', last: /^\d{4}-\d{2}-\d{2}$/.test(i.last || '') ? i.last : null,
  }));
  return list;
}
function loadTracker(auto = false) {
  const list = trackerList();
  if (!list.length) { if (!auto) $('msg').textContent = 'No list saved in the free tracker on this browser yet.'; return false; }
  // Put the list in the box, so Build schedule and later edits use it, never the example.
  $('list').value = listToText(list);
  fromText($('list').value, `${list.length} instrument${list.length === 1 ? '' : 's'} from the tracker saved in this browser, copied into the box. `);
  return true;
}
$('tracker').addEventListener('click', () => loadTracker());
$('ics').addEventListener('click', () => schedule && download(`calibration-schedule-${today}.ics`, scheduleICS(schedule, { remindDays: $('remind').value }), 'text/calendar'));
$('csv').addEventListener('click', () => schedule && download(`calibration-schedule-${today}.csv`, scheduleCSV(schedule, $('sep').value), 'text/csv'));
$('print').addEventListener('click', () => window.print());

// First view: the tracker list if this browser has one; otherwise an example schedule with the box left
// empty (the example is only a placeholder), so it never mixes with or replaces a real list.
$('list').placeholder = exampleText(today);
if (!loadTracker(true)) {
  const ex = parseList(exampleText(today), { order: 'auto' });
  render(ex.items, [], 'Example schedule shown. Paste your list in the box above and click Build schedule. ');
}
