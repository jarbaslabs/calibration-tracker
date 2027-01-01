// Page wiring for the process capability (Cp, Cpk) calculator. Everything runs in the browser; nothing is stored or sent.
// User data only ever reaches the DOM through textContent / setAttribute, never as markup.
import { analyze, resultsCSV, verdictText, histogram, fmt, fmtPPM, EXAMPLE, EXAMPLE_SETTINGS } from './capability.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };
const FIELDS = ['lsl', 'usl', 'target', 'sub', 'method'];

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

function chart(r) {
  // Histogram with LSL/USL (red dashed), target (green) and the normal curves (within: dashed, overall: solid).
  const st = r.settings, sw = r.within.sigma;
  const W = chartW(), H = 240, L = 8, R = 8, T = 22, B = 26;
  let lo = Math.min(r.min, st.lsl ?? Infinity, r.mean - 3.5 * Math.max(sw, r.s));
  let hi = Math.max(r.max, st.usl ?? -Infinity, r.mean + 3.5 * Math.max(sw, r.s));
  const pad = (hi - lo) * 0.03 || 1; lo -= pad; hi += pad;
  const h = histogram(r.values, r.min, r.max + (r.max - r.min) * 1e-9);
  const x0 = r.min;
  const x = (v) => L + (W - L - R) * (v - lo) / (hi - lo);
  const dens = (v, s) => Math.exp(-((v - r.mean) ** 2) / (2 * s * s)) / (s * 2.5066282746310002);
  const scale = r.n * h.w; // density -> expected count per bin
  const maxY = Math.max(...h.counts, scale * dens(r.mean, Math.min(sw, r.s))) || 1;
  const y = (c) => H - B - (H - T - B) * c / maxY;
  const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img',
    'aria-label': `Histogram of ${r.n} measurements with the specification limits; ${r.outside} outside the specification` });
  h.counts.forEach((c, i) => {
    if (!c) return;
    const a = x(x0 + i * h.w), b = x(x0 + (i + 1) * h.w);
    s.append(svgEl('rect', { x: a + 0.5, y: y(c), width: Math.max(1, b - a - 1), height: H - B - y(c), fill: '#c9d8ec', stroke: '#1d4f91', 'stroke-width': 0.6 }));
  });
  const curve = (sd, dash) => {
    let d = '';
    for (let i = 0; i <= 120; i++) { const v = lo + (hi - lo) * i / 120; d += (d ? 'L' : 'M') + x(v).toFixed(1) + ' ' + y(scale * dens(v, sd)).toFixed(1); }
    s.append(svgEl('path', { d, fill: 'none', stroke: '#0f3d3e', 'stroke-width': 1.6, ...(dash ? { 'stroke-dasharray': '5 4' } : {}) }));
  };
  curve(r.s, false); curve(sw, true);
  const vline = (v, color, label, dash) => {
    const xx = x(v);
    s.append(svgEl('line', { x1: xx, x2: xx, y1: T - 4, y2: H - B, stroke: color, 'stroke-width': 2, ...(dash ? { 'stroke-dasharray': '6 4' } : {}) }));
    const anchor = xx < 60 ? 'start' : xx > W - 60 ? 'end' : 'middle';
    s.append(svgEl('text', { x: xx, y: 13, 'text-anchor': anchor, fill: color }, label));
  };
  if (st.lsl != null) vline(st.lsl, '#b3261e', 'LSL ' + fmt(st.lsl, 6), true);
  if (st.usl != null) vline(st.usl, '#b3261e', 'USL ' + fmt(st.usl, 6), true);
  if (st.target != null) vline(st.target, '#1e6b3a', 'Target', false);
  s.append(svgEl('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: '#555', 'stroke-width': 1 }));
  s.append(svgEl('text', { x: L, y: H - 8 }, fmt(lo, 5))); s.append(svgEl('text', { x: W - R, y: H - 8, 'text-anchor': 'end' }, fmt(hi, 5)));
  const fig = el('figure'); fig.append(s);
  fig.append(el('figcaption', 'Bars: your measurements. Red dashed: spec limits. Solid curve: normal with the overall standard deviation (Pp, Ppk). Dashed curve: normal with the within standard deviation (Cp, Cpk).', 'small'));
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
  const vt = verdictText(r), w = r.within, o = r.overall;
  const v = el('div', null, 'verdict ' + vt.key);
  const big = el('p', null, 'big');
  big.append(el('strong', vt.head), `. Cpk = ${fmt(w.k, 3)}, Ppk = ${fmt(o.k, 3)}`);
  v.append(big, el('p', vt.why), el('p', vt.ci, 'small'));
  out.append(v);
  $('msg').replaceChildren(el('span', big.textContent + '. ' + vt.ci, 'sr'));
  for (const n of r.notes) out.append(el('p', n, 'note'));
  out.append(chart(r));
  const ci = r.cpkCI, pci = r.ppkCI;
  out.append(table(['Statistic', 'Value', 'How'], [
    ['n', String(r.n), r.settings.subgroups ? `${r.subgroupCount} subgroups` : 'individual values'],
    ['Mean', fmt(r.mean, 8), 'average of all values'],
    ['Overall standard deviation', fmt(r.s, 5), 'sample, n − 1 (for Pp, Ppk)'],
    ['Within standard deviation', fmt(w.sigma, 5), w.label + ' (for Cp, Cpk)'],
    ['Cp', w.p == null ? 'needs LSL and USL' : fmt(w.p), '(USL − LSL) / 6σ within'],
    ['Cpk', fmt(w.k), 'min(Cpu, Cpl)'],
    ['Cpk 95% CI', ci ? `${fmt(ci.lo, 3)} to ${fmt(ci.hi, 3)}` : '–', 'Bissell approximation'],
    ['Cpu', w.up == null ? 'no USL' : fmt(w.up), '(USL − mean) / 3σ within'],
    ['Cpl', w.lo == null ? 'no LSL' : fmt(w.lo), '(mean − LSL) / 3σ within'],
    ['Pp', o.p == null ? 'needs LSL and USL' : fmt(o.p), '(USL − LSL) / 6s overall'],
    ['Ppk', fmt(o.k), 'min(Ppu, Ppl), overall s'],
    ['Ppk 95% CI', pci ? `${fmt(pci.lo, 3)} to ${fmt(pci.hi, 3)}` : '–', 'Bissell approximation'],
    ['Cpm', r.settings.target == null ? 'add a target' : fmt(r.cpm), 'min(T − LSL, USL − T) / 3√(Σ(x − T)² / (n − 1))'],
    ['Expected PPM out of spec, within', fmtPPM(w.ppm), `below LSL ${fmtPPM(w.ppmBelow)}, above USL ${fmtPPM(w.ppmAbove)} (normal model)`],
    ['Expected PPM out of spec, overall', fmtPPM(o.ppm), `below LSL ${fmtPPM(o.ppmBelow)}, above USL ${fmtPPM(o.ppmAbove)} (normal model)`],
    ['Observed out of spec', `${r.outside} of ${r.n}`, 'counted in your data'],
    ['Sigma level (Z.bench, within)', fmt(w.zbench, 3), `Z of the total within PPM; with the 1.5 shift some tables use: ${fmt(w.zbench + 1.5, 3)}`],
    ['Z.bench, overall', fmt(o.zbench, 3), 'Z of the total overall PPM'],
  ], ['Cpk', 'Ppk']));
  if (!quiet) reveal(v);
}

const settings = () => ({ lsl: $('lsl').value, usl: $('usl').value, target: $('target').value, subgroups: $('sub').checked, method: $('method').value });
const run = (opts) => render(analyze($('data').value, settings()), opts);
const syncMethod = () => { $('method-row').hidden = !$('sub').checked; };

$('calc').addEventListener('submit', (e) => { e.preventDefault(); run(); });
for (const id of FIELDS) $(id).addEventListener('change', () => { syncMethod(); if ($('data').value.trim() && ($('lsl').value.trim() || $('usl').value.trim())) run({ quiet: true }); });
$('data').addEventListener('paste', () => setTimeout(() => { if ($('lsl').value.trim() || $('usl').value.trim()) run(); }, 0));
$('ex').addEventListener('click', () => {
  $('data').value = EXAMPLE;
  $('lsl').value = EXAMPLE_SETTINGS.lsl; $('usl').value = EXAMPLE_SETTINGS.usl; $('target').value = EXAMPLE_SETTINGS.target;
  $('sub').checked = EXAMPLE_SETTINGS.subgroups; $('method').value = EXAMPLE_SETTINGS.method; syncMethod();
  run();
});
syncMethod();
let rz = 0;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (last && chartW() !== drawnW) render(last, { quiet: true }); }, 150); });
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',')], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'process-capability-results.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
