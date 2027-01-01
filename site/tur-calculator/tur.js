// Test Uncertainty Ratio (TUR), TAR, guard bands, false accept risk and the ILAC-G8 decision. Pure functions, no DOM.
// Sources (read 31/12/2026):
//   ANSI/NCSL Z540.3 (and its Handbook), 3.11 / 5.3: TUR = span of the UUT tolerance / (2 x 95% expanded uncertainty
//     of the calibration process); 4:1 is the usual minimum when false accept risk is not computed; PFA <= 2%.
//   ILAC-G8:09/2019, 1.13: TUR = TL / U (TL = half of a symmetric tolerance; same number as Z540.3 then).
//   ILAC-G8:09/2019, 4.2.3 + Table 1: guard band w = r x U, acceptance limit AL = TL - w; non-binary statement
//     Pass / Conditional Pass [TL-w, TL] / Conditional Fail [TL, TL+w] / Fail (> TL+w); w = U gives < 2.5% specific PFA.
//   JCGM 106:2012 (normal PDF): probability that the true value is inside [LSL, USL] given the measured value y and
//     standard uncertainty u is Phi((USL-y)/u) - Phi((LSL-y)/u).
//   Global PFA/PFR (Z540.3 Handbook method 6 style, NCSLI RP-18): true value x ~ N(center, sp) with sp set so that
//     P(LSL <= x <= USL) = EOPR; measured y = x + e, e ~ N(0, u). PFA = P(x outside tolerance, y inside acceptance).
//   Dobbert (2008, "A guard-band strategy for managing false-accept risk", NCSLI): managed guard band
//     w = M x U95 with M = 1.04 - exp(0.38 ln(TUR) - 0.54) (0 when negative, TUR >= ~4.6), PFA <= 2% for any EOPR.
import { formulaSafe } from '../calib.js';

export const MAX_ABS = 1e100;
export const DEFAULTS = { k: 2, target: 4, r: 1, eopr: 95 };

const fail = (error) => ({ ok: false, error });

/** Text -> number: '' -> null, bad/huge -> NaN. Decimal comma ok. */
export function num(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) <= MAX_ABS ? v : NaN;
  const t = String(v).trim().replace(/−/g, '-').replace(/\s+/g, '');
  if (t === '') return null;
  if (t.length > 40) return NaN;
  const s = /^[+-]?\d*,\d+(e[+-]?\d+)?$/i.test(t) ? t.replace(',', '.') : t;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return NaN;
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) <= MAX_ABS ? n : NaN;
}

