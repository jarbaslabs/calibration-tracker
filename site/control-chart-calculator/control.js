// Control chart calculator (X-bar R, X-bar S, I-MR) from pasted data. Pure functions, no DOM.
// Limits as in the AIAG SPC manual (2nd ed.) and Montgomery, Introduction to Statistical Quality Control:
//   X-bar R: CL = grand mean, UCL/LCL = CL +/- A2 Rbar; R chart UCL = D4 Rbar, LCL = D3 Rbar; sigma = Rbar / d2.
//   X-bar S: CL +/- A3 Sbar; S chart UCL = B4 Sbar, LCL = B3 Sbar; sigma = Sbar / c4.
//   I-MR:    CL +/- 3 MRbar / d2(2) (= 2.66 MRbar); MR chart UCL = D4(2) MRbar = 3.267 MRbar, LCL = 0.
//   A2 = 3/(d2 sqrt n), D3 = max(0, 1 - 3 d3/d2), D4 = 1 + 3 d3/d2, A3 = 3/(c4 sqrt n),
//   B3 = max(0, 1 - 3 sqrt(1 - c4^2)/c4), B4 = 1 + 3 sqrt(1 - c4^2)/c4.
// Run rules: Western Electric rules 1-4 (Western Electric Statistical Quality Control Handbook, 1956) on the X-bar or
// Individuals chart, with zones of 1/3 of the distance CL-UCL; rule 1 only on the R, S and MR charts.
import { formulaSafe } from '../calib.js';
import { parseData as parseNumbers, c4, D2 } from '../process-capability-calculator/capability.js';

export const LIMITS = { chars: 200_000, values: 10_000, subgroup: 25 };
export const GUIDE = { subgroups: 25, individuals: 20 };

// d3 for subgroup sizes 2..25: standard deviation of the range of n standard normals, by numerical integration
// (scipy.integrate.dblquad, 31/12/2026; see scripts/control-validate.py). AIAG tables print them rounded to 3 decimals.
export const D3C = [NaN, NaN, 0.8525024664, 0.8883680040, 0.8798082028, 0.8640819411, 0.8480396861, 0.8332053356, 0.8198314898, 0.8078342746, 0.7970506735, 0.7873146206, 0.7784783412, 0.7704162021, 0.7630230956, 0.7562114297, 0.7499080894, 0.7440517840, 0.7385908534, 0.7334814955, 0.7286863457, 0.7241733407, 0.7199148084, 0.7158867355, 0.7120681751, 0.7084407659];

/** All control chart constants for subgroup size n (2..25). */
export function constants(n) {
  if (!Number.isInteger(n) || n < 2 || n > LIMITS.subgroup) return null;
  const d2 = D2[n], d3 = D3C[n], k = c4(n), sq = Math.sqrt(n), e = 3 * Math.sqrt(1 - k * k) / k;
  return { n, d2, d3, c4: k, A2: 3 / (d2 * sq), D3: Math.max(0, 1 - 3 * d3 / d2), D4: 1 + 3 * d3 / d2,
    A3: 3 / (k * sq), B3: Math.max(0, 1 - e), B4: 1 + e };
}

export const RULES = {
  1: 'Rule 1: one point beyond the 3-sigma control limits',
  2: 'Rule 2: 2 of 3 points in a row beyond 2 sigma, same side',
  3: 'Rule 3: 4 of 5 points in a row beyond 1 sigma, same side',
  4: 'Rule 4: 8 points in a row on the same side of the center line',
};

const fail = (error) => ({ ok: false, error });

/** Pasted text -> rows of numbers (same parser as the Cpk calculator). */
export function parseData(text) {
  const r = parseNumbers(text);
  if (!r.ok && /At least 2 measurements/.test(r.error)) return fail('At least 2 values are needed (20 or more subgroups, or 20+ individual values, for useful control limits).');
  return r;
}

/**
 * Western Electric rules 1-4 on one series. Each flag goes on the point that completes the pattern, and only when that
 * point itself is in the zone (as Minitab marks its tests). Returns { 1: [i...], 2: [...], 3: [...], 4: [...] } with
 * 0-based indices, and byPoint: Map index -> [rule numbers].
 */
