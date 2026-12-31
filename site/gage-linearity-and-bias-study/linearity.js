// Gage linearity and bias study: parsing, regression of bias on reference, bias t-tests. Pure functions, no DOM.
// Formulas as in Minitab's "Methods and formulas for Gage Linearity" and "... for Gage Bias" (support.minitab.com,
// read 31/12/2026) and the AIAG MSA manual, 4th ed.:
//   bias_ij = measurement - reference; least squares of every bias on its reference value (not of the averages):
//   slope a = Sxy/Sxx, constant b = mean bias - a x mean reference, s = sqrt(SSE/(n-2)),
//   SE(a) = s/sqrt(Sxx), SE(b) = s sqrt(1/n + xbar^2/Sxx), t = coef/SE with n-2 df, R^2 = 1 - SSE/SST,
//   Linearity = |a| x process variation, %Linearity = 100 |a|, %Bias = 100 |average bias| / process variation.
// Bias t-tests, two methods as in Minitab:
//   range (Minitab's default, AIAG): sigma = range / d2*, d2* = sqrt(d2^2 + d3^2/g) and the degrees of freedom of
//   the AIAG d2* table (Patnaik's approximation, the way that table was built: 3.35016 and 9.0 for m = 12, g = 1).
//   Per reference: g = 1, m = its readings, t = |avg bias| / (sigma/sqrt(m)). Average bias: sigma from the average
//   range over the g references, t = |average bias| / (sigma/sqrt(n)). With unequal m the same estimator is used
//   with each reference's own d2 (it reduces to the formula above when every m is equal).
//   sample standard deviation (Minitab's option): per reference s_i, df m_i - 1; average: pooled s, df n - g.
import { formulaSafe } from '../calib.js';
import { toNum, lnGamma } from '../gage-rr-calculator/gagerr.js';
import { tTwoSided, fmt, fmtP } from '../type-1-gage-study/type1.js';

export { fmt, fmtP };
export const LIMITS = { chars: 200_000, values: 10_000, tokenChars: 40, references: 100 };
export const GUIDE = { alpha: 0.05 };
export const METHODS = { range: 'Range (Minitab default)', sd: 'Sample standard deviation' };
export const PV_MIN = 1e-100;

// d2 and d3 of the range of m normal readings, m = 2..50 (numerical integration, Python + scipy, 31/12/2026;
// d2 agrees with the AIAG/ASTM tables to every published digit).
export const D2 = [0, 0, ...[1.1283792,1.6925688,2.0587507,2.3259289,2.5344127,2.7043568,2.8472006,2.9700263,3.0775055,3.1728727,3.2584553,3.3359804,3.4067631,3.4718269,3.5319828,3.5878840,3.6400638,3.6889630,3.7349501,3.7783358,3.8193846,3.8583234,3.8953481,3.9306292,3.9643157,3.9965386,4.0274138,4.0570443,4.0855217,4.1129282,4.1393377,4.1648167,4.1894255,4.2132189,4.2362466,4.2585541,4.2801829,4.3011713,4.3215544,4.3413644,4.3606312,4.3793825,4.3976439,4.4154391,4.4327903,4.4497181,4.4662418,4.4823792,4.4981473]];
export const D3 = [0, 0, ...[0.8525025,0.8883680,0.8798082,0.8640819,0.8480397,0.8332053,0.8198315,0.8078343,0.7970507,0.7873146,0.7784783,0.7704162,0.7630231,0.7562114,0.7499081,0.7440518,0.7385909,0.7334815,0.7286863,0.7241733,0.7199148,0.7158867,0.7120682,0.7084408,0.7049883,0.7016966,0.6985528,0.6955457,0.6926651,0.6899019,0.6872480,0.6846958,0.6822388,0.6798708,0.6775862,0.6753800,0.6732476,0.6711846,0.6691872,0.6672517,0.6653748,0.6635535,0.6617848,0.6600662,0.6583951,0.6567692,0.6551865,0.6536449,0.6521426]];
export const RANGE_MAX_M = D2.length - 1;