/** TUR fields: a leading ± or +/- copied from the spec is dropped ("±0.02" -> 0.02). */
const pm = (v) => (typeof v === 'string' ? v.trim().replace(/^(±|\+\s*\/\s*-|\+-)\s*/, '') : v);
/** "0.02 mm" -> { number: '0.02', unit: 'mm' }, else null (number followed by unit text). */
export function unitTail(v) {
  if (typeof v !== 'string' || v.length > 60) return null;
  const m = pm(v).match(/^([+\-−]?(?:\d+[.,]?\d*|[.,]\d+)(?:e[+-]?\d+)?)\s*([a-zµμ°%"'][^\d]{0,19})$/i);
  return m && num(m[1]) != null && !Number.isNaN(num(m[1])) ? { number: m[1], unit: m[2].trim() } : null;
}

/** Standard normal CDF, double precision (W. J. Cody / Hart-West algorithm, |error| ~ 1e-15). */
export function Phi(x) {
  if (Number.isNaN(x)) return NaN;
  if (x === Infinity) return 1;
  if (x === -Infinity) return 0;
  const z = Math.abs(x);
  let c;
  if (z > 37) c = 0;
  else {
    const e = Math.exp(-z * z / 2);
    if (z < 7.07106781186547) {
      let n = 3.52624965998911e-2 * z + 0.700383064443688;
      n = n * z + 6.37396220353165; n = n * z + 33.912866078383; n = n * z + 112.079291497871;
      n = n * z + 221.213596169931; n = n * z + 220.206867912376;
      let d = 8.83883476483184e-2 * z + 1.75566716318264;
      d = d * z + 16.064177579207; d = d * z + 86.7807322029461; d = d * z + 296.564248779674;
      d = d * z + 637.333633378831; d = d * z + 793.826512519948; d = d * z + 440.413735824752;
      c = e * n / d;
    } else {
      let b = z + 0.65; b = z + 4 / b; b = z + 3 / b; b = z + 2 / b; b = z + 1 / b;
      c = e / b / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}
const phi = (x) => Math.exp(-x * x / 2) / 2.5066282746310002;

/** Dobbert managed guard band multiplier M (w = M x U95). 0 when TUR is high enough (about 4.6:1 and up). */
export function dobbertM(tur) {
  if (!(tur > 0) || !Number.isFinite(tur)) return NaN;
  return Math.max(0, 1.04 - Math.exp(0.38 * Math.log(tur) - 0.54));
}

/**
 * Read the form. Tolerance: mode 'sym' (nominal +- tol) or 'limits' (LSL, USL, nominal optional = midpoint).
 * Uncertainty: mode 'U' (expanded U with its k) or 'u' (standard uncertainty). Standard accuracy (+-) optional.
 */
export function readInputs(f = {}) {
  for (const [key, label] of [['nominal', 'nominal value'], ['tol', 'tolerance'], ['lsl', 'lower limit'], ['usl', 'upper limit'], ['unc', 'uncertainty'], ['acc', 'standard accuracy'], ['measured', 'measured value']]) {
    const t = unitTail(f[key]);
    if (t) return fail(`The ${label} "${t.number} ${t.unit}" has unit text: type the number only (${t.number}) and put ${t.unit} in Units.`);
  }
  f = { ...f, tol: pm(f.tol), acc: pm(f.acc), unc: pm(f.unc) };
  const mode = f.tolMode === 'limits' ? 'limits' : 'sym';
  let nominal = num(f.nominal), lsl, usl, symTol = null;
  if (Number.isNaN(nominal)) return fail('The nominal value is not a number between -1e100 and 1e100.');
  if (mode === 'sym') {
    const tol = num(f.tol);
    if (nominal == null) return fail('Type the nominal value (the value the instrument should read).');
    if (tol == null) return fail('Type the tolerance (the ± limit from the specification).');
    if (Number.isNaN(tol)) return fail('The tolerance is not a number between -1e100 and 1e100.');
    if (!(tol > 0)) return fail('The tolerance must be greater than 0 (type it as ± value, for example 0.05).');
    lsl = nominal - tol; usl = nominal + tol; symTol = tol;
  } else {
    lsl = num(f.lsl); usl = num(f.usl);
    if (lsl == null || usl == null) return fail('Type both the lower and the upper tolerance limit.');
    if (Number.isNaN(lsl) || Number.isNaN(usl)) return fail('The tolerance limits must be numbers between -1e100 and 1e100.');
    if (!(usl > lsl)) return fail('The upper limit must be greater than the lower limit.');
    if (nominal == null) nominal = lsl + (usl - lsl) / 2;
  }
  const span = symTol != null ? 2 * symTol : usl - lsl;
  if (!Number.isFinite(span) || !(span > 0)) return fail('The tolerance is too small or too large to calculate.');
  // Limits too close for floating point next to their size (e.g. 1e20 ± 1e-5).
  if (span / Math.max(Math.abs(lsl), Math.abs(usl)) < 1e-12) return fail('The tolerance is too small next to the nominal value for exact arithmetic. Enter values as deviations from nominal (nominal 0).');
  const uMode = f.uMode === 'u' ? 'u' : 'U';
  const uv = num(f.unc);
  if (uv == null) return fail(uMode === 'U' ? 'Type the expanded uncertainty U of the calibration.' : 'Type the standard uncertainty u of the calibration.');
  if (Number.isNaN(uv) || !(uv > 0)) return fail('The uncertainty must be a number greater than 0.');
  let k = uMode === 'U' ? num(f.k ?? DEFAULTS.k) : 1;
  if (k == null) k = DEFAULTS.k;
  if (Number.isNaN(k) || !(k >= 0.5 && k <= 10)) return fail('The coverage factor k must be between 0.5 and 10 (usually 2).');
  const u = uv / k;
  if (!(u > 0) || !Number.isFinite(u)) return fail('The uncertainty is too small to calculate.');
  if (u / span < 1e-9) return fail('The uncertainty is less than a billionth of the tolerance. Check the units of U and the tolerance.');
  let acc = num(f.acc);
  if (Number.isNaN(acc)) return fail('The standard accuracy is not a number between -1e100 and 1e100.');
  if (acc != null && !(acc > 0)) return fail('The accuracy of the standard must be greater than 0 (type it as ± value), or leave it empty.');
  let target = num(f.target ?? DEFAULTS.target);
  if (target == null) target = DEFAULTS.target;
  if (Number.isNaN(target) || !(target > 0 && target <= 1000)) return fail('The required ratio must be between 0 and 1000 (4 means 4:1).');
  const gb = ['ilac', 'dobbert', 'none'].includes(f.gbMethod) ? f.gbMethod : 'ilac';
  let r = num(f.r ?? DEFAULTS.r);
  if (r == null) r = DEFAULTS.r;
  if (gb === 'ilac' && (Number.isNaN(r) || !(r >= 0 && r <= 10))) return fail('The guard band multiplier r must be between 0 and 10 (1 means w = U).');
  let eopr = num(f.eopr);
  if (Number.isNaN(eopr) || (eopr != null && !(eopr >= 1 && eopr <= 99.99))) return fail('The in-tolerance rate (EOPR) must be between 1 and 99.99 %, or leave it empty.');
  const measured = num(f.measured);
  if (Number.isNaN(measured)) return fail('The measured value is not a number between -1e100 and 1e100.');
  if (measured != null && Math.abs(measured - nominal) > 1e6 * span) return fail('The measured value is more than a million tolerances away from nominal. Check the units.');
  const units = [...String(f.units ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').trim()].slice(0, 20).join('');
  return { ok: true, nominal, lsl, usl, span, u, U95: uMode === 'U' ? uv : 2 * u, k, uEntered: uv, uMode, acc, target, gb, r, eopr, measured, units };
}

/** Simpson's rule on [a, b] with n (even) intervals. */
function simpson(f, a, b, n = 2000) {
  if (!(b > a)) return 0;
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return s * h / 3;
}

/** Process spread sp so that P(lo <= x <= hi) = p, x ~ N(c, sp), c inside (lo, hi). Bisection on log sp. */
export function spreadForEopr(lo, hi, c, p) {
  const inside = (s) => Phi((hi - c) / s) - Phi((lo - c) / s);
  let a = (hi - lo) * 1e-6, b = (hi - lo) * 1e6;
  for (let i = 0; i < 200; i++) {
    const m = Math.sqrt(a * b);
    if (inside(m) > p) a = m; else b = m;
    if (b / a < 1 + 1e-13) break;
  }
  return Math.sqrt(a * b);
}

/**
 * Global (average) false accept and false reject risk. Works in units of the half tolerance, centred on the
 * tolerance midpoint, so huge or tiny values do not lose precision.
 * lsl/usl: tolerance; al/ah: acceptance limits; c: centre of the UUT population; u: standard uncertainty; eopr 0-1.
 */
export function globalRisk({ lsl, usl, al, ah, c, u, eopr }) {
  const mid = lsl + (usl - lsl) / 2, h = (usl - lsl) / 2;
  const L = -1, U = 1, A1 = (al - mid) / h, A2 = (ah - mid) / h, C = (c - mid) / h, s = u / h;
  const sp = spreadForEopr(L, U, C, eopr);
  const acc = (x) => (A2 > A1 ? Phi((A2 - x) / s) - Phi((A1 - x) / s) : 0);
  const fx = (x) => phi((x - C) / sp) / sp;
  const W = 12;
  // Lower tail x < L: density negligible below C - W sp, accept chance negligible below A1 - W s.
  const loA = Math.max(C - W * sp, A1 - W * s);
  const pfaLo = A2 > A1 && loA < L ? simpson((x) => fx(x) * acc(x), loA, L) : 0;
  const hiB = Math.min(C + W * sp, A2 + W * s);
  const pfaHi = A2 > A1 && hiB > U ? simpson((x) => fx(x) * acc(x), U, hiB) : 0;
  // PFR: x inside tolerance, y outside acceptance. Split at acceptance limits for accuracy near the steps.
  const pts = [L, Math.max(L, Math.min(U, A1)), Math.max(L, Math.min(U, A2)), U].sort((a, b) => a - b);
  let pfr = 0;
  for (let i = 0; i < 3; i++) pfr += simpson((x) => fx(x) * (1 - acc(x)), pts[i], pts[i + 1], 1000);
  return { pfa: Math.max(0, pfaLo + pfaHi), pfr: Math.max(0, Math.min(1, pfr)), sp: sp * h };
}

/** ILAC-G8 non-binary statement for a measured value y with guard band w (AL = TL - w). */
export function decide(y, lsl, usl, w) {
  // Tiny slack (1e-12 of the tolerance) so 100 + 0.05 typed as 100.05 counts as on the limit.
  const e = (usl - lsl) * 1e-12;
  const aLo = lsl + w, aHi = usl - w;
  if (y >= lsl - e && y <= usl + e) {
    if (aLo < aHi && y >= aLo - e && y <= aHi + e) return 'pass';
    return 'conditional pass';
  }
  if (w > 0 && y >= lsl - w - e && y <= usl + w + e) return 'conditional fail';
  return 'fail';
}

export const DECISION_TEXT = {
  pass: 'Pass',
  'conditional pass': 'Conditional pass',
  'conditional fail': 'Conditional fail',
  fail: 'Fail',
};

/** Everything from the form. */
export function analyze(form) {
  const p = readInputs(form);
  if (!p.ok) return p;
  const { lsl, usl, span, U95, u, acc, target, gb, nominal, measured, eopr } = p;
  const tur = span / (2 * U95);
  const tar = acc == null ? null : span / (2 * acc);
  let w, M = null, r = null;
  if (gb === 'none') w = 0;
  else if (gb === 'dobbert') { M = dobbertM(tur); w = M * U95; }
  else { r = p.r; w = r * U95; }
  const al = lsl + w, ah = usl - w;
  const empty = !(ah > al);
  const notes = [];
  if (empty) notes.push(`The guard band (${fmt(w)}) is at least half of the tolerance, so the acceptance zone is empty: no result can get a plain Pass. Reduce the uncertainty or use a smaller guard band.`);
  if (U95 * 2 > span && !empty) notes.push('The 95% uncertainty interval (± U) is wider than the tolerance itself. The calibration cannot tell in- from out-of-tolerance reliably.');
  if (p.uMode === 'U' && (p.k < 1.9 || p.k > 2.6)) notes.push(`Your U uses k = ${fmt(p.k)}. TUR and the guard band treat U as the 95% interval, as calibration certificates report it (ILAC-P14). If your U is not at about 95% coverage, choose "Standard uncertainty u" and enter U / k.`);
  if (p.uMode === 'u') notes.push(`You entered a standard uncertainty u. TUR and the guard band use U95 = 2 × u = ${fmt(U95)}.`);
  let risk = null;
  if (eopr != null) {
    const c = Math.min(usl, Math.max(lsl, nominal));
    risk = globalRisk({ lsl, usl, al, ah, c, u, eopr: eopr / 100 });
    if (!(nominal >= lsl && nominal <= usl)) notes.push('The nominal value is outside the tolerance; the risk model centres the instrument population at the nearest limit.');
  }
  let decision = null;
  if (measured != null) {
    const pin = Phi((usl - measured) / u) - Phi((lsl - measured) / u);
    decision = { y: measured, result: decide(measured, lsl, usl, w), pIn: Math.max(0, Math.min(1, pin)), error: measured - nominal };
  }
  return {
    ok: true, inputs: p, tur, tar, meetsTur: tur >= target * (1 - 1e-9), meetsTar: tar == null ? null : tar >= target * (1 - 1e-9),
    w, M, r, al, ah, empty, risk, decision, notes,
  };
}

/** Display number: 6 significant digits, small values in fixed notation. */
export function fmt(v, sig = 6) {
  if (v == null) return '–';
  if (Number.isNaN(v)) return '–';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e9) return String(Number(v.toPrecision(sig)));
  return v.toExponential(sig - 1).replace(/\.?0+e/, 'e'); // 5.37e-4, not 5.37000e-4
}
export const ratio = (v) => (v == null ? '–' : fmt(v, 3) + ':1');
export function pct(p) {
  if (p == null || !Number.isFinite(p)) return '–';
  const x = p * 100;
  if (x === 0) return '0%';
  if (x < 0.001) return '< 0.001%';
  if (x > 99.999 && x < 100) return '> 99.999%';
  return String(Number(x.toPrecision(3))) + '%';
}

export function resultsCSV(res, sep = ',') {
  const q = (v) => { const s = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(String(v ?? '')) ? String(v) : formulaSafe(String(v ?? ''), sep); return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const n = (v) => (v == null || !Number.isFinite(v) ? '' : String(Number(v.toPrecision(12))));
  const p = res.inputs;
  const rows = [
    ['TUR & TAR Calculator (Jarbas Labs)', ''],
    ['Units', p.units],
    ['Nominal', n(p.nominal)], ['Lower tolerance limit', n(p.lsl)], ['Upper tolerance limit', n(p.usl)],
    ['Uncertainty entered', n(p.uEntered)], ['Entered as', p.uMode === 'U' ? `expanded U, k = ${p.k}` : 'standard uncertainty u'],
    ['Standard uncertainty u', n(p.u)], ['U95 (about 95%)', n(p.U95)],
    ['TUR (Z540.3: span / 2 U95)', n(res.tur)], ['Required ratio', n(p.target)], ['TUR meets required ratio', res.meetsTur ? 'yes' : 'no'],
    ['Standard accuracy (+-)', n(p.acc)], ['TAR (tolerance / standard accuracy)', n(res.tar)],
    ['Guard band method', p.gb === 'none' ? 'none (simple acceptance)' : p.gb === 'dobbert' ? `Dobbert managed guard band, M = ${n(res.M)}` : `ILAC-G8 w = r x U, r = ${n(res.r)}`],
    ['Guard band w', n(res.w)],
    ['Lower acceptance limit', res.empty ? 'empty' : n(res.al)], ['Upper acceptance limit', res.empty ? 'empty' : n(res.ah)],
  ];
  if (res.risk) rows.push(['In-tolerance rate (EOPR %)', n(p.eopr)], ['Global false accept risk (PFA)', n(res.risk.pfa)], ['Global false reject risk (PFR)', n(res.risk.pfr)]);
  if (res.decision) rows.push(['Measured value', n(res.decision.y)], ['Decision (ILAC-G8 non-binary)', DECISION_TEXT[res.decision.result]], ['Probability true value in tolerance', n(res.decision.pIn)]);
  return rows.map((row) => row.map(q).join(sep)).join('\r\n') + '\r\n';
}

export const EXAMPLE = { nominal: '100', tolMode: 'sym', tol: '0.05', lsl: '', usl: '', uMode: 'U', unc: '0.01', k: '2', acc: '0.01', target: '4', gbMethod: 'ilac', r: '1', eopr: '95', measured: '100.045', units: 'mm' };

// Hand-off from the measurement uncertainty calculator: ../tur-calculator/#U=0.012&k=2.03 (optional units=mm).
// Pure: returns { unc, k, units } only for plain positive decimals; anything else returns null and fills nothing.
const HAND_NUM = /^\d{1,15}(\.\d{1,15})?([eE][-+]?\d{1,3})?$/;
// Status line after a hand-off: same rounding as the uncertainty page shows (k to 4 significant digits), and it
// says "from the link" because the hash may come from anywhere, not only our uncertainty calculator.
export function handoffMessage(h) {
  return `U = ${fmt(Number(h.unc))} and k = ${fmt(Number(h.k), 4)} filled in from the link. Enter the tolerance and press Calculate.`;
}
export function parseHandoff(hash) {
  if (typeof hash !== 'string' || hash.length > 200) return null;
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const U = p.get('U'), k = p.get('k');
  if (!U || !k || !HAND_NUM.test(U) || !HAND_NUM.test(k)) return null;
  const u = Number(U), kk = Number(k);
  if (!(u > 0 && u <= MAX_ABS) || !(kk >= 0.5 && kk <= 20)) return null;
  const raw = p.get('units') || '';
  const units = raw.replace(/[^\p{L}\p{N} °%µ/.·^²³-]/gu, '').slice(0, 20);
  return { unc: U, k, units };
}