export function westernElectric(x, cl, sigma, rules = [1, 2, 3, 4]) {
  const z = x.map((v) => (v == null ? NaN : (v - cl) / sigma));
  const out = { 1: [], 2: [], 3: [], 4: [] };
  const on = new Set(rules);
  const count = (from, to, pred) => { let c = 0; for (let j = from; j <= to; j++) if (pred(z[j])) c++; return c; };
  for (let i = 0; i < z.length; i++) {
    if (Number.isNaN(z[i])) continue;
    if (on.has(1) && Math.abs(z[i]) > 3) out[1].push(i);
    for (const s of [1, -1]) {
      if (on.has(2) && i >= 2 && s * z[i] > 2 && count(i - 2, i, (v) => s * v > 2) >= 2 && !out[2].includes(i)) out[2].push(i);
      if (on.has(3) && i >= 4 && s * z[i] > 1 && count(i - 4, i, (v) => s * v > 1) >= 4 && !out[3].includes(i)) out[3].push(i);
      if (on.has(4) && i >= 7 && count(i - 7, i, (v) => s * v > 0) === 8 && !out[4].includes(i)) out[4].push(i);
    }
  }
  const byPoint = new Map();
  for (const r of [1, 2, 3, 4]) for (const i of out[r]) byPoint.set(i, [...(byPoint.get(i) || []), r]);
  return { ...out, byPoint };
}

function meanOf(a) { const v0 = a[0]; let d = 0; for (const v of a) d += v - v0; return v0 + d / a.length; }
function sdOf(a) { const m = meanOf(a); let s = 0; for (const v of a) s += (v - m) ** 2; return Math.sqrt(s / (a.length - 1)); }

/** Chart type from the form: 'xbar-r', 'xbar-s' or 'imr'. */
export function readSettings({ subgroups = false, chart = 'xbar-r' } = {}) {
  if (!subgroups) return { ok: true, chart: 'imr', subgroups: false };
  return { ok: true, chart: chart === 'xbar-s' ? 'xbar-s' : 'xbar-r', subgroups: true };
}

/** Whole chart on numbers. rows = subgroups (equal size) or [values] for I-MR. */
export function compute(rows, { chart }) {
  if (chart === 'imr') {
    const x = rows.flat();
    if (x.length < 2) return fail('At least 2 values are needed for a moving range.');
    const mr = [null]; for (let i = 1; i < x.length; i++) mr.push(Math.abs(x[i] - x[i - 1]));
    const mrBar = meanOf(mr.slice(1)), k = constants(2), sigma = mrBar / k.d2, cl = meanOf(x);
    const top = { name: 'Individuals', short: 'I', points: x, cl, ucl: cl + 3 * sigma, lcl: cl - 3 * sigma };
    const bottom = { name: 'Moving range', short: 'MR', points: mr, cl: mrBar, ucl: k.D4 * mrBar, lcl: 0 };
    return finish({ chart, n: 1, count: x.length, k, sigma, top, bottom, dispLabel: 'MR̄', values: x });
  }
  const sizes = rows.map((r) => r.length), n = sizes[0];
  if (rows.length < 2) return fail('At least 2 subgroups (rows) are needed. Untick "Each row is a subgroup" for an I-MR chart of single values.');
  if (!sizes.every((m) => m === n)) {
    const bad = sizes.findIndex((m) => m !== n);
    return fail(`Every subgroup must have the same number of values: row 1 has ${n}, row ${bad + 1} has ${sizes[bad]}. Fix or remove that row.`);
  }
  if (n < 2) return fail('Each row has only one value, so there are no subgroups. Untick "Each row is a subgroup" to get an I-MR chart.');
  if (n > LIMITS.subgroup) return fail(`Subgroups of 2 to ${LIMITS.subgroup} values are supported (here ${n}). For larger groups, split them or use X-bar S with smaller subgroups.`);
  const k = constants(n), means = rows.map(meanOf), cl = meanOf(means);
  let disp, dBar, sigma, A, Dlo, Dhi, short;
  if (chart === 'xbar-s') { disp = rows.map(sdOf); dBar = meanOf(disp); sigma = dBar / k.c4; A = k.A3; Dlo = k.B3; Dhi = k.B4; short = 'S'; }
  else { disp = rows.map((r) => Math.max(...r) - Math.min(...r)); dBar = meanOf(disp); sigma = dBar / k.d2; A = k.A2; Dlo = k.D3; Dhi = k.D4; short = 'R'; }
  const top = { name: 'X-bar (subgroup means)', short: 'X̄', points: means, cl, ucl: cl + A * dBar, lcl: cl - A * dBar };
  const bottom = { name: chart === 'xbar-s' ? 'S (subgroup standard deviations)' : 'R (subgroup ranges)', short, points: disp, cl: dBar, ucl: Dhi * dBar, lcl: Dlo * dBar };
  return finish({ chart, n, count: rows.length, k, sigma, top, bottom, values: rows.flat() });
}

