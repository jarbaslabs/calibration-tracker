// Page wiring for the calibration due date calculator. Nothing leaves the browser.
import { computeDue, describeDays, parseBatch, batchToCSV, dueICS } from './due.js';
import { todayISO, intervalText } from '../calib.js';

const $ = (id) => document.getElementById(id);
const fmt = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
};

const today = todayISO();
if (!$('last').value) $('last').value = today;
let current = null;

function calc() {
  const res = computeDue({
    last: $('last').value, n: $('n').value, unit: $('unit').value, monthEnd: $('monthend').checked,
    remindDays: $('remind').value, graceDays: $('grace').value, today,
  });
  current = res;
  const out = $('result');
  if (!res) { out.innerHTML = '<p>Enter a last calibration date and an interval above 0 (up to 100 years).</p>'; $('ics').disabled = true; return; }
  const cls = res.status === 'overdue' ? 'st-overdue' : res.status === 'grace' || res.status === 'due-today' ? 'st-due30' : res.daysLeft <= 30 ? 'st-due60' : 'st-ok';
  const extra = res.status === 'grace' ? ' (inside grace period)' : '';
  out.className = 'result ' + cls;
  out.innerHTML = `<p class="due">Next calibration due: <strong>${fmt(res.due)}</strong> <span class="small">(${res.due})</span></p>
    <p><span class="badge">${describeDays(res.daysLeft)}${extra}</span> counted from today, ${today}.</p>
    ${res.reminder ? `<p>Reminder date: <strong>${fmt(res.reminder)}</strong> (${$('remind').value} days before).</p>` : ''}
    ${res.graceEnd ? `<p>Grace period ends: <strong>${fmt(res.graceEnd)}</strong>.</p>` : ''}`;
  $('ics').disabled = false;
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('calc').addEventListener('input', calc);
$('calc').addEventListener('submit', (e) => { e.preventDefault(); calc(); });
$('ics').addEventListener('click', () => {
  if (!current) return;
  const name = $('name').value.trim();
  const title = `Calibration due${name ? ': ' + name : ''}`;
  download(`calibration-due-${current.due}.ics`, dueICS({ due: current.due, title, remindDays: $('remind').value, today }), 'text/calendar');
});
calc();

let batchRows = [];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
$('batch-go').addEventListener('click', () => {
  const { rows, errors, dateOrder } = parseBatch($('batch').value, { order: $('order').value, monthEnd: $('monthend').checked, today });
  batchRows = rows;
  const st = (r) => (r.status === 'overdue' ? 'st-overdue' : r.daysLeft <= 30 ? 'st-due30' : r.daysLeft <= 90 ? 'st-due60' : 'st-ok');
  $('batch-table').innerHTML = rows.length ? `<table><caption class="sr">Due dates, soonest first</caption>
    <thead><tr><th scope="col">ID</th><th scope="col">Last calibration</th><th scope="col">Interval</th><th scope="col">Due date</th><th scope="col">Status</th></tr></thead>
    <tbody>${rows.map((r) => `<tr class="${st(r)}"><th scope="row">${esc(r.id)}</th><td>${r.last}</td><td>${intervalText(r.interval, r.unit)}</td><td>${r.due}</td><td><span class="badge">${describeDays(r.daysLeft)}</span></td></tr>`).join('')}</tbody></table>` : '';
  const msg = [`${rows.length} instrument${rows.length === 1 ? '' : 's'} read${rows.length ? ` (dates read as ${dateOrder === 'dmy' ? 'DD/MM/YYYY' : 'MM/DD/YYYY or ISO'})` : ''}.`];
  if (errors.length) msg.push(`Skipped: ${errors.map((e) => `line ${e.line} ${esc(e.reason)}`).join('; ')}.`);
  $('batch-msg').innerHTML = msg.join(' ');
  $('batch-copy').disabled = $('batch-csv').disabled = !rows.length;
});
$('batch-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(batchToCSV(batchRows)); $('batch-msg').textContent = 'CSV copied. Paste it into Excel or Google Sheets.'; }
  catch { $('batch-msg').textContent = 'Copy was blocked by the browser: use Download CSV instead.'; }
});
$('batch-csv').addEventListener('click', () => download('calibration-due-dates.csv', batchToCSV(batchRows), 'text/csv'));
