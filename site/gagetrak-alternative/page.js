// Page wiring for /calibration/gagetrak-alternative/. Everything stays in this browser.
import { convertExport, trackerCSV, EXAMPLE } from './gagetrak.js';
import { mergeById, todayISO, nextDue, statusOf } from '../calib.js';

const KEY = 'jl-calibration-v1';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LABEL = { id: 'Gage ID', serial: 'Serial (used if no ID)', description: 'Description', location: 'Location', owner: 'Responsible', last: 'Last calibration date', interval: 'Frequency', unit: 'Frequency units', nextDue: 'Next due date' };
const STATUS = { failed: 'Failed - do not use', overdue: 'Overdue', due30: 'Due in 30 days', due60: 'Due in 60 days', due90: 'Due in 90 days', ok: 'OK', unknown: 'Missing data' };
let result = null;

function run() {
  const text = $('src').value;
  if (!text.trim()) { $('msg').textContent = 'Paste your export first, or click "Use example export".'; return; }
  result = convertExport(text, { dateOrder: $('order').value });
  render();
}

function render() {
  const r = result, today = todayISO();
  const mapped = Object.entries(r.mapping).filter(([, i]) => i >= 0).map(([f, i]) => `${LABEL[f]} &larr; "${esc(r.headers[i])}"`);
  $('map').innerHTML = mapped.length ? `Columns matched: ${mapped.join(', ')}.` : '';
  const errs = r.errors.slice(0, 10).map((e) => `<li>Line ${e.line}: ${esc(e.reason)}</li>`).join('');
  const notes = r.notes.map((n) => `<li>${esc(n)}</li>`).join('');
  $('msg').innerHTML = `<strong>${r.items.length} gage(s) converted.</strong>` + (notes || errs ? `<ul>${notes}${errs}</ul>` : '') +
    (r.errors.length > 10 ? `<p>${r.errors.length - 10} more problems not shown.</p>` : '');
  $('out').innerHTML = r.items.length ? `<table><thead><tr><th scope="col">ID</th><th scope="col">Description</th><th scope="col">Last calibration</th><th scope="col">Interval</th><th scope="col">Next due</th><th scope="col">Status</th></tr></thead><tbody>${
    r.items.slice(0, 200).map((i) => `<tr><th scope="row">${esc(i.id)}</th><td>${esc(i.description)}</td><td>${esc(i.last || '')}</td><td>${i.interval ? esc(`${i.interval} ${i.unit}`) : ''}</td><td>${esc(nextDue(i) || '')}</td><td>${STATUS[statusOf(i, today)]}</td></tr>`).join('')
  }</tbody></table>` : '';
  $('actions').hidden = !r.items.length;
}

function download() {
  if (!result?.items.length) return;
  const blob = new Blob(['﻿' + trackerCSV(result.items, todayISO())], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'calibration-tracker-import.csv' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function open() {
  if (!result?.items.length) return;
  let list = [];
  try { list = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* nothing saved */ }
  if (list.length && !confirm(`The tracker in this browser already has ${list.length} instrument(s). Add these ${result.items.length} gage(s)? Same IDs are replaced.`)) return;
  try { localStorage.setItem(KEY, JSON.stringify(mergeById(list, result.items))); }
  catch { $('msg').textContent = 'This browser blocked local storage. Download the CSV and import it in the tracker instead.'; return; }
  location.href = '../';
}

$('go').addEventListener('click', run);
$('example').addEventListener('click', () => { $('src').value = EXAMPLE; run(); });
$('order').addEventListener('change', () => { if ($('src').value.trim()) run(); });
$('file').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) { $('src').value = await f.text(); run(); } });
$('csv').addEventListener('click', download);
$('open').addEventListener('click', open);