function finish(r) {
  const t = r.top, b = r.bottom;
  t.rules = westernElectric(t.points, t.cl, (t.ucl - t.cl) / 3);
  // Rule 1 only on the dispersion chart: its distribution is skewed, so the zone rules do not apply.
  const b1 = []; b.points.forEach((v, i) => { if (v != null && (v > b.ucl || (b.lcl > 0 && v < b.lcl))) b1.push(i); });
  b.rules = { 1: b1, 2: [], 3: [], 4: [], byPoint: new Map(b1.map((i) => [i, [1]])) };
  r.flagged = new Set([...t.rules.byPoint.keys(), ...b.rules.byPoint.keys()]).size;
  return { ok: true, ...r };
}

/** Text + settings -> result with notes, or { ok:false, error }. */
export function analyze(text, form) {
  let st = readSettings(form);
  const pd = parseData(text);
  if (!pd.ok) {
    if (st.subgroups && /^Paste your measurements first/.test(pd.error)) return fail('Paste your measurements first: one subgroup per row (values separated by spaces or TABs), or copied from Excel. Or click Load example.');
    return pd;
  }
  const single = st.subgroups && pd.rows.every((row) => row.length === 1);
  if (single) st = readSettings({ subgroups: false }); // one value per row: an I-MR chart is the only sensible one
  const r = compute(st.subgroups ? pd.rows : [pd.values], st);
  if (!r.ok) return r;
  if (!(r.sigma > 0)) return fail(st.chart === 'imr' ? 'Every consecutive pair of values is identical (average moving range 0), so control limits cannot be computed. Add more digits or use a gage with finer resolution.' : 'Every subgroup has zero spread (all values inside each row are identical), so control limits cannot be computed. Add more digits or use a gage with finer resolution.');
  if (![r.top.cl, r.top.ucl, r.top.lcl, r.bottom.ucl, r.sigma].every(Number.isFinite)) return fail('The values are too large or too spread out to analyze reliably. Check for typos, or rescale the measurements.');
  const notes = [];
  if (single) notes.push('Each row has one value, so this is an I-MR chart (individuals and moving range). For X-bar R or X-bar S, put one subgroup per row, for example 5 values separated by spaces or TABs.');
  if (st.chart === 'imr' && r.count < GUIDE.individuals) notes.push(`Only ${r.count} values: limits from fewer than about 20 to 25 points are rough. Treat them as trial limits and recompute when you have more data.`);
  if (st.chart !== 'imr' && r.count < GUIDE.subgroups) notes.push(`Only ${r.count} subgroups: the AIAG SPC manual suggests 25 or more subgroups (100+ values) for initial limits. Treat these as trial limits.`);
  if (st.chart === 'xbar-r' && r.n > 10) notes.push(`Subgroups of ${r.n}: with more than about 10 values per subgroup the X-bar S chart is usually preferred, because the range wastes information.`);
  if (st.chart === 'xbar-r' && r.k.D3 === 0) notes.push(`With subgroups of ${r.n} the lower range limit is 0 (D3 = 0), so a low range never flags.`);
  r.settings = st; r.notes = notes; r.dp = decimalsFor(text);
  return r;
}

export function verdictText(r) {
  const topN = r.top.rules.byPoint.size, botN = r.bottom.rules.byPoint.size;
  const unit = r.chart === 'imr' ? 'value' : 'subgroup';
  if (!topN && !botN) return { key: 'good', head: 'In control', why: `No ${unit} breaks Western Electric rules 1 to 4 and nothing is outside the limits. The process looks stable, so capability (Cpk) is meaningful.` };
  const parts = [];
  if (topN) parts.push(`${topN} ${unit}${topN > 1 ? 's' : ''} on the ${r.top.name.split(' (')[0]} chart`);
  if (botN) parts.push(`${botN} on the ${r.bottom.short} chart`);
  return { key: 'bad', head: 'Out of control', why: `${parts.join(' and ')} break${topN + botN > 1 ? '' : 's'} a rule (listed below). Look for the cause of each signal before trusting these limits or computing Cpk. Once the cause is fixed, remove those points and recalculate.` };
}

