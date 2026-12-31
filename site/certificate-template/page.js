// Page wiring for the certificate template. User text only ever goes in through textContent / value.
import {
  PRESETS, FIELDS, FOOTER, TRACKER_KEY, MAX_POINTS, normalize, evalPoint, overall, certCSV, trackerItem, addToTrackerList,
  nextDueDate, RESULT_TEXT, clip,
} from './cert.js';
import { todayISO } from '../calib.js';

const $ = (s) => document.querySelector(s);
const DRAFT = 'jl-calibration-certificate-draft';
const tbody = $('#pts');

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

function addRow(p = {}) {
  if (tbody.rows.length >= MAX_POINTS) { say(`Up to ${MAX_POINTS} test points.`); return; }
  const tr = el('tr');
  const n = tbody.rows.length + 1;
  for (const [k, label] of [['nominal', 'Nominal'], ['asFound', 'As found'], ['asLeft', 'As left'], ['tol', 'Tolerance']]) {
    const td = el('td');
    const inp = el('input', { 'data-p': k, maxlength: '40', inputmode: 'decimal', 'aria-label': `${label}, point ${n}` });
    inp.value = p[k] ?? '';
    td.append(inp); tr.append(td);
  }
  tr.append(el('td', { class: 'res' }));
  const td = el('td');
  const rm = el('button', { type: 'button', class: 'link', 'data-rm': '1', 'aria-label': `Remove point ${n}` }, 'Remove');
  td.append(rm); tr.append(td);
  tbody.append(tr);
}

function read() {
  const c = {};
  for (const k of FIELDS) { const i = document.querySelector(`[data-f="${k}"]`); c[k] = i ? i.value : ''; }
  c.points = [...tbody.rows].map((tr) => {
    const p = {};
    tr.querySelectorAll('[data-p]').forEach((i) => { p[i.dataset.p] = i.value; });
    return p;
  });
  return c;
}

function fmtDate(d) { return d || ''; }
function say(m) { $('#msg').textContent = m; }

function render() {
  const c = normalize(read());
  const set = (id, v) => { $(`#o-${id}`).textContent = v; };
  for (const k of ['certNo', 'instrument', 'instrumentId', 'serial', 'manufacturer', 'location', 'refStandard', 'refId', 'traceability',
    'temperature', 'humidity', 'technician', 'approvedBy', 'notes']) set(k, c[k]);
  set('date', fmtDate(c.date));
  set('interval', c.interval ? `${c.interval} ${c.unitInterval}` : '');
  set('due', fmtDate(c.due));
  set('units', c.units.trim() ? `(${c.units.trim()})` : '');
  const calc = nextDueDate(c.date, c.interval, c.unitInterval);
  $('#due-calc').textContent = calc ? `(calculated: ${calc})` : '';

  const out = $('#o-pts');
  out.replaceChildren();
  const ev = c.points.map(evalPoint);
  [...tbody.rows].forEach((tr, i) => {
    const r = ev[i]; const cell = tr.querySelector('.res');
    cell.textContent = RESULT_TEXT[r.left] || '';
    cell.className = `res${r.left ? ` r-${r.left}` : ''}`;
  });
  for (const p of ev) {
    if (![p.nominal, p.asFound, p.asLeft, p.tol].some((s) => s.trim())) continue;
    const tr = el('tr');
    for (const v of [p.nominal, p.asFound, p.errorFound, p.asLeft || '(no adjustment)', p.errorLeft, p.tol, RESULT_TEXT[p.left]]) tr.append(el('td', {}, v));
    out.append(tr);
  }
  const o = overall(c.points);
  set('result', o.result ? RESULT_TEXT[o.result].toUpperCase() : 'Not judged (enter nominal, readings and tolerance)');
  set('found', o.foundOut ? `(${o.foundOut} point(s) out of tolerance as found: review measurements made since the last calibration)` : '');
  // The footer is fixed in the HTML; put it back if anything removed or changed it.
  const f = $('#cert-footer');
  if (f.textContent !== FOOTER) f.textContent = FOOTER;
  const rf = $('.cert-repeat td'); if (rf && rf.textContent !== FOOTER) rf.textContent = FOOTER;
  saveDraft();
}