const c4 = (v) => Math.exp(0.5 * Math.log(2 / v) + lnGamma((v + 1) / 2) - lnGamma(v / 2));
/** Degrees of freedom v whose chi/sqrt(v) has squared coefficient of variation cv2 (Patnaik). */
export function patnaikDf(cv2) {
  if (!(cv2 > 0)) return NaN;
  if (cv2 < 1e-6) return 1 / (2 * cv2) - 0.25; // asymptotic, avoids cancellation in 1 - c4^2
  const f = (v) => { const c = c4(v); return (1 - c * c) / (c * c) - cv2; };
  let lo = 0.01, hi = 1e7;
  for (let i = 0; i < 200; i++) { const mid = Math.sqrt(lo * hi); if (f(mid) > 0) lo = mid; else hi = mid; if (hi / lo < 1 + 1e-12) break; }
  return Math.sqrt(lo * hi);
}

/** Range method: [{ range, m }] (2 <= m <= 50) -> { sigma, df, d2star } (d2star only when every m is equal). */
export function rangeSigma(items) {
  const g = items.length;
  if (!g || items.some((it) => !(it.m >= 2 && it.m <= RANGE_MAX_M))) return null;
  let est = 0, cv2 = 0;
  for (const { range, m } of items) { est += range / D2[m]; cv2 += (D3[m] / D2[m]) ** 2; }
  est /= g; cv2 /= g * g;
  const sigma = est / Math.sqrt(1 + cv2);
  const same = items.every((it) => it.m === items[0].m);
  const d2star = same ? Math.sqrt(D2[items[0].m] ** 2 + D3[items[0].m] ** 2 / g) : null;
  return { sigma, df: patnaikDf(cv2), d2star };
}

const fail = (error) => ({ ok: false, error });
const clip = (s) => { const a = [...String(s)]; return a.length > 20 ? a.slice(0, 20).join('') + '…' : a.join(''); };

