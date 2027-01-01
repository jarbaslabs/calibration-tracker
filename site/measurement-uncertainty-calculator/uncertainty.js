// Measurement uncertainty budget (GUM). Pure functions, no DOM.
// Sources (read 31/12/2026):
//   JCGM 100:2008 (GUM), 4.2: Type A from n readings: mean, experimental standard deviation s, s(mean) = s / sqrt(n),
//     degrees of freedom n - 1. 4.3.7 rectangular a / sqrt(3); 4.3.9 triangular a / sqrt(6); 4.3.4/4.3.3 a certificate
//     U with its k: u = U / k. U-shaped (arcsine) a / sqrt(2) as in EA-4/02 M:2022 and UKAS M3003.
//   GUM 5.1.2: combined standard uncertainty uc = sqrt(sum (ci u(xi))^2) for uncorrelated inputs (root sum of squares).
//   GUM G.4.1, (G.2b): Welch-Satterthwaite nu_eff = uc^4 / sum((ci ui)^4 / nu_i); nu_i infinite for most Type B.
//   GUM G.4.1 / G.6.4: k = t_p(nu_eff) at p = 95.45% (k = 2 when nu_eff is infinite), nu_eff truncated to the next
//     lower integer. GUM 6.2.1: U = k uc. GUM 7.2.6: report uncertainties with at most two significant digits.
import { num, fmt, Phi } from '../tur-calculator/tur.js';
import { tInv2 } from '../gage-linearity-and-bias-study/linearity.js';
import { parseValues } from '../type-1-gage-study/type1.js';
import { formulaSafe } from '../calib.js';

export { fmt };
export const LIMITS = { rows: 50, nameChars: 60, unitChars: 20 };
/** Coverage probability of k = 2 for a normal distribution: 95.44997%. */
export const P95 = Phi(2) - Phi(-2);
export const DIST = {
  normal: { label: 'Normal', divisor: 2 },
  rect: { label: 'Rectangular', divisor: Math.sqrt(3) },
  tri: { label: 'Triangular', divisor: Math.sqrt(6) },
  u: { label: 'U-shaped', divisor: Math.sqrt(2) },
};
export const DIST_NOTE = { normal: 'k from the certificate (often 2)', rect: '√3', tri: '√6', u: '√2' };

const fail = (error) => ({ ok: false, error });
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
/** Free text (source names, units): controls, bidi and zero-width removed, trimmed, cut to max characters. */
export function cleanText(s, max) {
  return [...String(s ?? '').replace(INVISIBLE, '').trim()].slice(0, max).join('');
}

/** Student t coverage factor at 95.45% (the k = 2 probability) for nu degrees of freedom; nu truncated down. */
export function kFor(nu) {
  if (nu == null || nu === Infinity) return 2;
  const d = Math.floor(nu + 1e-9);
  if (!(d >= 1)) return NaN;
  if (d > 1e7) return 2;
  return tInv2(1 - P95, d);
}

/** Type A from repeated readings. reportAs 'mean' -> s / sqrt(n); 'single' -> s. */
export function typeA(text, reportAs = 'mean') {
  const p = parseValues(text);
  if (!p.ok) return /^At least 2/.test(p.error) ? fail('At least 2 readings are needed to estimate a Type A standard deviation (n - 1 degrees of freedom).') : p;
  const v = p.values, n = v.length;
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const s = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const sMean = s / Math.sqrt(n);
  return { ok: true, n, mean, s, sMean, u: reportAs === 'single' ? s : sMean, dof: n - 1, reportAs: reportAs === 'single' ? 'single' : 'mean' };
}

/**
 * One budget row (strings ok): { name, type 'A'|'B', value, dist, divisor, c, dof }.
 * value: Type A = standard uncertainty; Type B normal = expanded U (divisor = its k); rect/tri/U = half-width a.
 * divisor blank -> the distribution's default (Type A: 1). c blank -> 1. dof blank -> infinite.
 */