let saveTimer = 0;
function saveDraft() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(DRAFT, JSON.stringify(read())); } catch { /* storage full or blocked */ } }, 400);
}

function fill(c) {
  for (const k of FIELDS) { const i = document.querySelector(`[data-f="${k}"]`); if (i && typeof c[k] === 'string') i.value = c[k]; }
  tbody.replaceChildren();
  const pts = Array.isArray(c.points) && c.points.length ? c.points : PRESETS.generic.points.map(([nominal, tol]) => ({ nominal, tol }));
  pts.slice(0, MAX_POINTS).forEach((p) => addRow(p && typeof p === 'object' ? {
    nominal: clip(p.nominal, 40), asFound: clip(p.asFound, 40), asLeft: clip(p.asLeft, 40), tol: clip(p.tol, 40),
  } : {}));
}

function applyPreset(key) {
  const p = PRESETS[key] || PRESETS.generic;
  const hasReadings = [...tbody.querySelectorAll('[data-p="asFound"],[data-p="asLeft"]')].some((i) => i.value.trim());
  if (hasReadings && !confirm('Replace the test points with the typical points for this instrument? Readings typed so far are cleared.')) return;
  tbody.replaceChildren();
  p.points.forEach(([nominal, tol]) => addRow({ nominal, tol }));
  const inst = $('[data-f="instrument"]');
  if (!inst.value.trim() || Object.values(PRESETS).some((x) => x.description === inst.value)) inst.value = p.description;
  $('[data-f="units"]').value = p.unit;
  render();
}

function download(name, text) {
  const a = el('a', { download: name });
  a.href = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function safeName(s) { return String(s).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 60) || 'certificate'; }

function toTracker() {
  const r = trackerItem(read());
  if (r.error) { say(r.error); return; }
  let stored = null;
  try { stored = localStorage.getItem(TRACKER_KEY); } catch { /* blocked */ }
  let merged;
  try { merged = addToTrackerList(stored, r.item); localStorage.setItem(TRACKER_KEY, JSON.stringify(merged)); }
  catch { say('This browser blocked local storage. Download the CSV instead.'); return; }
  const saved = merged.find((i) => i.id === r.item.id) || r.item;
  const kept = saved.interval !== r.item.interval || saved.unit !== r.item.unit;
  const msg = $('#msg');
  msg.textContent = `${r.item.id} saved in the tracker in this browser, due ${nextDueDate(saved.last, saved.interval, saved.unit)}`
    + (kept ? ` (kept the tracker's interval of ${saved.interval} ${saved.unit}; change it in the tracker if needed). ` : '. ');
  msg.append(el('a', { href: '../' }, 'Open the tracker'));
}

$('#preset').addEventListener('change', (e) => applyPreset(e.target.value));
$('#add-pt').addEventListener('click', () => { addRow(); render(); });
tbody.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { e.target.closest('tr').remove(); render(); } });
let t = 0;
const later = () => { clearTimeout(t); t = setTimeout(render, 120); };
$('#form').addEventListener('input', later);
$('#form').addEventListener('change', later);
$('#print').addEventListener('click', () => { render(); window.print(); });
$('#csv').addEventListener('click', () => {
  const c = read();
  download(`calibration-certificate-${safeName(c.certNo || c.instrumentId)}.csv`, certCSV(c));
});
$('#tracker').addEventListener('click', toTracker);
$('#clear').addEventListener('click', () => {
  if (!confirm('Clear the whole form?')) return;
  document.querySelectorAll('[data-f]').forEach((i) => { i.value = i.dataset.f === 'interval' ? '12' : i.dataset.f === 'unitInterval' ? 'months' : ''; });
  $('#preset').value = 'generic';
  fill({});
  render();
});
window.addEventListener('beforeprint', render);

let draft = null;
try { draft = JSON.parse(localStorage.getItem(DRAFT)); } catch { draft = null; }
if (draft && typeof draft === 'object' && !Array.isArray(draft)) fill(draft);
else { fill({}); $('[data-f="date"]').value = todayISO(); }
render();
