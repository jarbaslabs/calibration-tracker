// Type 1 gage study: parsing, Cg/Cgk, bias t-test. Pure functions, no DOM.
// Formulas as in Minitab's "Methods and formulas for Type 1 Gage Study" (support.minitab.com, read 31/12/2026):
//   SV = L x s, bias = mean - reference, t = sqrt(n) x |bias| / s (df = n - 1),
//   Cg = (K/100 x Tol) / SV, Cgk = (K/200 x Tol - |bias|) / (SV/2),
//   %Var(Repeatability) = 100 x SV / Tol = K / Cg, %Var(Repeatability and bias) = K / Cgk.
// Defaults K = 20 (% of tolerance), L = 6 (study variation multiplier, Minitab's k1).
import { formulaSafe } from '../calib.js';
import { betaInc, toNum } from '../gage-rr-calculator/gagerr.js';

export const LIMITS = { chars: 200_000, values: 10_000, tokenChars: 40 };
export const DEFAULTS = { K: 20, L: 6 };
export const GUIDE = { cg: 1.33, resolutionPct: 5, alpha: 0.05 };

/** Two-sided p-value of Student's t with df degrees of freedom: I_{df/(df+t^2)}(df/2, 1/2). */
export function tTwoSided(t, df) {
  if (!Number.isFinite(t)) return Number.isNaN(t) ? NaN : 0;
  if (!(df > 0)) return NaN;
  const x = df / (df + t * t);
  return Math.min(1, Math.max(0, betaInc(x, df / 2, 0.5)));
}

const fail = (error) => ({ ok: false, error });
const clip = (s) => { const a = [...String(s)]; return a.length > 20 ? a.slice(0, 20).join('') + '…' : a.join(''); };

/**
 * Pasted measurements -> numbers. One per line, or separated by TAB, ';', ',' or spaces.
 * Decimal comma: accepted when the text has TABs/';' as separators, or when every value is a single "12,345".
 * A first line with no number (a header like "Measurement") is skipped.
 */
export function parseValues(text) {
  const s = String(text ?? '');
  if (s.length > LIMITS.chars) return fail(`That is too much text (over ${LIMITS.chars.toLocaleString('en-US')} characters). Paste only the measurement column.`);
  let lines = s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l !== '');
  if (!lines.length) return fail('Paste your measurements first: one per line, or copied from an Excel column.');
  const hasStrongSep = /[\t;]/.test(s);
  const allDecimalComma = !hasStrongSep && lines.every((l) => /^[+\-−]?\d*,\d+(e[+-]?\d+)?$/i.test(l) || !/\d/.test(l));
  const splitter = hasStrongSep || allDecimalComma ? /[\t; ]+/ : /[\t;, ]+/;
  const dec = hasStrongSep || allDecimalComma ? ';' : ','; // toNum: comma is decimal unless the separator is a comma
  if (!/\d/.test(lines[0])) lines = lines.slice(1); // header row
  const values = [];
  for (let i = 0; i < lines.length; i++) {
    for (const tok of lines[i].split(splitter)) {
      if (tok === '') continue;
      if (tok.length > LIMITS.tokenChars) return fail(`"${clip(tok)}" has too many digits (max ${LIMITS.tokenChars} characters per value).`);
      const v = toNum(tok, dec);
      if (Number.isNaN(v)) {
        if (/^[+\-−]?\d*[.,]?\d+(e[+-]?\d+)?$/i.test(tok.replace(',', '.'))) return fail(`"${clip(tok)}" is out of range: values must be between -1e100 and 1e100.`);
        return fail(`"${clip(tok)}" is not a number. Paste only the measurement values (a header in the first line is fine).`);
      }
      values.push(v);
      if (values.length > LIMITS.values) return fail(`Too many values: the limit is ${LIMITS.values.toLocaleString('en-US')} measurements.`);
    }
  }
  if (values.length < 2) return fail('At least 2 measurements are needed to estimate the spread (Minitab asks for 10; 50 is the usual study).');
  return { ok: true, values };
}

