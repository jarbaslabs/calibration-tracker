// Page wiring for the gage linearity and bias study calculator. Everything runs in the browser; nothing is stored or sent.
// User data only ever reaches the DOM through textContent / setAttribute, never as markup.
import { analyze, resultsCSV, verdictText, fmt, fmtP, EXAMPLE, EXAMPLE_SETTINGS } from './linearity.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };
const pct = (v) => (v == null ? '–' : fmt(v, 3) + '%');

let last = null, drawnW = 0;
const chartW = () => Math.max(300, Math.min(720, $('out').clientWidth || 640));

function table(headers, rows, keys = [], cls = '') {
  const t = el('table', null, 'grr' + (cls ? ' ' + cls : ''));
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

function scatter(r) {
  // Every bias against its reference, the average bias per reference, the fitted line, its 95% band and bias = 0.
  const W = chartW(), H = 276, L = 64, R = 12, T = 22, B = 44;
  const x0 = r.xmin, x1 = r.xmax, xp = (x1 - x0) * 0.06 || 1;
  const xs = [x0 - xp, x1 + xp];
  const band = [];
  for (let i = 0; i <= 60; i++) { const x = xs[0] + (xs[1] - xs[0]) * i / 60, f = r.constant + r.slope * x, h = r.band(x); band.push([x, f - h, f + h]); }
  let lo = 0, hi = 0;
  for (const g of r.groups) for (const z of g.values) { const b = z - g.reference; if (b < lo) lo = b; if (b > hi) hi = b; }
  for (const [, a, b] of band) { lo = Math.min(lo, a); hi = Math.max(hi, b); }
  const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
  const X = (x) => L + (W - L - R) * (x - xs[0]) / (xs[1] - xs[0]);
  const Y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img',
    'aria-label': `Bias against reference value for ${r.n} measurements at ${r.g} references; fitted slope ${fmt(r.slope)}` });
  const path = (pts) => pts.map(([x, y], i) => (i ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(y).toFixed(1)).join('');
  s.append(svgEl('path', { d: path(band.map(([x, a]) => [x, a])), fill: 'none', stroke: '#9a4d00', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
  s.append(svgEl('path', { d: path(band.map(([x, , b]) => [x, b])), fill: 'none', stroke: '#9a4d00', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
  s.append(svgEl('line', { x1: L, x2: W - R, y1: Y(0), y2: Y(0), stroke: '#555', 'stroke-width': 1.5, 'stroke-dasharray': '2 3' }));
  s.append(svgEl('text', { x: 2, y: Y(0) + 4 }, '0'));
  s.append(svgEl('text', { x: 2, y: T + 10 }, fmt(hi, 3))); s.append(svgEl('text', { x: 2, y: H - B }, fmt(lo, 3)));
  s.append(svgEl('line', { x1: X(xs[0]), x2: X(xs[1]), y1: Y(r.constant + r.slope * xs[0]), y2: Y(r.constant + r.slope * xs[1]), stroke: '#1e6b3a', 'stroke-width': 2 }));
  let drawn = 0;
  for (const g of r.groups) for (const z of g.values) { if (++drawn > 2000) break; s.append(svgEl('circle', { cx: X(g.reference), cy: Y(z - g.reference), r: 2.5, fill: '#1d4f91', 'fill-opacity': 0.6 })); }
  for (const q of r.refs) s.append(svgEl('rect', { x: X(q.reference) - 4, y: Y(q.avgBias) - 4, width: 8, height: 8, fill: '#b3261e' }));
  // One x label per reference value, centred, skipping any that would sit closer than 28 px to the last one drawn.
  let lastX = -Infinity;
  for (const q of [...r.refs].sort((a, b) => a.reference - b.reference)) {
    const x = X(q.reference);
    if (x - lastX < 28) continue;
    s.append(svgEl('text', { x: x.toFixed(1), y: H - B + 16, 'text-anchor': 'middle' }, fmt(q.reference, 4)));
    lastX = x;
  }
  s.append(svgEl('text', { x: (L + (W - R)) / 2, y: H - 4, 'text-anchor': 'middle', 'font-weight': 'bold' }, 'Reference value'));
  s.append(svgEl('text', { x: 2, y: 12, 'font-weight': 'bold' }, 'Bias'));
  const fig = el('figure'); fig.append(s);
  fig.append(el('figcaption', 'Bias (measurement − reference) against the reference value. Blue dots: each measurement. Red squares: average bias per reference. Solid green: fitted line. Orange dashed: its 95% confidence band. Grey dotted: bias = 0.', 'small'));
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
  const v = el('div', null, 'verdict ' + (r.linearityPresent || !r.zeroInBand ? 'bad' : 'good'));
  const big = el('p', null, 'big');
  big.append(el('strong', vt.head), `. %Linearity = ${pct(r.pctLinearity)}, average bias = ${fmt(r.avgBias)}`);
  v.append(big, el('p', vt.lin), el('p', vt.band), el('p', vt.bias, 'small'));
  out.append(v);
  $('msg').replaceChildren(el('span', big.textContent + '. ' + vt.lin, 'sr'));
  for (const n of r.notes) out.append(el('p', n, 'note'));
  out.append(scatter(r));
  out.append(el('h3', 'Gage linearity'));
  out.append(table(['Statistic', 'Value', 'Formula'], [
    ['Slope', fmt(r.slope), `SE ${fmt(r.seSlope, 4)}, t ${fmt(r.tSlope, 4)}, p ${fmtP(r.pSlope)}`],
    ['Constant', fmt(r.constant), `SE ${fmt(r.seConst, 4)}, t ${fmt(r.tConst, 4)}, p ${fmtP(r.pConst)}`],
    ['S', fmt(r.s), `spread around the line, ${r.df} degrees of freedom`],
    ['R-sq', r.rsq == null ? '–' : pct(100 * r.rsq), 'share of the bias variation explained by the line'],
    ['Linearity', r.linearity == null ? 'add the process variation' : fmt(r.linearity), '|slope| × process variation'],
    ['%Linearity', pct(r.pctLinearity), '100 × |slope|'],
  ], ['Slope', '%Linearity'], 'stack'));
  out.append(el('h3', 'Gage bias'));
  out.append(table(['Reference', 'n', 'Average bias', '%Bias', 'p'], [
    ['Average', String(r.n), fmt(r.avgBias), r.pctBias == null ? '–' : pct(r.pctBias), fmtP(r.pBias)],
    ...r.refs.map((q) => [fmt(q.reference, 8), String(q.m), fmt(q.avgBias), q.pctBias == null ? '–' : pct(q.pctBias), fmtP(q.p)]),
  ], ['Average'], 'num'));
  const how = r.method === 'range'
    ? `range method, Minitab's default: sigma = range / d2* per reference, and the average range of the ${r.g} references for the average (${fmt(r.dfBias, 3)} degrees of freedom, AIAG d2* table)`
    : `sample standard deviation method: the standard deviation per reference, pooled over all references for the average (${r.dfBias} degrees of freedom)`;
  out.append(el('p', `n = ${r.n} measurements at ${r.g} reference values. Bias p-values: two-sided t-tests, ${how}.`, 'small'));
  if (!quiet) reveal(v);
}

const run = (opts) => render(analyze($('data').value, { processVariation: $('pv').value, method: $('method').value }), opts);

$('calc').addEventListener('submit', (e) => { e.preventDefault(); run(); });
$('pv').addEventListener('change', () => { if ($('data').value.trim()) run(); });
$('method').addEventListener('change', () => { if ($('data').value.trim()) run(); });
$('data').addEventListener('paste', () => setTimeout(() => run(), 0));
$('ex').addEventListener('click', () => { $('data').value = EXAMPLE; $('pv').value = EXAMPLE_SETTINGS.processVariation; run(); });
let rz = 0;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (last && chartW() !== drawnW) render(last, { quiet: true }); }, 150); });
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',')], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'gage-linearity-and-bias-study-results.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