export function readRow(r = {}, i = 0) {
  const at = `Row ${i + 1}`;
  const name = cleanText(r.name, LIMITS.nameChars) || `Source ${i + 1}`;
  const type = r.type === 'A' ? 'A' : 'B';
  const dist = type === 'A' ? 'normal' : (DIST[r.dist] ? r.dist : 'rect');
  const value = num(r.value);
  if (value == null) return fail(`${at} (${name}): type the value (for Type B the half-width a, or U from a certificate).`);
  if (Number.isNaN(value)) return fail(`${at} (${name}): the value is not a number. Type it like 0.0005 or 5e-4.`);
  if (value < 0) return fail(`${at} (${name}): the value must be 0 or more (an uncertainty has no sign; put the sign in the sensitivity coefficient).`);
  let divisor = num(r.divisor);
  if (divisor == null) divisor = type === 'A' ? 1 : DIST[dist].divisor;
  if (Number.isNaN(divisor) || !(divisor > 0 && divisor <= 100)) return fail(`${at} (${name}): the divisor must be a number above 0 (2 for a certificate with k = 2, 1.732 for rectangular).`);
  let c = num(r.c);
  if (c == null) c = 1;
  if (Number.isNaN(c)) return fail(`${at} (${name}): the sensitivity coefficient is not a number (use 1 when the input is in the same units as the result).`);
  let dof = num(r.dof);
  if (Number.isNaN(dof)) return fail(`${at} (${name}): degrees of freedom must be a number (n - 1 for Type A), or leave it empty for infinite.`);
  if (dof != null && !(dof >= 1)) return fail(`${at} (${name}): degrees of freedom must be 1 or more (n - 1 for n readings), or leave it empty for infinite.`);
  if (dof == null) dof = Infinity;
  const u = value / divisor, ci = c * u;
  if (!Number.isFinite(ci)) return fail(`${at} (${name}): the value times the sensitivity coefficient is too large to calculate.`);
  return { ok: true, name, type, dist, value, divisor, c, dof, u, ci };
}

/** Whole budget. settings: { kMode 't'|'fixed', k, units }. */
export function analyze(rows = [], settings = {}) {
  const filled = rows.filter((r) => r && ['name', 'value', 'divisor', 'c', 'dof'].some((f) => String(r[f] ?? '').trim() !== ''));
  if (!filled.length) return fail('Add at least one source of uncertainty: type its value, or paste repeated readings for a Type A source.');
  if (filled.length > LIMITS.rows) return fail(`Too many sources: the limit is ${LIMITS.rows}. Combine small ones first.`);
  const src = [];
  for (let i = 0; i < filled.length; i++) { const r = readRow(filled[i], rows.indexOf(filled[i])); if (!r.ok) return r; src.push(r); }
  const kMode = settings.kMode === 'fixed' ? 'fixed' : 't';
  let kFixed = num(settings.k);
  if (kMode === 'fixed') {
    if (kFixed == null) kFixed = 2;
    if (Number.isNaN(kFixed) || !(kFixed >= 0.5 && kFixed <= 10)) return fail('The fixed coverage factor k must be between 0.5 and 10 (usually 2).');
  }
  const units = cleanText(settings.units, LIMITS.unitChars);
  // Scale-free sums: divide by the largest contribution before squaring (no overflow at 1e100, no underflow at 1e-100).
  const big = Math.max(...src.map((s) => Math.abs(s.ci)));
  if (big === 0) return fail('Every contribution is 0, so there is no uncertainty to combine. Check the values and sensitivity coefficients.');
  const sq = src.map((s) => (s.ci / big) ** 2);
  const sum = sq.reduce((a, b) => a + b, 0);
  const uc = big * Math.sqrt(sum);
  let den = 0;
  for (let i = 0; i < src.length; i++) if (Number.isFinite(src[i].dof)) den += (sq[i] / sum) ** 2 / src[i].dof;
  const nuEff = den > 0 ? 1 / den : Infinity;
  const k = kMode === 'fixed' ? kFixed : kFor(nuEff);
  const U = k * uc;
  const sources = src.map((s, i) => ({ ...s, pct: 100 * sq[i] / sum }));
  const notes = [];
  const top = sources.reduce((a, b) => (b.pct > a.pct ? b : a));
  if (sources.length > 1 && top.pct >= 80) notes.push(`"${top.name}" is ${fmtPct(top.pct)} of the variance: reducing it is the only change that moves U much.`);
  if (kMode === 't' && Number.isFinite(nuEff) && nuEff < 10) notes.push(`Only ${fmt(nuEff, 3)} effective degrees of freedom, so k is ${fmt(k, 4)} instead of 2. More readings in the Type A sources lower k.`);
  if (kMode === 'fixed' && Number.isFinite(nuEff) && nuEff < 30 && Math.abs(k - 2) < 1e-12) notes.push(`With ${fmt(nuEff, 3)} effective degrees of freedom, k = 2 covers less than 95%. The Student t value here is ${fmt(kFor(nuEff), 4)}.`);
  if (sources.some((s) => s.type === 'B' && s.dist === 'normal' && s.divisor === 1)) notes.push('A normal Type B source has divisor 1: that is right only if its value is already a standard uncertainty. For a certificate U, use its k.');
  return { ok: true, sources, uc, nuEff, k, kMode, U, reported: round2(U), units, notes };
}

