// Page wiring for the Type 1 gage study calculator. Everything runs in the browser; nothing is stored or sent.
// User data only ever reaches the DOM through textContent / setAttribute, never as markup.
import { analyze, resultsCSV, verdictText, fmt, fmtP, EXAMPLE, EXAMPLE_SETTINGS } from './type1.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };
const FIELDS = ['ref', 'tol', 'usl', 'lsl', 'K', 'L', 'res'];
const pct = (v) => (v == null ? '–' : fmt(v, 4) + '%');

let last = null, drawnW = 0;
const chartW = () => Math.max(300, Math.min(720, $('out').clientWidth || 640));

function table(headers, rows, keys = []) {
  const t = el('table', null, 'grr');
  const tr = el('tr'); for (const h of headers) tr.append(el('th', h)); const th = el('thead'); th.append(tr); t.append(th);
  const tb = el('tbody');
  for (const r of rows) {
    const row = el('tr'); if (keys.includes(r[0])) row.className = 'key';
    r.forEach((c, i) => { const td = el('td', c); if (i > 0) td.dataset.label = headers[i]; row.append(td); });
    tb.append(row);
  }
  t.append(tb);
  const w = el('div', null, 'table-wrap'); w.append(t); return w;
}

function runChart(r) {
  // Measurements in order, with the reference (solid) and reference ± K/200 × tolerance (dashed).
  const v = r.values, n = v.length, ref = r.settings.reference;
  const W = chartW(), H = 220, L = 64, R = 10, T = 12, B = 26;
  let lo = Math.min(r.min, r.lower), hi = Math.max(r.max, r.upper);
  const pad = (hi - lo) * 0.08 || Math.abs(ref) * 0.01 || 1; lo -= pad; hi += pad;
  const x = (i) => L + (W - L - R) * (n === 1 ? 0.5 : i / (n - 1));
  const y = (val) => T + (H - T - B) * (1 - (val - lo) / (hi - lo));
  const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img',
    'aria-label': `Run chart of ${n} measurements against the reference ${fmt(ref)}; ${r.outside} outside the dashed lines` });
  const hline = (val, dash, color, label) => {
    s.append(svgEl('line', { x1: L, x2: W - R, y1: y(val), y2: y(val), stroke: color, 'stroke-width': dash ? 1.5 : 2, ...(dash ? { 'stroke-dasharray': '5 4' } : {}) }));
    s.append(svgEl('text', { x: 2, y: y(val) + 4 }, label));
  };
  hline(r.upper, true, '#9a4d00', fmt(r.upper, 6)); hline(ref, false, '#1e6b3a', fmt(ref, 6)); hline(r.lower, true, '#9a4d00', fmt(r.lower, 6));
  const step = Math.max(1, Math.ceil(n / 600)); // at most ~600 points drawn
  let d = '';
  for (let i = 0; i < n; i += step) d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v[i]).toFixed(1);
  s.append(svgEl('path', { d, fill: 'none', stroke: '#1d4f91', 'stroke-width': 1.5 }));
  if (n <= 200) for (let i = 0; i < n; i++) {
    const out = v[i] < r.lower || v[i] > r.upper;
    s.append(svgEl(out ? 'rect' : 'circle', out ? { x: x(i) - 4, y: y(v[i]) - 4, width: 8, height: 8, fill: '#b3261e' } : { cx: x(i), cy: y(v[i]), r: 3, fill: '#1d4f91' }));
  }
  s.append(svgEl('text', { x: L, y: H - 6 }, '1')); s.append(svgEl('text', { x: W - R - 30, y: H - 6 }, String(n)));
  const fig = el('figure'); fig.append(s);
  fig.append(el('figcaption', `Measurements in the order taken. Solid green: reference. Dashed: reference ± ${fmt(r.settings.K / 2, 4)}% of the tolerance (K/200 × tolerance). Red squares fall outside the dashed lines.`, 'small'));
  return fig;
}

