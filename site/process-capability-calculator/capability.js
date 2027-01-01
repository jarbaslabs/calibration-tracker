// Process capability (Cp, Cpk, Pp, Ppk, Cpm) from pasted data. Pure functions, no DOM.
// Definitions as in Minitab's "Methods and formulas for Normal Capability Analysis" and the AIAG SPC manual:
//   within sigma: subgroups -> pooled s / c4(d + 1), d = sum(n_i - 1) (Minitab default) or Rbar / d2 (AIAG);
//                 individuals -> MRbar / d2(2), d2(2) = 2/sqrt(pi) = 1.128 (moving range of 2).
//   overall sigma: sample standard deviation of all values (n - 1), no c4 (Minitab default).
//   Cp = (USL - LSL) / 6 sw, Cpu = (USL - mean) / 3 sw, Cpl = (mean - LSL) / 3 sw, Cpk = min(Cpu, Cpl); P* the same with s.
//   Cpm = min(T - LSL, USL - T) / (3 sqrt(sum (x - T)^2 / (n - 1))).
//   PPM out of spec from the normal model; Z.bench = Phi^-1(1 - total fraction out).
//   Cpk 95% CI: Bissell (1990) normal approximation, Cpk +/- z * sqrt(1/(9n) + Cpk^2 / (2(n - 1))).
import { formulaSafe } from '../calib.js';
import { Phi } from '../tur-calculator/tur.js';
import { toNum } from '../gage-rr-calculator/gagerr.js';

export const LIMITS = { chars: 200_000, values: 10_000, tokenChars: 40, subgroup: 25 };
export const GUIDE = { capable: 1.33, marginal: 1.0, smallN: 30 };
export const Z975 = 1.959963984540054;

// d2 for subgroup sizes 2..25: expected range of n standard normals, by numerical integration
// (scipy.integrate.quad, 31/12/2026). AIAG tables print the same values rounded to 3 decimals.
export const D2 = [NaN, NaN, 1.1283791671, 1.6925687506, 2.0587507460, 2.3259289473, 2.5344127212, 2.7043567512, 2.8472006121, 2.9700263244, 3.0775054617, 3.1728727038, 3.2584552797, 3.3359803541, 3.4067631082, 3.4718268899, 3.5319827861, 3.5878839618, 3.6400637579, 3.6889630232, 3.7349501196, 3.7783358298, 3.8193846434, 3.8583234233, 3.8953481485, 3.9306292195];

