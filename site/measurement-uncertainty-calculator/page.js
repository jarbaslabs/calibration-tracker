// Page wiring for the measurement uncertainty calculator. Everything runs in the browser; nothing is stored or sent.
// User data only ever reaches the DOM through textContent / value / setAttribute, never as markup.
import { analyze, typeA, resultsCSV, fmt, fmtPct, fmtDof, DIST, DIST_NOTE, LIMITS, TUR_LINK, turLink, EXAMPLE_ROWS, EXAMPLE_SETTINGS } from './uncertainty.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const COLS = ['Source', 'Type', 'Value', 'Distribution', 'Divisor', 'Sensitivity c', 'Degrees of freedom'];
let last = null, live = false;

function input(field, label, value = '', attrs = {}) {
  const i = el('input'); i.type = 'text'; i.dataset.f = field; i.value = value; i.autocomplete = 'off';
  i.setAttribute('aria-label', label);
  for (const [k, v] of Object.entries(attrs)) i.setAttribute(k, v);
  return i;
}
function select(field, label, options, value) {
  const s = el('select'); s.dataset.f = field; s.setAttribute('aria-label', label);
  for (const [v, t] of options) { const o = el('option', t); o.value = v; s.append(o); }
  if (value) s.value = value;
  return s;
}

function syncRow(tr) {
  const type = tr.querySelector('[data-f=type]').value, dist = tr.querySelector('[data-f=dist]');
  dist.disabled = type === 'A';
  if (type === 'A') dist.value = 'normal';
  const div = tr.querySelector('[data-f=divisor]');
  div.placeholder = type === 'A' ? '1' : dist.value === 'normal' ? 'k, e.g. 2' : DIST_NOTE[dist.value];
}

function addRow(r = {}) {
  const tb = $('rows');
  if (tb.children.length >= LIMITS.rows) { $('msg').textContent = `The limit is ${LIMITS.rows} sources.`; return null; }
  const n = tb.children.length + 1;
  const tr = el('tr');
  const cells = [
    input('name', `Source ${n} name`, r.name ?? '', { maxlength: String(LIMITS.nameChars), placeholder: 'e.g. Reference standard' }),
    select('type', `Source ${n} type`, [['B', 'B'], ['A', 'A']], r.type || 'B'),
    input('value', `Source ${n} value`, r.value ?? '', { inputmode: 'decimal' }),
    select('dist', `Source ${n} distribution`, Object.entries(DIST).map(([k, d]) => [k, d.label]), r.dist || 'rect'),
    input('divisor', `Source ${n} divisor`, r.divisor ?? '', { inputmode: 'decimal' }),
    input('c', `Source ${n} sensitivity coefficient`, r.c ?? '', { inputmode: 'decimal', placeholder: '1' }),
    input('dof', `Source ${n} degrees of freedom`, r.dof ?? '', { inputmode: 'decimal', placeholder: '∞' }),
  ];
  cells.forEach((c, i) => { const td = el('td'); td.dataset.label = COLS[i]; if (i === 0) td.className = 'name'; td.append(c); tr.append(td); });
  const rm = el('button', 'Remove'); rm.type = 'button'; rm.setAttribute('aria-label', `Remove source ${n}`);
  rm.addEventListener('click', () => { tr.remove(); if (!$('rows').children.length) addRow(); if (live) run(true); });
  const td = el('td'); td.append(rm); tr.append(td);
  tr.querySelector('[data-f=type]').addEventListener('change', () => syncRow(tr));
  tr.querySelector('[data-f=dist]').addEventListener('change', () => { tr.querySelector('[data-f=divisor]').value = ''; syncRow(tr); });
  tr.addEventListener('change', () => { if (live) run(true); });
  tb.append(tr); syncRow(tr);
  return tr;
}

const readRows = () => [...$('rows').children].map((tr) => Object.fromEntries([...tr.querySelectorAll('[data-f]')].map((i) => [i.dataset.f, i.value])));
const settings = () => ({ kMode: $('kMode').value, k: $('k').value, units: $('units').value });

function reveal(target) {
  const out = $('out');
  if (out.getBoundingClientRect().top > innerHeight * 0.6) out.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  target.tabIndex = -1; target.focus({ preventScroll: true });
}

function table(headers, rows, keys = []) {
  const t = el('table', null, 'grr');
  const tr = el('tr'); for (const h of headers) tr.append(el('th', h)); const th = el('thead'); th.append(tr); t.append(th);
  const tb = el('tbody');
  for (const r of rows) {
    const row = el('tr'); if (keys.includes(r[0])) row.className = 'key';
    r.forEach((c, i) => { const td = el('td'); if (c instanceof Node) td.append(c); else td.textContent = c; if (i > 0) td.dataset.label = headers[i]; row.append(td); });
    tb.append(row);
  }
  t.append(tb);
  const w = el('div', null, 'table-wrap'); w.append(t); return w;
}

