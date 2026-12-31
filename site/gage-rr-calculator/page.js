// Page wiring for the Gage R&R calculator. Everything runs in the browser; nothing is stored or sent.
import { analyze, resultsCSV, summaryText, fmtP, fmtNum, EXAMPLE } from './gagerr.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };
const num = fmtNum;
const pct = (v) => (v == null ? '-' : v.toFixed(2) + '%');

let last = null;
let exampleTol = false; // true while #tol still holds the value Load example put there
let drawnW = 0;
// Charts are drawn at the real width (1 unit = 1 px) so the 13 px labels stay 13 px on phone and desktop.
const chartW = () => Math.max(300, Math.min(640, $('out').clientWidth || 640));

function table(headers, rows, keys = []) {
  const t = el('table', null, 'grr');
  const tr = el('tr'); for (const h of headers) tr.append(el('th', h)); const th = el('thead'); th.append(tr); t.append(th);
  const tb = el('tbody');
  for (const r of rows) {
    const row = el('tr'); if (keys.includes(r[0])) row.className = 'key';
    r.forEach((c, i) => { const td = el('td', c === '' ? '–' : c); if (i > 0) td.dataset.label = headers[i]; row.append(td); });
    tb.append(row);
  }
  t.append(tb);
  const w = el('div', null, 'table-wrap'); w.append(t); return w;
}

const SHORT = { 'Total Gage R&R': 'Total GRR', 'Repeatability (EV)': 'Repeat.', 'Reproducibility (AV)': 'Reprod.', 'Operator': 'Operator', 'Part × Operator': 'Part×Op', 'Part-to-part (PV)': 'Part-to-part' };

function bars(res) {
  // %Study Var (and %Tolerance) per source, horizontal bars with 10% and 30% guide lines.
  const src = res.rows.filter((r) => r.source !== 'Total variation (TV)');
  const W = chartW(), narrow = W < 420, L = narrow ? 118 : 170, rowH = 26, H = src.length * rowH + 30, maxV = Math.max(100, ...src.map((r) => r.pctTol ?? 0));
  const x = (v) => L + (W - L - 10) * Math.min(v, maxV) / maxV;
  const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img', 'aria-label': '%Study Var by source' + (res.tolerance ? ' and %Tolerance' : '') });
  for (const g of [10, 30]) { s.append(svgEl('line', { x1: x(g), x2: x(g), y1: 0, y2: H - 20, stroke: '#9aa', 'stroke-dasharray': '4 3' })); s.append(svgEl('text', { x: x(g) - 8, y: H - 6 }, g + '%')); }
  src.forEach((r, i) => {
    const y = i * rowH + 4;
    s.append(svgEl('text', { x: 0, y: y + 14 }, narrow ? (SHORT[r.source] ?? r.source) : r.source.replace(/ \((EV|AV|PV)\)/, '')));
    s.append(svgEl('rect', { x: L, y, width: Math.max(1, x(r.pctStudy) - L), height: res.tolerance ? 9 : 16, fill: '#1d4f91' }));
    if (res.tolerance) s.append(svgEl('rect', { x: L, y: y + 10, width: Math.max(1, x(r.pctTol) - L), height: 8, fill: '#9a4d00' }));
  });
  const fig = el('figure'); fig.append(s);
  fig.append(el('figcaption', res.tolerance ? 'Blue: %Study Var. Brown: %Tolerance. Dashed: 10% and 30% guide lines.' : 'Bars: %Study Var. Dashed: 10% and 30% guide lines.', 'small'));
  return fig;
}