/** Inverse of the two-sided Student t: t with P(|T| > t) = p. Bisection on tTwoSided (monotone). */
export function tInv2(p, df) {
  if (!(df > 0) || !(p > 0 && p < 1)) return NaN;
  let lo = 0, hi = 1;
  while (tTwoSided(hi, df) > p && hi < 1e12) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-13 * hi; i++) { const mid = (lo + hi) / 2; if (tTwoSided(mid, df) > p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/**
 * Pasted rows -> [{ reference, values }]. Each row: the reference value first, then one or more measurements
 * (one part per row, or one measurement per row). TAB/;/, or spaces between values; decimal comma accepted with
 * TAB or ';' separators. A first line whose first cell is not a number is a header; if its first column is Part/Sample/Piece/No and the
 * rows have 3+ columns, that column is dropped (Minitab layout: Part, Reference, Response).
 */
export function parseStudy(text) {
  const s = String(text ?? '');
  if (s.length > LIMITS.chars) return fail(`That is too much text (over ${LIMITS.chars.toLocaleString('en-US')} characters).`);
  let lines = s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l !== '');
  if (!lines.length) return fail('Paste your study first: the reference value, then the measurements of that part, one part per row.');
  const hasStrongSep = /[\t;]/.test(s);
  const splitter = hasStrongSep ? /[\t;]+|\s{2,}/ : /[,\s]+/;
  const dec = hasStrongSep ? ';' : ',';
  let dropFirst = false;
  const head = lines[0].split(hasStrongSep ? /[\t;]+/ : /[,\s]+/).map((h) => h.trim()).filter(Boolean);
  if (head.length && Number.isNaN(toNum(head[0], dec))) { // a header row: its first cell is not a number
    dropFirst = head.length >= 3 && /^(part|sample|piece|no\.?|#|id)/i.test(head[0]);
    lines = lines.slice(1);
  }
  const rows = [];
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    let toks = lines[i].split(splitter).map((t) => t.trim()).filter((t) => t !== '');
    if (dropFirst) toks = toks.slice(1);
    const nums = [];
    for (const tok of toks) {
      if (tok.length > LIMITS.tokenChars) return fail(`Row ${i + 1}: "${clip(tok)}" has too many characters (max ${LIMITS.tokenChars} per value).`);
      const v = toNum(tok, dec);
      if (Number.isNaN(v)) {
        if (/^[+\-−]?\d*[.,]?\d+(e[+-]?\d+)?$/i.test(tok.replace(',', '.'))) return fail(`Row ${i + 1}: "${clip(tok)}" is out of range: values must be between -1e100 and 1e100.`);
        return fail(`Row ${i + 1}: "${clip(tok)}" is not a number. Paste only numbers (a header in the first line is fine).`);
      }
      nums.push(v);
    }
    if (!nums.length) continue;
    if (nums.length < 2) return fail(`Row ${i + 1} has a reference value but no measurement. Each row is: reference value, then its measurements.`);
    count += nums.length - 1;
    if (count > LIMITS.values) return fail(`Too many values: the limit is ${LIMITS.values.toLocaleString('en-US')} measurements.`);
    rows.push({ reference: nums[0], values: nums.slice(1) });
  }
  const byRef = new Map();
  for (const r of rows) { if (!byRef.has(r.reference)) byRef.set(r.reference, []); byRef.get(r.reference).push(...r.values); }
  if (byRef.size > LIMITS.references) return fail(`Too many different reference values (over ${LIMITS.references}). Check that the reference is the first value of each row.`);
  const groups = [...byRef].sort((a, b) => a[0] - b[0]).map(([reference, values]) => ({ reference, values }));
  if (groups.length < 2) return fail('At least 2 different reference values are needed to fit the linearity line (AIAG uses 5 parts, Minitab\'s example 5 parts x 12).');
  return { ok: true, groups };
}

const numIn = (v) => {
  if (v == null || String(v).trim() === '') return null;
  const t = String(v).trim().replace(',', '.').replace(/−/g, '-');
  if (t.length > LIMITS.tokenChars || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return NaN;
  const n = Number(t);
  return Number.isFinite(n) && Math.abs(n) <= 1e100 ? n : NaN;
};

export function readSettings({ processVariation, method } = {}) {
  const pv = numIn(processVariation);
  if (Number.isNaN(pv) || (pv != null && pv <= 0)) return fail('The process variation must be a positive number (for example 6 x the process standard deviation, or the tolerance), or left empty.');
  if (pv != null && pv < PV_MIN) return fail('The process variation is too small (below 1e-100): %Bias would be infinite. Enter it in the same unit as the measurements.');
  return { ok: true, processVariation: pv, method: method === 'sd' ? 'sd' : 'range' };
}

/** The study on numbers. The .xlsx template caches exactly these values. */
export function compute(groups, { processVariation = null, method = 'range' } = {}) {
  const pv = processVariation > 0 ? processVariation : null;
  const tested = groups.filter((g) => g.values.length >= 2);
  const useRange = method !== 'sd' && tested.length > 0 && tested.every((g) => g.values.length <= RANGE_MAX_M);
  const how = useRange ? 'range' : 'sd';
  let n = 0, sx = 0, sy = 0;
  for (const g of groups) for (const z of g.values) { n++; sx += g.reference; sy += z - g.reference; }
  const xbar = sx / n, ybar = sy / n;
  let sxx = 0, sxy = 0, sst = 0;
  for (const g of groups) for (const z of g.values) { const dx = g.reference - xbar, dy = z - g.reference - ybar; sxx += dx * dx; sxy += dx * dy; sst += dy * dy; }
  const slope = sxx > 0 ? sxy / sxx : null;
  const constant = slope == null ? null : ybar - slope * xbar;
  let sse = 0;
  if (slope != null) for (const g of groups) for (const z of g.values) sse += (z - g.reference - constant - slope * g.reference) ** 2;
  const df = n - 2;
  const s = slope != null && df > 0 ? Math.sqrt(sse / df) : null;
  const rsq = slope != null && sst > 0 ? Math.max(0, 1 - sse / sst) : null;
  const ok = s != null && s > 0;
  const seSlope = ok ? s / Math.sqrt(sxx) : null;
  const seConst = ok ? s * Math.sqrt(1 / n + xbar * xbar / sxx) : null;
  const tSlope = ok ? slope / seSlope : null, tConst = ok ? constant / seConst : null;
  const pSlope = ok ? tTwoSided(Math.abs(tSlope), df) : null, pConst = ok ? tTwoSided(Math.abs(tConst), df) : null;
  let ssWithin = 0;
  const refs = groups.map((g) => {
    const m = g.values.length;
    let sb = 0; for (const z of g.values) sb += z - g.reference;
    const avg = sb / m;
    let ss = 0; for (const z of g.values) ss += (z - g.reference - avg) ** 2;
    ssWithin += ss;
    const sd = m > 1 ? Math.sqrt(ss / (m - 1)) : null;
    let lo = Infinity, hi = -Infinity; for (const z of g.values) { const b = z - g.reference; if (b < lo) lo = b; if (b > hi) hi = b; }
    const range = hi - lo;
    const rs = useRange && m > 1 ? rangeSigma([{ range, m }]) : null;
    const sigma = useRange ? (rs ? rs.sigma : null) : sd;
    const dfi = useRange ? (rs ? rs.df : null) : m - 1;
    const t = sigma > 0 ? Math.abs(avg) / (sigma / Math.sqrt(m)) : null;
    const p = t == null ? null : tTwoSided(t, dfi);
    return { reference: g.reference, m, avgBias: avg, sd, range, sigma, t, p, df: dfi, pctBias: pv ? 100 * Math.abs(avg) / pv : null, significant: p != null && p < GUIDE.alpha };
  });
  const dfPooled = n - groups.length;
  const sPooled = dfPooled > 0 ? Math.sqrt(ssWithin / dfPooled) : null;
  const rsAll = useRange ? rangeSigma(refs.filter((q) => q.m > 1).map((q) => ({ range: q.range, m: q.m }))) : null;
  const sigmaBias = useRange ? (rsAll ? rsAll.sigma : null) : sPooled;
  const dfBias = useRange ? (rsAll ? rsAll.df : null) : dfPooled;
  const tBias = sigmaBias > 0 ? Math.abs(ybar) / (sigmaBias / Math.sqrt(n)) : null;
  const pBias = tBias == null ? null : tTwoSided(tBias, dfBias);
  const tq = df > 0 ? tInv2(0.05, df) : null;
  const band = (x) => (ok ? tq * s * Math.sqrt(1 / n + (x - xbar) ** 2 / sxx) : null);
  const xmin = groups[0].reference, xmax = groups[groups.length - 1].reference;
  let zeroInBand = null;
  if (ok) {
    zeroInBand = true;
    for (let i = 0; i <= 400; i++) { const x = xmin + (xmax - xmin) * i / 400, f = constant + slope * x, h = band(x); if (f - h > 0 || f + h < 0) { zeroInBand = false; break; } }
  }
  return { n, g: groups.length, xbar, sxx, slope, constant, s, rsq, df, seSlope, seConst, tSlope, tConst, pSlope, pConst,
    linearity: pv && slope != null ? Math.abs(slope) * pv : null, pctLinearity: slope == null ? null : 100 * Math.abs(slope),
    avgBias: ybar, pctBias: pv ? 100 * Math.abs(ybar) / pv : null, sPooled, sigmaBias, tBias, pBias, dfBias, refs, method: how, d2star: rsAll ? rsAll.d2star : null, tq, band, zeroInBand, xmin, xmax,
    linearityPresent: pSlope != null && pSlope < GUIDE.alpha, processVariation: pv };
}

/** Full run from the form: text + settings -> result or a clear error. */
export function analyze(text, settings) {
  const st = readSettings(settings);
  if (!st.ok) return st;
  const ps = parseStudy(text);
  if (!ps.ok) return ps;
  const r = compute(ps.groups, { processVariation: st.processVariation, method: st.method });
  if (r.n < 3) return fail('At least 3 measurements in total are needed for the regression (AIAG asks for 5 parts measured 10 or more times each).');
  if (!(r.s > 0)) return fail('Every bias falls exactly on a straight line (or all are identical), so the spread around the line is 0 and the t-tests cannot be computed. Check the data, or measure with more digits.');
  const check = [r.slope, r.constant, r.s, r.seSlope, r.seConst, r.avgBias];
  if (!check.every(Number.isFinite)) return fail('The values are too large or too spread out to analyze reliably. Check for typos, or rescale the measurements.');
  const notes = [];
  if (r.g < 5) notes.push(`Only ${r.g} reference values: the AIAG manual asks for at least 5 parts covering the operating range of the gage.`);
  const few = r.refs.filter((x) => x.m < 10).length;
  if (few) notes.push(`${few} reference value(s) have fewer than 10 measurements: AIAG recommends 10 or more per part (Minitab's example uses 12).`);
  const single = r.refs.filter((x) => x.m < 2).length;
  if (single) notes.push(`${single} reference value(s) have a single measurement, so their own bias test cannot be computed (they still count in the line).`);
  if (st.method === 'range' && r.method === 'sd') notes.push(`A reference value has more than ${RANGE_MAX_M} measurements, so the range method does not apply: the bias tests use the sample standard deviation method instead.`);
  if (r.processVariation == null) notes.push('Add the process variation to get Linearity and %Bias (Minitab uses the study variation of a gage R&R, or 6 x the process standard deviation).');
  return { ok: true, groups: ps.groups, settings: st, ...r, notes };
}

const pEq = (p) => { const t = fmtP(p); return t.startsWith('<') ? 'p ' + t : 'p = ' + t; };

export function verdictText(r) {
  const head = r.linearityPresent ? 'Linearity present' : 'No significant linearity';
  const lin = `Slope ${fmt(r.slope)} (${pEq(r.pSlope)}): ${r.linearityPresent ? 'the bias changes across the range of reference values.' : 'the bias does not change significantly across the range.'}`;
  const band = r.zeroInBand == null ? '' : r.zeroInBand
    ? 'The bias = 0 line lies entirely inside the 95% confidence band of the fitted line (AIAG acceptance condition for linearity).'
    : 'The bias = 0 line leaves the 95% confidence band of the fitted line somewhere in the range (AIAG: linearity not acceptable without further analysis).';
  const sig = r.refs.filter((x) => x.significant).length;
  const bias = `Average bias ${fmt(r.avgBias)} (${pEq(r.pBias)}); ${sig} of ${r.g} reference values have a significant bias at 0.05.`;
  return { head, lin, band, bias };
}

export function resultsCSV(r, sep = ',') {
  const q = (v) => { const s = formulaSafe(String(v ?? ''), sep); return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const num = (v) => (v == null || !Number.isFinite(v) ? '' : String(Number(v.toPrecision(10))));
  const v = verdictText(r);
  const rows = [
    ['Gage Linearity and Bias Study (Jarbas Labs)', '', '', '', '', '', '', ''],
    ['Process variation', num(r.processVariation)], ['Bias test method', METHODS[r.method]], ['n (measurements)', r.n], ['Reference values', r.g],
    ['Slope', num(r.slope), 'SE', num(r.seSlope), 'p', num(r.pSlope)],
    ['Constant', num(r.constant), 'SE', num(r.seConst), 'p', num(r.pConst)],
    ['S', num(r.s)], ['R-sq', num(r.rsq)], ['Linearity (|slope| x process variation)', num(r.linearity)], ['%Linearity', num(r.pctLinearity)],
    ['Average bias', num(r.avgBias), '%Bias', num(r.pctBias), 'p', num(r.pBias)],
    ['Verdict (slope p < 0.05)', v.head], ['Bias = 0 inside 95% band', r.zeroInBand ? 'Yes' : 'No'], [''],
    ['Reference', 'n', 'Average bias', r.method === 'range' ? 'Sigma (range / d2*)' : 'Std dev', '%Bias', 't', 'df', 'p'],
    ...r.refs.map((x) => [num(x.reference), x.m, num(x.avgBias), num(x.sigma), num(x.pctBias), num(x.t), num(x.df), num(x.p)]),
    [''], ['Reference', 'Measurement', 'Bias'],
    ...r.groups.flatMap((g) => g.values.map((z) => [num(g.reference), num(z), num(z - g.reference)])),
  ];
  return rows.map((row) => row.map(q).join(sep)).join('\r\n') + '\r\n';
}

/** Made-up example: 5 masters (2-10 mm), 10 readings each, a slight negative slope. Not from any manual. */
export const EXAMPLE = [
  'Reference\tReadings',
  '2\t2.06\t2.04\t2.08\t2.03\t2.05\t2.07\t2.04\t2.06\t2.05\t2.02',
  '4\t4.03\t4.02\t4.05\t4.01\t4.04\t4.02\t4.03\t4.00\t4.03\t4.02',
  '6\t6.01\t5.99\t6.02\t6.00\t5.98\t6.01\t6.00\t6.02\t5.99\t6.00',
  '8\t7.98\t7.97\t8.00\t7.96\t7.99\t7.98\t7.97\t7.99\t7.98\t7.96',
  '10\t9.96\t9.94\t9.97\t9.95\t9.93\t9.96\t9.95\t9.97\t9.94\t9.95',
].join('\n');
export const EXAMPLE_SETTINGS = { processVariation: '1.2' };