function render(r, quiet) {
  const out = $('out');
  out.replaceChildren();
  $('csv').hidden = !r.ok;
  last = r.ok ? r : null;
  if (!r.ok) { const e = el('p', r.error, 'err'); e.setAttribute('role', 'alert'); out.append(e); $('msg').textContent = ''; if (!quiet) reveal(e); return; }
  const un = r.units ? ' ' + r.units : '';
  const v = el('div', null, 'verdict');
  const big = el('p', null, 'big');
  big.append(el('strong', `U = ${fmt(r.reported)}${un}`), ` (k = ${fmt(r.k, 4)}${r.kMode === 't' ? ', about 95%' : ''})`);
  v.append(big, el('p', `Combined standard uncertainty uc = ${fmt(r.uc)}${un}. Effective degrees of freedom ${fmtDof(r.nuEff)}. Unrounded U = ${fmt(r.U)}${un}.`));
  const tp = el('p', null, 'small'); const a = el('a', 'Check the test uncertainty ratio (TUR) with this U'); a.href = turLink(r); tp.append(a, ` (opens with U = ${fmt(r.reported)} and k = ${fmt(r.k, 4)} filled in).`);
  v.append(tp);
  out.append(v);
  $('msg').replaceChildren(el('span', big.textContent + '.', 'sr'));
  for (const n of r.notes) out.append(el('p', n, 'note'));
  const rows = r.sources.map((s) => {
    const bar = el('span'); const b = el('span', null, 'bar'); b.style.width = `${Math.max(0.5, s.pct * 0.6).toFixed(1)}px`; b.setAttribute('aria-hidden', 'true');
    // width via CSSOM property, not an attribute, so the page CSP (no inline style attributes) is respected.
    bar.append(b, fmtPct(s.pct));
    return [s.name, s.type === 'A' ? 'A' : `B, ${DIST[s.dist].label.toLowerCase()}`, fmt(s.u) + un, fmt(s.c, 4), fmt(Math.abs(s.ci)) + un, fmtDof(s.dof), bar];
  });
  out.append(table(['Source', 'Type', 'Standard uncertainty u', 'c', '|c × u|', 'ν', 'Contribution'], rows));
  out.append(table(['Result', 'Value'], [
    ['Combined standard uncertainty uc', fmt(r.uc) + un],
    ['Effective degrees of freedom νeff', fmtDof(r.nuEff)],
    ['Coverage factor k', fmt(r.k, 4) + (r.kMode === 't' ? ' (Student t, 95.45%)' : ' (fixed)')],
    ['Expanded uncertainty U = k × uc', `${fmt(r.reported)}${un} (unrounded ${fmt(r.U)})`],
  ], ['Expanded uncertainty U = k × uc']));
  if (!quiet) reveal(v);
}

const run = (quiet = false) => render(analyze(readRows(), settings()), quiet);

$('calc').addEventListener('submit', (e) => { e.preventDefault(); live = true; run(); });
$('add').addEventListener('click', () => { const tr = addRow(); if (tr) tr.querySelector('input').focus(); });
$('kMode').addEventListener('change', () => { $('k-l').hidden = $('kMode').value !== 'fixed'; if (live) run(true); });
for (const id of ['k', 'units']) $(id).addEventListener('change', () => { if (live) run(true); });
$('addA').addEventListener('click', () => {
  const a = typeA($('readings').value, $('reportAs').value);
  if (!a.ok) { $('msgA').textContent = a.error; return; }
  // Reuse an empty first row instead of leaving a blank one above.
  const blank = [...$('rows').children].find((tr) => [...tr.querySelectorAll('input')].every((i) => i.value.trim() === ''));
  const vals = { name: `Repeatability (${a.n} readings)`, type: 'A', value: String(Number(a.u.toPrecision(6))), dist: 'normal', divisor: '1', c: '1', dof: String(a.dof) };
  let tr = blank;
  if (tr) { for (const i of tr.querySelectorAll('[data-f]')) i.value = vals[i.dataset.f]; syncRow(tr); } else tr = addRow(vals);
  if (!tr) return;
  $('msgA').textContent = `Added: n = ${a.n}, mean ${fmt(a.mean)}, s = ${fmt(a.s)}, ${a.reportAs === 'single' ? 'u = s' : 's / √n'} = ${fmt(a.u)}, ν = ${a.dof}.`;
  if (live) run(true);
});
$('ex').addEventListener('click', () => {
  $('rows').replaceChildren();
  for (const r of EXAMPLE_ROWS) addRow(r);
  $('kMode').value = EXAMPLE_SETTINGS.kMode; $('k').value = EXAMPLE_SETTINGS.k; $('units').value = EXAMPLE_SETTINGS.units;
  $('k-l').hidden = true; live = true; run();
});
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',')], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'uncertainty-budget.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
for (let i = 0; i < 3; i++) addRow();