/** One readable line per flagged point, e.g. 'Subgroup 21, X-bar = 10.03: Rule 1 ...'. */
export function signals(r, fmt) {
  const out = [];
  const unit = r.chart === 'imr' ? 'Value' : 'Subgroup';
  for (const c of [r.top, r.bottom]) {
    for (const [i, rules] of [...c.rules.byPoint.entries()].sort((a, b) => a[0] - b[0])) {
      out.push({ index: i, chart: c.short, text: `${unit} ${i + 1}, ${c.short} = ${fmt(c.points[i])}: ${rules.map((k) => RULES[k]).join('; ')}` });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * Decimals for limits and chart labels: the most decimals found in the pasted values + 1, capped at 6, so every
 * number in a column has the same decimals. null (fall back to significant digits) when values use e-notation.
 */
export function decimalsFor(text) {
  const s = String(text ?? '');
  if (/\d[eE][+\-]?\d/.test(s)) return null;
  let max = 0;
  for (const m of s.matchAll(/[.,](\d+)/g)) max = Math.max(max, m[1].length);
  return Math.min(6, max + 1);
}

/** Fixed decimals when dp is known (limits table, chart labels); otherwise fmt with 6 significant digits. */
export function fix(v, dp) {
  if (dp == null || v == null || !Number.isFinite(v)) return fmt(v, 6);
  const t = v.toFixed(dp);
  return /^-0(\.0+)?$/.test(t) ? t.slice(1) : t;
}

/** Display number: 5 significant digits by default. */
export function fmt(v, sig = 5) {
  if (v == null) return '–';
  if (Number.isNaN(v)) return '–';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e7) return String(Number(v.toPrecision(sig)));
  return v.toExponential(sig - 1).replace(/\.?0+e/, 'e'); // 5.37e-4, not 5.37000e-4
}

export const CHART_NAME = { 'xbar-r': 'X-bar R chart', 'xbar-s': 'X-bar S chart', imr: 'I-MR chart (individuals and moving range)' };

export function resultsCSV(r, sep = ',') {
  const q = (v) => {
    const t = String(v ?? '');
    if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(t)) return t; // plain numbers stay numbers in Excel
    const s = formulaSafe(t, sep);
    return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const num = (v) => (v == null || !Number.isFinite(v) ? '' : String(Number(v.toPrecision(10))));
  const t = r.top, b = r.bottom, k = r.k;
  const cst = r.chart === 'imr' ? [['d2 (n = 2)', num(k.d2)], ['D4 (n = 2)', num(k.D4)]]
    : r.chart === 'xbar-s' ? [['c4', num(k.c4)], ['A3', num(k.A3)], ['B3', num(k.B3)], ['B4', num(k.B4)]]
    : [['d2', num(k.d2)], ['d3', num(k.d3)], ['A2', num(k.A2)], ['D3', num(k.D3)], ['D4', num(k.D4)]];
  const rows = [
    ['Control Chart (Jarbas Labs)', CHART_NAME[r.chart]],
    [r.chart === 'imr' ? 'Values' : 'Subgroups', r.count], ['Subgroup size', r.n], ...cst,
    ['Estimated sigma (within)', num(r.sigma)],
    [`${t.short} chart CL`, num(t.cl)], [`${t.short} chart UCL`, num(t.ucl)], [`${t.short} chart LCL`, num(t.lcl)],
    [`${b.short} chart CL`, num(b.cl)], [`${b.short} chart UCL`, num(b.ucl)], [`${b.short} chart LCL`, num(b.lcl)],
    ['Rules', 'Western Electric 1-4 on the ' + t.short + ' chart; rule 1 on the ' + b.short + ' chart'],
    ['Verdict', verdictText(r).head], ['', ''],
    [r.chart === 'imr' ? 'Value no.' : 'Subgroup', t.short, b.short, `${t.short} rules broken`, `${b.short} rules broken`],
    ...t.points.map((v, i) => [i + 1, num(v), num(b.points[i]), (t.rules.byPoint.get(i) || []).join(' '), (b.rules.byPoint.get(i) || []).join(' ')]),
  ];
  return rows.map((row) => row.map(q).join(sep)).join('\r\n') + '\r\n';
}

/** Made-up example: 25 subgroups of 5 shaft diameters (mm); the process shifts up from subgroup 19. Not from any manual. */
export const EXAMPLE = (() => {
  let seed = 20261231;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const gauss = (sd) => sd * (rnd() + rnd() + rnd() + rnd() + rnd() + rnd() - 3) / 0.7071;
  const out = [];
  for (let g = 0; g < 25; g++) {
    const shift = g >= 18 ? 0.012 : 0;
    const row = []; for (let i = 0; i < 5; i++) row.push((10.0 + shift + gauss(0.01)).toFixed(3));
    out.push(row.join(' '));
  }
  return out.join('\n');
})();
export const EXAMPLE_SETTINGS = { subgroups: true, chart: 'xbar-r' };