/** Two significant digits (GUM 7.2.6), rounded to nearest. */
export function round2(v) {
  if (!(v > 0) || !Number.isFinite(v)) return v;
  return Number(v.toPrecision(2));
}
export function fmtPct(p) {
  if (p == null || !Number.isFinite(p)) return '–';
  if (p > 0 && p < 0.01) return '< 0.01%';
  return (Math.round(p * 10) / 10).toFixed(1) + '%';
}
export const fmtDof = (d) => (d == null || d === Infinity ? '∞' : fmt(d, 4));

/** TUR page link; turLink() adds #U=&k= so the TUR page pre-fills them. */
export const TUR_LINK = '../tur-calculator/';
// Link that pre-fills U and k (and units) in the TUR calculator; numbers only, read by parseHandoff there.
export function turLink(r) {
  if (!r || !(r.reported > 0) || !(r.k > 0)) return TUR_LINK;
  const q = new URLSearchParams({ U: String(r.reported), k: String(Number(r.k.toFixed(4))) });
  if (r.units) q.set('units', String(r.units).slice(0, 20));
  return TUR_LINK + '#' + q.toString();
}

export function resultsCSV(res, sep = ',') {
  const q = (v) => { const s = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(String(v ?? '')) ? String(v) : formulaSafe(String(v ?? ''), sep); return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const n = (v) => (v == null ? '' : v === Infinity ? 'infinite' : !Number.isFinite(v) ? '' : String(Number(v.toPrecision(12))));
  const rows = [
    ['Measurement Uncertainty Calculator (Jarbas Labs)'],
    ['Units', res.units],
    [],
    ['Source', 'Type', 'Distribution', 'Value', 'Divisor', 'Standard uncertainty u', 'Sensitivity c', 'Contribution |c x u|', 'Degrees of freedom', 'Contribution %'],
    ...res.sources.map((s) => [s.name, s.type, s.type === 'A' ? 'Type A (normal)' : DIST[s.dist].label, n(s.value), n(s.divisor), n(s.u), n(s.c), n(Math.abs(s.ci)), n(s.dof), n(s.pct)]),
    [],
    ['Combined standard uncertainty uc', n(res.uc)],
    ['Effective degrees of freedom (Welch-Satterthwaite)', n(res.nuEff)],
    ['Coverage factor k', n(res.k)],
    ['k method', res.kMode === 'fixed' ? 'fixed' : 'Student t at 95.45%'],
    ['Expanded uncertainty U = k x uc', n(res.U)],
    ['U reported (2 significant digits)', n(res.reported)],
  ];
  return rows.map((row) => row.map(q).join(sep)).join('\r\n') + '\r\n';
}

/** Example: a 0-25 mm micrometer checked with a 25 mm gauge block (values made up for the example, not from a real lab). */
export const EXAMPLE_ROWS = [
  { name: 'Repeatability (10 readings)', type: 'A', value: '0.00042', dist: 'normal', divisor: '1', c: '1', dof: '9' },
  { name: 'Gauge block certificate', type: 'B', value: '0.00006', dist: 'normal', divisor: '2', c: '1', dof: '' },
  { name: 'Resolution 0.001 mm (a = half)', type: 'B', value: '0.0005', dist: 'rect', divisor: '', c: '1', dof: '' },
  { name: 'Temperature difference', type: 'B', value: '0.00029', dist: 'rect', divisor: '', c: '1', dof: '' },
];
export const EXAMPLE_SETTINGS = { kMode: 't', k: '2', units: 'mm' };