const numIn = (v) => {
  if (v == null || String(v).trim() === '') return null;
  const t = String(v).trim().replace(',', '.').replace(/−/g, '-');
  if (t.length > LIMITS.tokenChars || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return NaN;
  const n = Number(t);
  return Number.isFinite(n) && Math.abs(n) <= 1e100 ? n : NaN;
};

/** Settings from the form (strings ok). Returns {ok, reference, tolerance, K, L, resolution} or an error. */
export function readSettings({ reference, tolerance, usl, lsl, K = DEFAULTS.K, L = DEFAULTS.L, resolution } = {}) {
  const ref = numIn(reference);
  if (ref == null) return fail('Type the reference value (the certified value of the reference part or master).');
  if (Number.isNaN(ref)) return fail('The reference value is not a number between -1e100 and 1e100.');
  let tol = numIn(tolerance);
  if (tol == null) {
    const u = numIn(usl), l = numIn(lsl);
    if (u != null && l != null && !Number.isNaN(u) && !Number.isNaN(l)) tol = u - l;
  }
  if (tol == null) return fail('Type the tolerance (USL − LSL), or both USL and LSL. Cg and Cgk compare the gage with the tolerance.');
  if (!Number.isFinite(tol) || tol <= 0) return fail('The tolerance must be a positive number (USL − LSL, with USL above LSL).');
  const k = numIn(K) ?? DEFAULTS.K, ll = numIn(L) ?? DEFAULTS.L;
  if (!(k > 0 && k <= 100)) return fail('K (percent of the tolerance) must be between 0 and 100. The common default is 20.');
  if (!(ll > 0 && ll <= 10)) return fail('L (study variation multiplier) must be between 0 and 10. The common default is 6.');
  const res = numIn(resolution);
  if (Number.isNaN(res) || (res != null && res < 0)) return fail('The resolution must be a positive number, or left empty.');
  return { ok: true, reference: ref, tolerance: tol, K: k, L: ll, resolution: res || null };
}

/** The study itself, on numbers. The .xlsx template caches exactly these values. */
export function compute(values, { reference, tolerance, K = DEFAULTS.K, L = DEFAULTS.L, resolution = null }) {
  const n = values.length;
  // Two-pass with a shift: stable for 12.0001-style data and no overflow below 1e100.
  const v0 = values[0]; let d = 0; for (const v of values) d += v - v0;
  const mean = v0 + d / n; // identical readings give exactly v0, so s is exactly 0
  let ss = 0; for (const v of values) ss += (v - mean) ** 2;
  const s = Math.sqrt(ss / (n - 1));
  const bias = mean - reference;
  const sv = L * s;
  const t = s > 0 ? Math.sqrt(n) * Math.abs(bias) / s : null;
  const p = t == null ? null : tTwoSided(t, n - 1);
  const half = K / 200 * tolerance - Math.abs(bias);
  const cg = s > 0 ? (K / 100 * tolerance) / sv : null;
  const cgk = s > 0 ? half / (sv / 2) : null;
  const pctRep = 100 * sv / tolerance;
  const pctRepBias = s > 0 && half > 0 ? K / cgk : null; // undefined when |bias| >= K/200 x Tol
  const resPct = resolution ? 100 * resolution / tolerance : null;
  const capable = cg != null && cgk != null && cg >= GUIDE.cg && cgk >= GUIDE.cg;
  return { n, mean, s, bias, sv, t, p, df: n - 1, cg, cgk, pctRep, pctRepBias, resPct, capable,
    lower: reference - K / 200 * tolerance, upper: reference + K / 200 * tolerance, min: Math.min(...values), max: Math.max(...values) };
}

/** Full run from the form: text + settings -> result or a clear error. */
export function analyze(text, settings) {
  const st = readSettings(settings);
  if (!st.ok) return st;
  const pv = parseValues(text);
  if (!pv.ok) return pv;
  const r = compute(pv.values, st);
  if (!(r.s > 0)) return fail('All measurements are identical (standard deviation 0), so Cg and Cgk cannot be computed. The gage resolution is probably too coarse for this tolerance: use a gage with finer resolution or add more digits.');
  const check = [r.mean, r.s, r.bias, r.sv, r.cg, r.cgk, r.pctRep, r.t];
  if (!check.every(Number.isFinite)) return fail('The values are too large or too spread out to analyze reliably. Check for typos, or rescale the measurements (for example, use another unit).');
  const notes = [];
  if (r.n < 10) notes.push(`Only ${r.n} measurements: Minitab requires at least 10 and recommends 50 for an adequate study.`);
  else if (r.n < 25) notes.push(`${r.n} measurements: studies commonly use 25 or 50 repeated measurements; Minitab recommends 50.`);
  if (r.pctRepBias == null) notes.push('|Bias| is at least K/200 × tolerance, so Cgk is zero or negative and %Var (repeatability and bias) is not defined.');
  if (r.resPct != null && r.resPct > GUIDE.resolutionPct) notes.push(`Resolution is ${fmt(r.resPct, 3)}% of the tolerance, above the common 5% guideline: the gage may be too coarse for this tolerance.`);
  const outside = pv.values.filter((v) => v < r.lower || v > r.upper).length;
  if (outside) notes.push(`${outside} measurement(s) fall outside reference ± ${fmt(st.K / 2, 4)}% of the tolerance (the dashed lines on the chart).`);
  return { ok: true, values: pv.values, settings: st, ...r, outside, notes };
}

/** Display number: 5 significant digits, small values in fixed notation. */
export function fmt(v, sig = 5) {
  if (v == null) return '–';
  if (Number.isNaN(v)) return '–';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e7) return String(Number(v.toPrecision(sig)));
  if (a >= 1e-9 && a < 1e-3) return v.toFixed(Math.min(14, sig - 1 - Math.floor(Math.log10(a))));
  return v.toExponential(sig - 1).replace(/\.?0+e/, 'e'); // 5.37e-4, not 5.37000e-4
}
export const fmtP = (p) => (p == null || !Number.isFinite(p) ? '–' : p < 0.001 ? '< 0.001' : p.toFixed(3));

