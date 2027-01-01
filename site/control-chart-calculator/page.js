// Page wiring for the control chart calculator. Everything runs in the browser; nothing is stored or sent.
// User data only ever reaches the DOM through textContent / setAttribute, never as markup.
import { analyze, resultsCSV, verdictText, signals, fmt, fix, CHART_NAME, EXAMPLE, EXAMPLE_SETTINGS } from './control.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };

let last = null, drawnW = 0;
const chartW = () => Math.max(300, Math.min(720, $('out').clientWidth || 640));

function table(headers, rows, cls = 'grr') {
  const t = el('table', null, cls);
  const tr = el('tr'); for (const h of headers) tr.append(el('th', h)); const th = el('thead'); th.append(tr); t.append(th);
  const tb = el('tbody');
  for (const r of rows) { const row = el('tr'); r.forEach((c, i) => { const td = el('td', c); td.setAttribute('data-label', headers[i]); row.append(td); }); tb.append(row); }
  t.append(tb);
  const w = el('div', null, 'table-wrap'); w.append(t); return w;
}

function panel(c, r, zones) {
  // One control chart: points joined by a line, CL solid, UCL/LCL red dashed, 1 and 2 sigma zones faint, flagged points red.
  const W = chartW(), H = 210, L = 8, R = 86, T = 14, B = 22;
  const pts = c.points.map((v, i) => [i, v]).filter(([, v]) => v != null);
  let lo = Math.min(c.lcl, ...(c.lclAt || []), ...pts.map((p) => p[1])), hi = Math.max(c.ucl, ...(c.uclAt || []), ...pts.map((p) => p[1]));
  const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const N = c.points.length;
  const x = (i) => L + (W - L - R) * (N === 1 ? 0.5 : i / (N - 1));
  const y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  const flagged = c.rules.byPoint;
  const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img',
    'aria-label': `${c.name} chart: ${pts.length} points, ${c.uclAt ? `limits vary by subgroup size; at n = ${r.n}: ` : ''}center line ${fmt(c.cl)}, upper limit ${fmt(c.ucl)}, lower limit ${fmt(c.lcl)}; ${flagged.size} point(s) flagged` });
  const hline = (v, color, dash, label, width = 1.5) => {
    s.append(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: color, 'stroke-width': width, ...(dash ? { 'stroke-dasharray': dash } : {}) }));
    if (label) s.append(svgEl('text', { x: W - R + 4, y: y(v) + 4, fill: color }, label));
  };
  const dp = r.dp;
  // Unequal subgroup sizes: limits are steps, each level spanning its subgroup (half-way to the neighbours).
  // risers=false draws each level as its own short segment (CL and zones), so it never reads as a second data line.
  const step = (vals, color, dash, label, width = 1.5, risers = true) => {
    let p = '';
    vals.forEach((v, i) => {
      const a = i === 0 ? L : (x(i - 1) + x(i)) / 2, b = i === N - 1 ? W - R : (x(i) + x(i + 1)) / 2;
      p += (p && risers ? 'L' : 'M') + a.toFixed(1) + ' ' + y(v).toFixed(1) + 'L' + b.toFixed(1) + ' ' + y(v).toFixed(1);
    });
    s.append(svgEl('path', { d: p, fill: 'none', stroke: color, 'stroke-width': width, ...(dash ? { 'stroke-dasharray': dash } : {}) }));
    if (label) s.append(svgEl('text', { x: W - R + 4, y: y(vals[N - 1]) + 4, fill: color }, label));
  };
  if (c.uclAt) {
    const last = N - 1;
    if (zones) for (const k of [1, 2, -1, -2]) step(c.zoneAt.map((z, i) => c.clAt[i] + k * z), '#c4ccd4', '2 3', null, 1, false);
    step(c.uclAt, '#b3261e', '6 4', 'UCL ' + fix(c.uclAt[last], dp));
    step(c.clAt, '#0f3d3e', null, 'CL ' + fix(c.clAt[last], dp), 1, false);
    if (c.lclAt.some((v) => v > 0) || c.short === 'X̄') step(c.lclAt, '#b3261e', '6 4', 'LCL ' + fix(c.lclAt[last], dp));
  } else {
    if (zones) {
      const sg = (c.ucl - c.cl) / 3;
      for (const k of [1, 2, -1, -2]) hline(c.cl + k * sg, '#c4ccd4', '2 3', null, 1);
    }
    hline(c.ucl, '#b3261e', '6 4', 'UCL ' + fix(c.ucl, dp));
    hline(c.cl, '#0f3d3e', null, 'CL ' + fix(c.cl, dp));
    if (c.lcl > 0 || c.short === 'I' || c.short === 'X̄') hline(c.lcl, '#b3261e', '6 4', 'LCL ' + fix(c.lcl, dp));
  }
  let d = ''; for (const [i, v] of pts) d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1);
  s.append(svgEl('path', { d, fill: 'none', stroke: '#1d4f91', 'stroke-width': 1.2 }));
  for (const [i, v] of pts) {
    const bad = flagged.has(i);
    const dot = svgEl('circle', { cx: x(i), cy: y(v), r: bad ? 4.5 : 2.8, fill: bad ? '#b3261e' : '#1d4f91' });
    dot.append(svgEl('title', {}, `${r.chart === 'imr' ? 'Value' : 'Subgroup'} ${i + 1}: ${fmt(v)}${bad ? ' (rule ' + flagged.get(i).join(', ') + ')' : ''}`));
    s.append(dot);
    // Rule number above the dot, or below it when it would sit on the UCL line; white halo keeps it readable over lines.
    if (bad) s.append(svgEl('text', { x: i === N - 1 && N > 1 ? x(i) - 5 : x(i), y: Math.abs(y(v) - 7 - y(c.uclAt ? c.uclAt[i] : c.ucl)) < 8 ? y(v) + 15 : y(v) - 7, 'text-anchor': i === N - 1 && N > 1 ? 'end' : 'middle', fill: '#b3261e', class: 'rule' }, flagged.get(i).join(',')));
  }
  s.append(svgEl('text', { x: L, y: H - 6 }, '1')); s.append(svgEl('text', { x: W - R, y: H - 6, 'text-anchor': 'end' }, String(N)));
  const fig = el('figure'); fig.append(el('figcaption', `${c.name} chart`, 'chart-title')); fig.append(s);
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
  if (!r.ok) {
    // Input error: message in role=alert, focus back on the textarea so the user can fix the data at once.
    // Shown right under the textarea (not in #out, below the fold on phones), so the fix is in view where focus lands.
    document.getElementById('err-msg')?.remove();
    const e = el('p', r.error, 'err'); e.id = 'err-msg'; e.setAttribute('role', 'alert'); $('data').after(e);
    $('data').setAttribute('aria-describedby', 'err-msg');
    if (!quiet) { $('data').focus(); }
    return;
  }
  document.getElementById('err-msg')?.remove();
  $('data').removeAttribute('aria-describedby');
  if (r.settings.chart === 'imr' && $('sub').checked) { $('sub').checked = false; syncChart(); } // the form tells the truth after the I-MR fallback
  const vt = verdictText(r), t = r.top, b = r.bottom, k = r.k;
  const v = el('div', null, 'verdict ' + vt.key);
  const big = el('p', null, 'big');
  big.append(el('strong', vt.head), `. ${CHART_NAME[r.chart]}, ${r.count} ${r.chart === 'imr' ? 'values' : 'subgroups of ' + (r.vary ? `${Math.min(...r.sizes)} to ${Math.max(...r.sizes)}` : r.n)}`);
  v.append(big, el('p', vt.why));
  out.append(v);
  $('msg').replaceChildren(el('span', big.textContent + '. ' + vt.why, 'sr'));
  for (const n of r.notes) out.append(el('p', n, 'note'));
  out.append(panel(t, r, true), panel(b, r, false));
  out.append(el('p', 'Red dashed: control limits (3 sigma). Grey dotted: 1 and 2 sigma zones. Red points: a rule is broken (number = rule). Hover or tap a point for its value.', 'small'));
  const sig = signals(r, (v) => fix(v, r.dp));
  if (sig.length) {
    out.append(el('h3', `Out-of-control signals (${sig.length})`));
    const ul = el('ul', null, 'signals'); for (const s of sig) ul.append(el('li', s.text)); out.append(ul);
  }
  const cst = r.chart === 'imr' ? `d2 = ${fmt(k.d2, 4)}, D4 = ${fmt(k.D4, 4)} (moving range of 2)`
    : r.chart === 'xbar-s' ? `n = ${r.n}: c4 = ${fmt(k.c4, 4)}, A3 = ${fmt(k.A3, 4)}, B3 = ${fmt(k.B3, 4)}, B4 = ${fmt(k.B4, 4)}`
    : `n = ${r.n}: d2 = ${fmt(k.d2, 4)}, A2 = ${fmt(k.A2, 4)}, D3 = ${fmt(k.D3, 4)}, D4 = ${fmt(k.D4, 4)}`;
  const bar = r.chart === 'imr' ? 'MR̄' : b.short + '̄';
  const dp = r.dp;
  if (r.vary) {
    // One row per chart and subgroup size: the limits of every subgroup of that size (the CSV has them per subgroup).
    const rows = [];
    for (const m of [...new Set(r.sizes)].sort((a, b2) => a - b2)) {
      const i = r.sizes.indexOf(m), cnt = r.sizes.filter((v) => v === m).length;
      rows.push([`${t.name}, n = ${m} (${cnt} subgroup${cnt > 1 ? 's' : ''})`, fix(t.lclAt[i], dp), fix(t.clAt[i], dp), fix(t.uclAt[i], dp)]);
    }
    for (const m of [...new Set(r.sizes)].sort((a, b2) => a - b2)) {
      const i = r.sizes.indexOf(m);
      rows.push([`${b.name}, n = ${m}`, fix(b.lclAt[i], dp), fix(b.clAt[i], dp), fix(b.uclAt[i], dp)]);
    }
    out.append(table(['Chart', 'LCL', 'CL', 'UCL'], rows, 'lim'));
  } else out.append(table(['Chart', 'LCL', 'CL', 'UCL'], [
    [t.name, fix(t.lcl, dp), fix(t.cl, dp), fix(t.ucl, dp)],
    [b.name, fix(b.lcl, dp), fix(b.cl, dp), fix(b.ucl, dp)],
  ], 'lim'));
  if (r.vary) out.append(el('p', `Subgroup sizes differ, so each subgroup has its own limits: X-bar CL ± 3σ/√n, and ${b.short} limits from ${r.chart === 'xbar-s' ? 'c4(n)' : 'd2(n) and d3(n)'} for its own n. Estimated within sigma = weighted average of ${r.chart === 'xbar-s' ? 'S / c4(n)' : 'R / d2(n)'} (Minitab's default) = ${fmt(r.sigma, 5)}. Per-subgroup limits are in the CSV. The numbers at the right of each chart are for the last subgroup (n = ${r.sizes[r.sizes.length - 1]}).`, 'small'));
  else out.append(el('p', `Constants for ${cst}. Estimated within sigma = ${r.chart === 'imr' ? 'MR̄ / d2' : r.chart === 'xbar-s' ? 'S̄ / c4' : 'R̄ / d2'} = ${fmt(r.sigma, 5)} (${bar} = ${fmt(b.cl, 5)}).`, 'small'));
  if (!quiet) reveal(v);
}

const settings = () => ({ subgroups: $('sub').checked, chart: $('chart').value });
const run = (opts) => render(analyze($('data').value, settings()), opts);
const syncChart = () => { $('chart-row').hidden = !$('sub').checked; };

$('calc').addEventListener('submit', (e) => { e.preventDefault(); run(); });
for (const id of ['sub', 'chart']) $(id).addEventListener('change', () => { syncChart(); if ($('data').value.trim()) run({ quiet: true }); });
$('data').addEventListener('paste', () => setTimeout(() => run(), 0));
$('ex').addEventListener('click', () => {
  $('data').value = EXAMPLE;
  $('sub').checked = EXAMPLE_SETTINGS.subgroups; $('chart').value = EXAMPLE_SETTINGS.chart; syncChart();
  run();
});
syncChart();
let rz = 0;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (last && chartW() !== drawnW) render(last, { quiet: true }); }, 150); });
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',')], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'control-chart-results.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
