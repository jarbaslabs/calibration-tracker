// Page wiring for the TUR & TAR calculator. Everything runs in the browser; nothing is stored or sent.
// User data only ever reaches the DOM through textContent / setAttribute, never as markup.
import { analyze, resultsCSV, fmt, ratio, pct, DECISION_TEXT, EXAMPLE, parseHandoff, handoffMessage } from './tur.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };
const FIELDS = ['tolMode', 'nominal', 'tol', 'lsl', 'usl', 'units', 'uMode', 'unc', 'k', 'acc', 'target', 'gbMethod', 'r', 'eopr', 'measured'];

let last = null, drawnW = 0, live = false;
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

function zoneChart(r) {
  // Tolerance band, guard bands (orange), acceptance zone (green), conditional fail zones and the reading.
  const p = r.inputs, W = chartW(), H = 86, L = 10, R = 10;
  let lo = p.lsl - Math.max(r.w, p.span * 0.15), hi = p.usl + Math.max(r.w, p.span * 0.15);
  if (r.decision) { const m = (hi - lo) * 0.05; lo = Math.min(lo, r.decision.y - m); hi = Math.max(hi, r.decision.y + m); }
  const x = (v) => L + (W - L - R) * (v - lo) / (hi - lo);
  const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img',
    'aria-label': r.empty ? 'Tolerance band; the acceptance zone is empty' : `Tolerance ${fmt(p.lsl)} to ${fmt(p.usl)}, acceptance ${fmt(r.al)} to ${fmt(r.ah)}` });
  const band = (a, b, fill) => { if (b > a) s.append(svgEl('rect', { x: x(a), y: 20, width: Math.max(1, x(b) - x(a)), height: 26, fill })); };
  band(p.lsl - r.w, p.lsl, '#f3c6c2'); band(p.usl, p.usl + r.w, '#f3c6c2');
  band(p.lsl, p.usl, '#ffe2bf');
  if (!r.empty) band(r.al, r.ah, '#c9e7d3');
  for (const v of [p.lsl, p.usl]) s.append(svgEl('line', { x1: x(v), x2: x(v), y1: 14, y2: 52, stroke: '#1b2222', 'stroke-width': 2 }));
  s.append(svgEl('text', { x: x(p.lsl), y: 66, 'text-anchor': 'middle' }, fmt(p.lsl)));
  s.append(svgEl('text', { x: x(p.usl), y: 66, 'text-anchor': 'middle' }, fmt(p.usl)));
  if (r.decision) {
    const xv = x(r.decision.y);
    s.append(svgEl('path', { d: `M${xv - 6} 6 L${xv + 6} 6 L${xv} 16 Z`, fill: '#1d4f91' }));
    s.append(svgEl('line', { x1: xv, x2: xv, y1: 16, y2: 50, stroke: '#1d4f91', 'stroke-width': 2 }));
  }
  const fig = el('figure'); fig.append(s);
  fig.append(el('figcaption', 'Black lines: tolerance limits. Green: acceptance zone (pass). Orange: guard band inside the tolerance (conditional pass). Red: guard band outside the tolerance (conditional fail). Blue marker: your reading.', 'small'));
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
  const p = r.inputs, un = p.units ? ' ' + p.units : '';
  const v = el('div', null, 'verdict ' + (r.meetsTur ? 'good' : 'bad'));
  const big = el('p', null, 'big');
  big.append(el('strong', `TUR ${ratio(r.tur)}`), r.meetsTur ? ` meets ${fmt(p.target, 4)}:1` : ` is below ${fmt(p.target, 4)}:1`);
  v.append(big);
  if (r.tar != null) v.append(el('p', `TAR ${ratio(r.tar)}: ${r.meetsTar ? 'meets' : 'below'} ${fmt(p.target, 4)}:1 (standard accuracy only).`));
  v.append(el('p', r.empty ? 'Acceptance zone: empty (the guard band covers the whole tolerance).' : `Acceptance limits: ${fmt(r.al)} to ${fmt(r.ah)}${un} (guard band w = ${fmt(r.w)}${un}).`));
  out.append(v);
  let srText = big.textContent + '. ';
  if (r.decision) {
    const d = r.decision, res = d.result;
    const dv = el('div', null, 'verdict ' + (res === 'pass' ? 'good' : (res === 'fail' || res === 'conditional fail') ? 'bad' : 'mid'));
    const db = el('p', null, 'big');
    db.append(el('strong', DECISION_TEXT[res]), ` for the reading ${fmt(d.y)}${un}`);
    dv.append(db, el('p', `Chance the true value is inside the tolerance: ${pct(d.pIn)} (normal, u = ${fmt(p.u)}). Error from nominal: ${fmt(d.error)}${un}.`, 'small'));
    out.append(dv);
    srText += db.textContent + '.';
  }
  $('msg').replaceChildren(el('span', srText, 'sr'));
  for (const n of r.notes) out.append(el('p', n, 'note'));
  out.append(zoneChart(r));
  const gbName = p.gb === 'none' ? 'none (simple acceptance)' : p.gb === 'dobbert' ? `managed, M = ${fmt(r.M, 4)}` : `ILAC-G8, r = ${fmt(r.r)}`;
  const rows = [
    ['Tolerance', `${fmt(p.lsl)} to ${fmt(p.usl)}${un}`, `span ${fmt(p.span)}`],
    ['Standard uncertainty u', fmt(p.u) + un, p.uMode === 'U' ? `U / k = ${fmt(p.uEntered)} / ${fmt(p.k)}` : 'as entered'],
    ['U95 (about 95%)', fmt(p.U95) + un, p.uMode === 'U' ? 'U as entered' : '2 × u'],
    ['TUR', ratio(r.tur), '(USL − LSL) / (2 × U95)'],
    ['TAR', r.tar == null ? 'add the standard accuracy' : ratio(r.tar), '(USL − LSL) / (2 × standard accuracy)'],
    ['Guard band w', fmt(r.w) + un, gbName],
    ['Acceptance limits', r.empty ? 'empty' : `${fmt(r.al)} to ${fmt(r.ah)}${un}`, 'LSL + w to USL − w'],
  ];
  if (r.risk) rows.push(
    ['False accept risk (PFA)', pct(r.risk.pfa), `global, EOPR ${fmt(p.eopr, 4)}%; Z540.3 target 2% or less`],
    ['False reject risk (PFR)', pct(r.risk.pfr), 'in tolerance but outside the acceptance limits'],
  );
  out.append(table(['Result', 'Value', 'How'], rows, ['TUR', 'Acceptance limits']));
  if (r.risk) out.append(el('p', `PFA ${r.risk.pfa <= 0.02 ? 'is at or below' : 'is above'} the 2% Z540.3 target. Assumes normal true values centred on nominal, spread ${fmt(r.risk.sp)}${un}, and normal measurement error.`, 'small'));
  if (!quiet) reveal(v);
}