const pEq = (p) => { const t = fmtP(p); return t.startsWith('<') ? 'p ' + t : 'p = ' + t; };

export function verdictText(r) {
  const head = r.capable ? 'Capable' : 'Not capable';
  const why = r.capable
    ? `Cg = ${fmt(r.cg, 3)} and Cgk = ${fmt(r.cgk, 3)} are both at least 1.33 (common guideline).`
    : `Common guideline: Cg and Cgk both at least 1.33. Here Cg = ${fmt(r.cg, 3)}, Cgk = ${fmt(r.cgk, 3)}.`;
  const bias = r.p < GUIDE.alpha ? `The bias (${fmt(r.bias)}) is statistically significant (${pEq(r.p)}).` : `The bias (${fmt(r.bias)}) is not statistically significant (${pEq(r.p)}).`;
  return { head, why, bias };
}

export function resultsCSV(r, sep = ',') {
  const q = (v) => { const s = formulaSafe(String(v ?? ''), sep); return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const num = (v) => (v == null || !Number.isFinite(v) ? '' : String(Number(v.toPrecision(10))));
  const st = r.settings, v = verdictText(r);
  const rows = [
    ['Type 1 Gage Study (Jarbas Labs)', ''],
    ['Reference value', num(st.reference)], ['Tolerance', num(st.tolerance)], ['K (% of tolerance)', num(st.K)], ['L (study variation multiplier)', num(st.L)],
    ['Resolution', st.resolution == null ? '' : num(st.resolution)],
    ['n', r.n], ['Mean', num(r.mean)], ['Standard deviation (s)', num(r.s)], ['Study variation (L x s)', num(r.sv)], ['Bias', num(r.bias)],
    ['t', num(r.t)], ['p-value (two-sided)', num(r.p)], ['Cg', num(r.cg)], ['Cgk', num(r.cgk)],
    ['%Var (repeatability)', num(r.pctRep)], ['%Var (repeatability and bias)', num(r.pctRepBias)], ['Resolution % of tolerance', num(r.resPct)],
    ['Verdict (common guideline Cg and Cgk >= 1.33)', v.head], ['', ''], ['Measurement no.', 'Value'],
    ...r.values.map((x, i) => [i + 1, num(x)]),
  ];
  return rows.map((row) => row.map(q).join(sep)).join('\r\n') + '\r\n';
}

/** Made-up example: 50 readings of a 25.000 mm reference, tolerance 0.06, 0.001 resolution. Not from any manual. */
export const EXAMPLE = (() => {
  let seed = 31122026;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const gauss = (sd) => sd * (rnd() + rnd() + rnd() + rnd() + rnd() + rnd() - 3) / 0.7071;
  const out = [];
  for (let i = 0; i < 50; i++) out.push((25.0006 + gauss(0.0011)).toFixed(3));
  return out.join('\n');
})();
export const EXAMPLE_SETTINGS = { reference: '25.000', tolerance: '0.06', K: '20', L: '6', resolution: '0.001' };