/** log Gamma (Lanczos, g = 7, 9 terms), |rel error| ~ 1e-15 for x > 0. */
export function lnGamma(x) {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = c[0]; const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
/** c4(m) = sqrt(2/(m-1)) Gamma(m/2) / Gamma((m-1)/2), the bias of s from m values. */
export const c4 = (m) => (m < 2 ? NaN : Math.sqrt(2 / (m - 1)) * Math.exp(lnGamma(m / 2) - lnGamma((m - 1) / 2)));

/** Inverse standard normal (Acklam), polished with two Newton steps on Phi. Works for tiny tails. */
export function PhiInv(p) {
  if (!(p > 0)) return p === 0 ? -Infinity : NaN;
  if (!(p < 1)) return p === 1 ? Infinity : NaN;
  if (p > 0.5) return -PhiInv(1 - p);
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  let x;
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else {
    const q = p - 0.5, r = q * q;
    x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  for (let i = 0; i < 2; i++) {
    const e = Phi(x) - p; const dens = Math.exp(-x * x / 2) / 2.5066282746310002;
    if (dens > 0) x -= e / dens;
  }
  return x;
}

const fail = (error) => ({ ok: false, error });
const clip = (s) => { const a = [...String(s)]; return a.length > 20 ? a.slice(0, 20).join('') + '…' : a.join(''); };

/**
 * Pasted text -> rows of numbers. Separators: line breaks, TAB, ';', ',' or spaces.
 * Decimal comma, decided per value: with TAB/';' separators a comma is always decimal; otherwise a value like "10,012"
 * (one comma, digits after it, no dot) is read as 10.012, unless the paste clearly uses commas as separators (a value
 * with 2+ commas, a comma next to a dot, or a trailing comma), as in "10.01,10.02". "1,234"-style values (3 digits after
 * every comma) could be thousands: they are read as decimals and a note says so.
 * Line 1 is a header when any of its values is not a number ("Subgroup x1 x2", "Reading 1").
 * A first column 1, 2, 3 ... (or 0, 1, 2) next to non-integer values is subgroup numbers: dropped, with a note.
 * Returns { ok, rows: number[][], values: number[], notes: string[] }.
 */
const NUM_DOT = /^[+\-−]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const NUM_COMMA = /^[+\-−]?\d*,\d+(e[+-]?\d+)?$/i;
export function parseData(text) {
  const s = String(text ?? '');
  if (s.length > LIMITS.chars) return fail(`That is too much text (over ${LIMITS.chars.toLocaleString('en-US')} characters). Paste only the measurement values.`);
  let lines = s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l !== '');
  if (!lines.length) return fail('Paste your measurements first: one per line, or copied from Excel. Or click Load example.');
  const notes = [];
  const hasStrongSep = /[\t;]/.test(s);
  // Comma as a separator only when some value shows it: "1,2,3", "10.01,10.02", "10, 11".
  const commaSep = !hasStrongSep && lines.some((l) => l.split(/[ ]+/).some((t) => t.length <= LIMITS.tokenChars && t.includes(',') && !NUM_COMMA.test(t)));
  const splitter = commaSep ? /[\t;, ]+/ : /[\t; ]+/;
  const dec = commaSep ? ',' : ';';
  const isNum = (t) => t.length <= LIMITS.tokenChars && (NUM_DOT.test(t) || NUM_COMMA.test(t));
  // Header: a token of line 1 that is not a number and does not start like one ("Subgroup", "x1", "Reading 1");
  // a typo such as "10.0l" stays data and gets the error below.
  if (lines[0].split(/[\t;, ]+/).some((t) => t !== '' && !isNum(t) && !/^[+\-−.,]?\d/.test(t))) lines = lines.slice(1);
  if (!lines.length) return fail('Paste your measurements first: only a header line was found. Or click Load example.');
  const rows = []; let count = 0; const commaToks = [];
  for (const line of lines) {
    const row = [];
    for (const tok of line.split(splitter)) {
      if (tok === '') continue;
      if (tok.length > LIMITS.tokenChars) return fail(`"${clip(tok)}" has too many digits (max ${LIMITS.tokenChars} characters per value).`);
      const v = toNum(tok, dec);
      if (Number.isNaN(v)) {
        if (/^[+\-−]?\d*[.,]?\d+(e[+-]?\d+)?$/i.test(tok.replace(',', '.'))) return fail(`"${clip(tok)}" is out of range: values must be between -1e100 and 1e100.`);
        return fail(`"${clip(tok)}" is not a number. Paste only the measurement values (a header in the first line is fine).`);
      }
      if (dec !== ',' && tok.includes(',')) commaToks.push(tok);
      row.push(v);
      if (++count > LIMITS.values) return fail(`Too many values: the limit is ${LIMITS.values.toLocaleString('en-US')} measurements.`);
    }
    if (row.length) rows.push(row);
  }
  // One value per line expected, but commas split some lines: ask instead of guessing.
  if (commaSep && !/[ .]/.test(lines.join('')) && rows.some((r) => r.length !== rows[0].length)) {
    return fail(`We read ${count} values from ${rows.length} lines. Are the commas decimal separators (10,012 = 10.012)? Use a dot for decimals, or put one value per line.`);
  }
  if (commaToks.length && !s.includes('.') && commaToks.every((t) => /,\d{3}(e|$)/i.test(t))) {
    notes.push(`Read "${clip(commaToks[0])}" as ${toNum(commaToks[0], ';')} (comma = decimal point). If your commas are thousands separators, remove them and paste again.`);
  }
  // Subgroup numbers from Excel: first column 1, 2, 3 ... while the other columns are not whole numbers.
  if (rows.length >= 2 && rows.every((r) => r.length >= 2)) {
    const first = rows.map((r) => r[0]);
    const consecutive = (first[0] === 0 || first[0] === 1) && first.every((v, i) => Number.isInteger(v) && (i === 0 || v === first[i - 1] + 1));
    if (consecutive && rows.some((r) => r.slice(1).some((v) => !Number.isInteger(v)))) {
      for (const r of rows) r.shift();
      notes.push('Ignored the first column (subgroup numbers).');
    }
  }
  const values = rows.flat();
  if (values.length < 2) return fail('At least 2 measurements are needed (30 or more for a meaningful capability study).');
  return { ok: true, rows, values, notes };
}

const numIn = (v) => {
  if (v == null || String(v).trim() === '') return null;
  const t = String(v).trim().replace(',', '.').replace(/−/g, '-');
  if (t.length > LIMITS.tokenChars || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return NaN;
  const n = Number(t);
  return Number.isFinite(n) && Math.abs(n) <= 1e100 ? n : NaN;
};

/** Form settings (strings ok) -> { ok, lsl, usl, target, subgroups, method } or an error. */
export function readSettings({ lsl, usl, target, subgroups = false, method = 'pooled' } = {}) {
  const L = numIn(lsl), U = numIn(usl), T = numIn(target);
  if (Number.isNaN(L)) return fail('LSL is not a number. Type the lower spec limit, or leave it empty for an upper limit only.');
  if (Number.isNaN(U)) return fail('USL is not a number. Type the upper spec limit, or leave it empty for a lower limit only.');
  if (Number.isNaN(T)) return fail('The target is not a number. Type it, or leave it empty.');
  if (L == null && U == null) return fail('Type at least one spec limit (LSL or USL). Capability compares the process with the specification.');
  if (L != null && U != null && !(U > L)) return fail('USL must be above LSL.');
  if (T != null && ((L != null && T < L) || (U != null && T > U))) return fail('The target must be between LSL and USL.');
  const m = method === 'rbar' ? 'rbar' : 'pooled';
  return { ok: true, lsl: L, usl: U, target: T, subgroups: !!subgroups, method: m };
}

function meanOf(a) { const v0 = a[0]; let d = 0; for (const v of a) d += v - v0; return v0 + d / a.length; }
function ssOf(a, m) { let s = 0; for (const v of a) s += (v - m) ** 2; return s; }

/** Within-subgroup sigma. Returns { sigma, method, label, note } or { error }. */
export function withinSigma(rows, values, { subgroups, method }) {
  if (!subgroups || rows.every((r) => r.length === 1)) {
    if (subgroups) return { error: 'Each row has only one value, so there are no subgroups. Untick "Each row is a subgroup" to use individuals (moving range).' };
    if (values.length < 2) return { error: 'At least 2 values are needed for a moving range.' };
    let mr = 0; for (let i = 1; i < values.length; i++) mr += Math.abs(values[i] - values[i - 1]);
    const mrBar = mr / (values.length - 1);
    return { sigma: mrBar / D2[2], method: 'mr', label: 'Average moving range / 1.128 (individuals)', mrBar };
  }
  const sizes = rows.map((r) => r.length);
  const equal = sizes.every((n) => n === sizes[0]);
  if (method === 'rbar') {
    if (!equal) return { error: 'Rbar/d2 needs every subgroup to have the same size. Fix the rows, or choose the pooled standard deviation method, which handles unequal subgroups.' };
    const n = sizes[0];
    if (n > LIMITS.subgroup) return { error: `Rbar/d2 supports subgroups of 2 to ${LIMITS.subgroup} values (here ${n}). Choose the pooled standard deviation method.` };
    let r = 0; for (const row of rows) r += Math.max(...row) - Math.min(...row);
    const rBar = r / rows.length;
    return { sigma: rBar / D2[n], method: 'rbar', label: `Rbar / d2 (subgroup size ${n}, d2 = ${D2[n].toFixed(3)})`, rBar, d2: D2[n] };
  }
  let ss = 0, d = 0;
  for (const row of rows) { if (row.length < 2) continue; ss += ssOf(row, meanOf(row)); d += row.length - 1; }
  if (d < 1) return { error: 'No subgroup has 2 or more values.' };
  const sp = Math.sqrt(ss / d), k = c4(d + 1);
  const single = sizes.filter((n) => n === 1).length;
  return { sigma: sp / k, method: 'pooled', label: `Pooled standard deviation / c4 (${d} degrees of freedom, c4 = ${k.toFixed(4)})`, sp, c4: k, dof: d,
    note: single ? `${single} subgroup(s) with a single value add nothing to the within estimate (they still count in the overall one).` : null };
}

/** Indices for one sigma. Missing spec side -> null. */
export function indices(mean, sigma, { lsl, usl }) {
  const up = usl == null ? null : (usl - mean) / (3 * sigma);
  const lo = lsl == null ? null : (mean - lsl) / (3 * sigma);
  const p = usl != null && lsl != null ? (usl - lsl) / (6 * sigma) : null;
  const k = up == null ? lo : lo == null ? up : Math.min(up, lo);
  const above = usl == null ? 0 : Phi((mean - usl) / sigma); // upper tail without 1 - Phi cancellation
  const below = lsl == null ? 0 : Phi((lsl - mean) / sigma);
  const total = above + below;
  const zbench = total > 0 ? -PhiInv(total) : Infinity;
  return { p, k, up, lo, ppmAbove: above * 1e6, ppmBelow: below * 1e6, ppm: total * 1e6, zbench };
}

/** Bissell 95% interval for Cpk / Ppk from n values. */
export function bissell(k, n, z = Z975) {
  if (k == null || !Number.isFinite(k) || n < 2) return null;
  const se = Math.sqrt(1 / (9 * n) + (k * k) / (2 * (n - 1)));
  return { lo: k - z * se, hi: k + z * se, se };
}

export function verdict(cpk) {
  if (cpk == null || !Number.isFinite(cpk)) return { key: 'none', head: 'No verdict' };
  if (cpk >= GUIDE.capable) return { key: 'good', head: 'Capable' };
  if (cpk >= GUIDE.marginal) return { key: 'warn', head: 'Marginal' };
  return { key: 'bad', head: 'Not capable' };
}

/** Whole study on numbers. */
export function compute(rows, settings) {
  const values = rows.flat(), n = values.length;
  const mean = meanOf(values);
  const s = Math.sqrt(ssOf(values, mean) / (n - 1));
  const w = withinSigma(rows, values, settings);
  if (w.error) return fail(w.error);
  const within = indices(mean, w.sigma, settings), overall = indices(mean, s, settings);
  let cpm = null;
  if (settings.target != null) {
    const T = settings.target;
    const tau = Math.sqrt(ssOf(values, T) / (n - 1));
    const half = Math.min(settings.usl == null ? Infinity : settings.usl - T, settings.lsl == null ? Infinity : T - settings.lsl);
    cpm = tau > 0 ? half / (3 * tau) : null;
  }
  return { ok: true, n, subgroupCount: rows.length, mean, s, within: { ...w, ...within }, overall, cpm,
    cpkCI: bissell(within.k, n), ppkCI: bissell(overall.k, n), min: Math.min(...values), max: Math.max(...values) };
}

/** Text + settings -> result with notes, or { ok:false, error }. */
export function analyze(text, form) {
  const st = readSettings(form);
  if (!st.ok) return st;
  const pd = parseData(text);
  if (!pd.ok) return pd;
  const r = compute(st.subgroups ? pd.rows : [pd.values], st);
  if (!r.ok) return r;
  if (!(r.s > 0)) return fail('All measurements are identical (standard deviation 0), so capability cannot be computed. Add more digits or use a gage with finer resolution.');
  if (!(r.within.sigma > 0)) return fail('The within-subgroup variation is 0 (every subgroup or every consecutive pair is identical), so Cp and Cpk cannot be computed. Add more digits, or use the overall indices.');
  const chk = [r.mean, r.s, r.within.sigma, r.within.k, r.overall.k];
  if (!chk.every(Number.isFinite)) return fail('The values are too large or too spread out to analyze reliably. Check for typos, or rescale the measurements.');
  const notes = [...pd.notes];
  if (st.lsl != null && st.usl != null) {
    const w = st.usl - st.lsl;
    if (pd.values.every((v) => v < st.lsl - w || v > st.usl + w)) notes.push('All measurements are far outside the specification limits: check the units or the separators (for example, 1,234 read as 1.234).');
  }
  if (r.n < GUIDE.smallN) notes.push(`Only ${r.n} measurements: capability estimates are very uncertain below about 30 (see the confidence interval). 100 or more is common for a study.`);
  if (r.within.note) notes.push(r.within.note);
  if (st.lsl == null || st.usl == null) notes.push(`One-sided specification: only ${st.usl == null ? 'Cpl and Ppl' : 'Cpu and Ppu'} exist, so Cpk = ${st.usl == null ? 'Cpl' : 'Cpu'}, and Cp and Pp are not defined.`);
  r.values = pd.values;
  r.outside = pd.values.filter((v) => (st.lsl != null && v < st.lsl) || (st.usl != null && v > st.usl)).length;
  if (r.outside) notes.push(`${r.outside} measurement(s) are outside the specification.`);
  if (r.within.sigma > 0 && r.s / r.within.sigma > 1.5) notes.push('Overall variation is much larger than within variation (Ppk well below Cpk): the process probably shifts or drifts over time, so it may not be stable. Check a control chart before trusting Cpk.');
  return { ...r, settings: st, notes };
}

/** Display number: 4 significant digits by default. */
export function fmt(v, sig = 4) {
  if (v == null) return '–';
  if (Number.isNaN(v)) return '–';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e7) return String(Number(v.toPrecision(sig)));
  if (a >= 1e-9 && a < 1e-3) return v.toFixed(Math.min(14, sig - 1 - Math.floor(Math.log10(a))));
  return v.toExponential(sig - 1).replace(/\.?0+e/, 'e'); // 5.37e-4, not 5.37000e-4
}
/** PPM: whole numbers above 10, 2 decimals below, '< 0.01' for tiny tails. */
export function fmtPPM(p) {
  if (p == null || !Number.isFinite(p)) return '–';
  if (p === 0) return '0';
  if (p < 0.01) return '< 0.01';
  if (p < 10) return p.toFixed(2);
  return Math.round(p).toLocaleString('en-US');
}

export function verdictText(r) {
  const v = verdict(r.within.k);
  const k = fmt(r.within.k, 3);
  const why = v.key === 'good' ? `Cpk = ${k} is at least 1.33, the usual industry guideline for a capable process.`
    : v.key === 'warn' ? `Cpk = ${k} is between 1.00 and 1.33: the process fits the specification, with little margin.`
    : `Cpk = ${k} is below 1.00: the process spread or its centering does not fit the specification.`;
  const ci = r.cpkCI ? `95% confidence interval for Cpk: ${fmt(r.cpkCI.lo, 3)} to ${fmt(r.cpkCI.hi, 3)} (Bissell approximation).` : '';
  return { ...v, why, ci };
}

export function resultsCSV(r, sep = ',') {
  const q = (v) => {
    const t = String(v ?? '');
    if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(t)) return t; // plain numbers stay numbers in Excel
    const s = formulaSafe(t, sep);
    return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const num = (v) => (v == null || !Number.isFinite(v) ? '' : String(Number(v.toPrecision(10))));
  const st = r.settings, w = r.within, o = r.overall, v = verdictText(r);
  const rows = [
    ['Process Capability (Jarbas Labs)', ''],
    ['LSL', num(st.lsl)], ['USL', num(st.usl)], ['Target', num(st.target)],
    ['n', r.n], ['Subgroups', st.subgroups ? r.subgroupCount : 'individuals'], ['Mean', num(r.mean)],
    ['Overall standard deviation (n-1)', num(r.s)], ['Within standard deviation', num(w.sigma)], ['Within method', w.label],
    ['Cp', num(w.p)], ['Cpk', num(w.k)], ['Cpu', num(w.up)], ['Cpl', num(w.lo)],
    ['Cpk 95% CI low (Bissell)', num(r.cpkCI?.lo)], ['Cpk 95% CI high (Bissell)', num(r.cpkCI?.hi)],
    ['Pp', num(o.p)], ['Ppk', num(o.k)], ['Ppu', num(o.up)], ['Ppl', num(o.lo)], ['Cpm', num(r.cpm)],
    ['Expected PPM out of spec, within', num(w.ppm)], ['Expected PPM out of spec, overall', num(o.ppm)],
    ['Z.bench within', num(w.zbench)], ['Z.bench overall', num(o.zbench)],
    ['Observed out of spec', r.outside],
    ['Verdict (usual guideline: Cpk >= 1.33 capable, 1.00-1.33 marginal)', v.head], ['', ''],
    ['Measurement no.', 'Value'], ...r.values.map((x, i) => [i + 1, num(x)]),
  ];
  return rows.map((row) => row.map(q).join(sep)).join('\r\n') + '\r\n';
}

/** Histogram bins over [lo, hi]: about sqrt(n) bins, 5 to 30. */
export function histogram(values, lo, hi) {
  const k = Math.max(5, Math.min(30, Math.ceil(Math.sqrt(values.length))));
  const w = (hi - lo) / k || 1;
  const counts = new Array(k).fill(0);
  for (const v of values) counts[Math.min(k - 1, Math.max(0, Math.floor((v - lo) / w)))]++;
  return { k, w, counts };
}

/** Made-up example: 25 subgroups of 5 shaft diameters (mm), spec 9.95-10.05, target 10.00. Not from any manual. */
export const EXAMPLE = (() => {
  let seed = 20261231;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const gauss = (sd) => sd * (rnd() + rnd() + rnd() + rnd() + rnd() + rnd() - 3) / 0.7071;
  const out = [];
  for (let g = 0; g < 25; g++) {
    const shift = gauss(0.003);
    const row = []; for (let i = 0; i < 5; i++) row.push((10.013 + shift + gauss(0.011)).toFixed(3));
    out.push(row.join(' '));
  }
  return out.join('\n');
})();
export const EXAMPLE_SETTINGS = { lsl: '9.95', usl: '10.05', target: '10.00', subgroups: true, method: 'pooled' };