function reveal(target) {
  const out = $('out');
  if (out.getBoundingClientRect().top > innerHeight * 0.6) out.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  target.tabIndex = -1; target.focus({ preventScroll: true });
}

function render(r, { quiet = false } = {}) {
  const out = $('out');
  out.replaceChildren();
  $('csv').hidden = !r.ok;
  last = r.ok ? r : null;
  drawnW = chartW();
  if (!r.ok) { const e = el('p', r.error, 'err'); e.setAttribute('role', 'alert'); out.append(e); if (!quiet) reveal(e); return; }
  const vt = verdictText(r);
  const v = el('div', null, 'verdict ' + (r.capable ? 'good' : 'bad'));
  const big = el('p', null, 'big');
  big.append(el('strong', vt.head), `. Cg = ${fmt(r.cg, 3)}, Cgk = ${fmt(r.cgk, 3)}`);
  v.append(big, el('p', vt.why), el('p', vt.bias, 'small'));
  out.append(v);
  $('msg').replaceChildren(el('span', big.textContent + '. ' + vt.bias, 'sr'));
  for (const n of r.notes) out.append(el('p', n, 'note'));
  out.append(runChart(r));
  const st = r.settings;
  out.append(table(['Statistic', 'Value', 'Formula'], [
    ['n', String(r.n), 'number of measurements'],
    ['Mean', fmt(r.mean, 8), 'average of the measurements'],
    ['Standard deviation (s)', fmt(r.s), 'sample, n − 1'],
    ['Bias', fmt(r.bias), 'mean − reference'],
    [`Study variation (${fmt(st.L)} × s)`, fmt(r.sv), 'L × s'],
    ['t (bias)', fmt(r.t, 4), '√n × |bias| / s'],
    ['p-value', fmtP(r.p), `two-sided, ${r.df} degrees of freedom`],
    ['Cg', fmt(r.cg, 4), `(${fmt(st.K)}/100 × tolerance) / (L × s)`],
    ['Cgk', fmt(r.cgk, 4), `(${fmt(st.K)}/200 × tolerance − |bias|) / (L × s / 2)`],
    ['%Var (repeatability)', pct(r.pctRep), 'K / Cg'],
    ['%Var (repeatability and bias)', r.pctRepBias == null ? 'not defined' : pct(r.pctRepBias), 'K / Cgk'],
    ['Resolution, % of tolerance', r.resPct == null ? 'add the resolution' : pct(r.resPct), '100 × resolution / tolerance (5% or less)'],
  ], ['Cg', 'Cgk']));
  out.append(el('p', `Tolerance ${fmt(st.tolerance)}, reference ${fmt(st.reference, 8)}, K = ${fmt(st.K)}%, L = ${fmt(st.L)}.`, 'small'));
  if (!quiet) reveal(v);
}

const settings = () => ({ reference: $('ref').value, tolerance: $('tol').value, usl: $('usl').value, lsl: $('lsl').value, K: $('K').value, L: $('L').value, resolution: $('res').value });
const run = (opts) => render(analyze($('data').value, settings()), opts);

$('calc').addEventListener('submit', (e) => { e.preventDefault(); run(); });
for (const id of FIELDS) $(id).addEventListener('change', () => { if ($('data').value.trim() && $('ref').value.trim()) run(); });
$('data').addEventListener('paste', () => setTimeout(() => { if ($('ref').value.trim()) run(); }, 0));
$('ex').addEventListener('click', () => {
  $('data').value = EXAMPLE;
  $('ref').value = EXAMPLE_SETTINGS.reference; $('tol').value = EXAMPLE_SETTINGS.tolerance; $('usl').value = ''; $('lsl').value = '';
  $('K').value = EXAMPLE_SETTINGS.K; $('L').value = EXAMPLE_SETTINGS.L; $('res').value = EXAMPLE_SETTINGS.resolution;
  run();
});
let rz = 0;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (last && chartW() !== drawnW) render(last, { quiet: true }); }, 150); });
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',')], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'type-1-gage-study-results.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