const form = () => Object.fromEntries(FIELDS.map((id) => [id === 'unc' ? 'unc' : id, $(id).value]));
const run = (opts) => render(analyze(form()), opts);

function syncModes() {
  const lim = $('tolMode').value === 'limits';
  for (const l of document.querySelectorAll('[data-mode]')) l.hidden = l.dataset.mode !== (lim ? 'limits' : 'sym');
  $('lim-hint').hidden = !lim;
  const std = $('uMode').value === 'u';
  $('k-l').hidden = std;
  $('unc-l').textContent = std ? 'Standard uncertainty u' : 'Expanded uncertainty U';
  $('r-l').hidden = $('gbMethod').value !== 'ilac';
}

$('calc').addEventListener('submit', (e) => { e.preventDefault(); live = true; run(); });
for (const id of ['tolMode', 'uMode', 'gbMethod']) $(id).addEventListener('change', syncModes);
for (const id of FIELDS) $(id).addEventListener('change', () => { if (live) run({ quiet: true }); });
$('ex').addEventListener('click', () => {
  for (const [k, v] of Object.entries(EXAMPLE)) if ($(k)) $(k).value = v;
  syncModes(); live = true; run();
});
syncModes();
// Pre-fill from a link (the uncertainty calculator makes them) (#U=&k=&units=); only parsed numbers reach the inputs.
function handoff() {
  const h = parseHandoff(location.hash);
  if (!h) return;
  $('uMode').value = 'U'; $('unc').value = h.unc; $('k').value = h.k;
  if (h.units && !$('units').value) $('units').value = h.units;
  syncModes();
  history.replaceState(null, '', location.pathname + location.search);
  $('msg').textContent = handoffMessage(h);
  $('nominal').focus();
}
handoff();
addEventListener('hashchange', handoff);
let rz = 0;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (last && chartW() !== drawnW) render(last, { quiet: true }); }, 150); });
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',')], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'tur-calculator-results.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