function rangeChart(res) {
  // Range per part for each operator vs the UCL (Average & Range), the quick check for odd trials.
  const ar = res.ar; if (!ar.available) return null;
  const d = res.study.data, P = d.length, O = d[0].length;
  const ranges = d.map((row) => row.map((t) => Math.max(...t) - Math.min(...t)));
  const W = chartW(), H = 160, top = 18, bot = 24, maxR = Math.max(ar.ucl, ...ranges.flat()) * 1.1 || 1;
  const y = (v) => top + (H - top - bot) * (1 - v / maxR);
  const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img', 'aria-label': 'Range chart by operator' + (ar.outOfControl.length ? `, ${ar.outOfControl.length} above the control limit` : '') });
  const colW = (W - 20) / (P * O + O);
  const colors = ['#1d4f91', '#9a4d00', '#1e6b3a'];
  s.append(svgEl('line', { x1: 0, x2: W, y1: y(ar.ucl), y2: y(ar.ucl), stroke: '#b3261e', 'stroke-dasharray': '5 3' }));
  s.append(svgEl('text', { x: W - 80, y: y(ar.ucl) - 3 }, 'UCL ' + num(ar.ucl)));
  for (let j = 0; j < O; j++) {
    for (let i = 0; i < P; i++) {
      const cx = 10 + (j * (P + 1) + i) * colW;
      const out = ranges[i][j] > ar.ucl;
      const bw = Math.max(1, colW - 2);
      // Out of control: red AND a dark outline AND a ▲ marker, so it does not depend on color alone (WCAG 1.4.1).
      s.append(svgEl('rect', { x: cx, y: y(ranges[i][j]), width: bw, height: Math.max(0.5, y(0) - y(ranges[i][j])), fill: out ? '#b3261e' : colors[j % 3], ...(out ? { stroke: '#1b2222', 'stroke-width': 2 } : {}) }));
      if (out) s.append(svgEl('text', { x: cx + bw / 2, y: y(ranges[i][j]) - 3, 'text-anchor': 'middle' }, '▲'));
    }
    s.append(svgEl('text', { x: 10 + j * (P + 1) * colW, y: H - 6 }, String(res.study.operators[j]).slice(0, 14)));
  }
  const fig = el('figure'); fig.append(s);
  fig.append(el('figcaption', `Range of the trials for each part, grouped by operator. Red outlined bars marked ▲ are above the control limit (D4 × R̄): check those measurements.`, 'small'));
  return fig;
}

// Bring the result (or the error) into view and move focus to it; instant under reduced motion.
function reveal(target) {
  const out = $('out');
  if (out.getBoundingClientRect().top > innerHeight * 0.6) {
    out.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

function render(res, { quiet = false } = {}) {
  const out = $('out');
  out.replaceChildren();
  $('copy').hidden = $('csv').hidden = !res.ok;
  last = res.ok ? res : null;
  drawnW = chartW();
  if (!res.ok) { const e = el('p', res.error, 'err'); out.append(e); $('msg').replaceChildren(el('span', res.error, 'sr')); if (!quiet) reveal(e); return; }
  const v = el('div', null, 'verdict ' + res.verdict.level);
  const big = el('p', null, 'big');
  big.append(el('strong', res.verdict.label ?? { good: 'Acceptable', marginal: 'Marginal (10-30%)', bad: 'Unacceptable' }[res.verdict.level]), '. Gage R&R: ', el('strong', pct(res.grr.pctStudy)), ' of study variation');
  if (res.tolerance) big.append(', ', el('strong', pct(res.grr.pctTol)), ' of tolerance');
  big.append(`; ndc = ${Number.isFinite(res.ndc) ? res.ndc : '∞'}`);
  v.append(big, el('p', `Common guideline (AIAG MSA), on ${res.basis}: ${res.verdict.text} ${res.verdict.ndcText}`));
  if (res.tolerance) v.append(el('p', `Using tolerance = ${num(res.tolerance)} (USL − LSL) for %Tolerance.`, 'small'));
  else v.append(el('p', 'Add the tolerance (USL − LSL) above to also see %Tolerance.', 'small'));
  out.append(v);
  // Short summary for screen readers (the #msg live region); sighted users see the verdict box and the study note.
  $('msg').replaceChildren(el('span', big.textContent + '. ', 'sr'), res.study.note);
  for (const n of res.anova.notes) out.append(el('p', n, 'note'));

  out.append(el('h3', 'ANOVA method: variance components'));
  const cols = ['Source', 'Variance', '%Contribution', 'StdDev', `Study Var (${res.k} × SD)`, '%Study Var'];
  if (res.tolerance) cols.push('%Tolerance');
  const keys = ['Total Gage R&R'];
  out.append(table(cols, res.rows.map((r) => [r.source, num(r.variance), pct(r.contribution), num(r.sd), num(r.studyVar), pct(r.pctStudy), ...(res.tolerance ? [pct(r.pctTol)] : [])]), keys));
  out.append(bars(res));
  out.append(el('h3', 'ANOVA table'));
  out.append(table(['Source', 'DF', 'SS', 'MS', 'F', 'P'], res.anova.table.map((r) => [r.source, String(r.df), num(r.ss), num(r.ms), num(r.F), r.p == null ? '' : fmtP(r.p)])));

  out.append(el('h3', 'Average & Range method (AIAG)'));
  if (!res.ar.available) out.append(el('p', res.ar.reason, 'note'));
  else {
    out.append(table(cols, res.ar.rows.map((r) => [r.source, num(r.variance), pct(r.contribution), num(r.sd), num(r.studyVar), pct(r.pctStudy), ...(res.tolerance ? [pct(r.pctTol)] : [])]), keys));
    out.append(el('p', `EV = ${num(res.ar.EV)}, AV = ${num(res.ar.AV)}, GRR = ${num(res.ar.GRR)}, PV = ${num(res.ar.PV)}, TV = ${num(res.ar.TV)} (standard deviations); R̄ = ${num(res.ar.rbar)}, X̄diff = ${num(res.ar.xdiff)}, Rp = ${num(res.ar.rp)}; ndc = ${res.ar.ndc}.`, 'small'));
    for (const n of res.ar.notes) out.append(el('p', n, 'small'));
    if (res.ar.outOfControl.length) {
      const which = res.ar.outOfControl.slice(0, 12).map(([i, j]) => `part ${String(res.study.parts[i]).slice(0, 14)} / ${String(res.study.operators[j]).slice(0, 14)}`).join(', ');
      const more = res.ar.outOfControl.length > 12 ? `, and ${res.ar.outOfControl.length - 12} more` : '';
      out.append(el('p', `${res.ar.outOfControl.length} range(s) above the control limit (UCL = ${num(res.ar.ucl)}): ${which}${more}. Re-measure or check those readings before trusting the study.`, 'note'));
    }
    const rc = rangeChart(res); if (rc) out.append(rc);
  }
  if (!quiet) reveal(v);
}

function run() {
  render(analyze($('data').value, { tolerance: $('tol').value, k: $('k').value, alpha: $('alpha').value }));
}

$('calc').addEventListener('submit', (e) => { e.preventDefault(); run(); });
for (const id of ['tol', 'k', 'alpha']) $(id).addEventListener('change', () => { if ($('data').value.trim()) run(); });
$('data').addEventListener('paste', () => setTimeout(() => {
  // Own data pasted after the example: do not silently keep the example's tolerance.
  if (exampleTol && $('data').value !== EXAMPLE && $('tol').value === '0.5') { $('tol').value = ''; exampleTol = false; }
  run();
}, 0));
$('tol').addEventListener('input', () => { exampleTol = false; });
$('ex').addEventListener('click', () => { $('data').value = EXAMPLE; $('tol').value = '0.5'; exampleTol = true; run(); });
let rz = 0;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (last && chartW() !== drawnW) render(last, { quiet: true }); }, 150); });
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',')], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'gage-rr-results.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('copy').addEventListener('click', async () => {
  if (!last) return;
  try { await navigator.clipboard.writeText(summaryText(last)); $('msg').textContent = 'Summary copied.'; }
  catch { $('msg').textContent = 'Could not copy: your browser blocked the clipboard.'; }
});
