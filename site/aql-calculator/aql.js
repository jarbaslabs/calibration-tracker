// AQL sampling plans (single sampling), pure logic, no DOM, no network.
// Tables transcribed from MIL-STD-105E (US DoD, 10 May 1989, public domain), Table I (sample size code letters)
// and Tables II-A / II-B / II-C (single sampling master tables, normal / tightened / reduced). ANSI/ASQ Z1.4 and
// ISO 2859-1 keep the same single sampling tables; no text of those standards is copied here.
//
// The master tables are diagonal: along a row (code letter) and a column (AQL), the cell depends on
// d = letter index + AQL column index (A = 0 ... R = 15; 0.010 = 0 ... 1000 = 25). The quirks at the table edges
// (row A, rows R/S, the upper-right arrows) are written out below. test/aql.test.js checks every resolved cell
// against an independent transcription (CRAN AQLSchemes) and the known cells quoted in the README.

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S'];
export const AQLS = ['0.010', '0.015', '0.025', '0.040', '0.065', '0.10', '0.15', '0.25', '0.40', '0.65', '1.0', '1.5',
  '2.5', '4.0', '6.5', '10', '15', '25', '40', '65', '100', '150', '250', '400', '650', '1000'];
export const LEVELS = ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III'];
export const TYPES = ['normal', 'tightened', 'reduced'];

// Table I. Lot size ranges and the code letter for each level (S-1, S-2, S-3, S-4, I, II, III).
export const LOT_RANGES = [
  [2, 8, 'AAAAAAB'], [9, 15, 'AAAAABC'], [16, 25, 'AABBBCD'], [26, 50, 'ABBCCDE'], [51, 90, 'BBCCCEF'],
  [91, 150, 'BBCDDFG'], [151, 280, 'BCDEEGH'], [281, 500, 'BCDEFHJ'], [501, 1200, 'CCEFGJK'],
  [1201, 3200, 'CDEGHKL'], [3201, 10000, 'CDFGJLM'], [10001, 35000, 'CDFHKMN'], [35001, 150000, 'DEGJLNP'],
  [150001, 500000, 'DEGJMPQ'], [500001, Infinity, 'DEHKNQR'],
];

// Sample size of each code letter. Normal and tightened share them (S = 3150 only exists in tightened);
// reduced inspection uses smaller samples.
export const SAMPLE = {
  normal: [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000],
  tightened: [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150],
  reduced: [2, 2, 2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800],
};

// Plans along the diagonal, keyed by d = letter + column. Missing d = arrow (see masterCell).
const PLANS = {
  normal: { 14: [0, 1], 17: [1, 2], 18: [2, 3], 19: [3, 4], 20: [5, 6], 21: [7, 8], 22: [10, 11], 23: [14, 15], 24: [21, 22], 25: [30, 31], 26: [44, 45] },
  tightened: { 15: [0, 1], 18: [1, 2], 19: [2, 3], 20: [3, 4], 21: [5, 6], 22: [8, 9], 23: [12, 13], 24: [18, 19], 25: [27, 28], 26: [41, 42] },
  reduced: { 14: [0, 1], 17: [0, 2], 18: [1, 3], 19: [1, 4], 20: [2, 5], 21: [3, 6], 22: [5, 8], 23: [7, 10], 24: [10, 13], 25: [14, 17], 26: [21, 24] },
};

/**
 * One cell of master table II-A/B/C as printed: { ac, re } or { arrow: 'down' | 'up' }.
 * Rows F and below stop at d = 24 (Ac 21 normal, 18 tightened, 10 reduced): higher AQL columns point up.
 */
export function masterCell(type, li, ai) {
  const plans = PLANS[type];
  if (!plans) throw new Error('Unknown inspection type');
  if (type === 'tightened' && li === 16) return ai === 2 ? { ac: 1, re: 2 } : { arrow: 'up' }; // row S: one plan, 1/2 at 0.025
  const d = li + ai;
  const first = type === 'tightened' ? 15 : 14;
  // Row A has nothing above it: where the diagonal would point up, the table points down (0/1 at n = 2 under
  // tightened does not exist either). Row R has nothing usable below it: where it would point down, it points up.
  if (li === 0 && d === first + 1 && type !== 'tightened') return { arrow: 'down' };
  if (li === 0 && type === 'tightened' && d === first) return { arrow: 'down' };
  if (d < first) return { arrow: 'down' };
  const last = li <= 4 ? 26 : 24;
  if (d > last) return { arrow: 'up' };
  if (plans[d]) return { ac: plans[d][0], re: plans[d][1] };
  // Gaps between 0/1 and the next plan: normal and reduced have an up arrow then a down arrow; tightened two downs.
  if (li === 15 && d === 16) return { arrow: 'up' }; // row R at 0.015 (all three tables)
  if (type === 'tightened') return { arrow: 'down' };
  return { arrow: d === first + 1 ? 'up' : 'down' };
}

// Cells where our two sources disagree or only one gives a value: reduced table, n = 2 rows A and B, from the
// AQL 25 column up (defects per hundred units only). We do not print a plan we could not cross-check.
export const isUnverified = (type, li, ai) => type === 'reduced' && li <= 1 && li + ai >= 17;

/** Follow the arrows from a code letter to the plan the table points to. */
export function resolve(type, letter, aql) {
  const ai = AQLS.indexOf(String(aql));
  let li = LETTERS.indexOf(letter);
  if (ai < 0) throw new Error('Unknown AQL column');
  if (li < 0 || li >= SAMPLE[type].length) throw new Error('Unknown code letter');
  const path = [LETTERS[li]];
  const rows = SAMPLE[type].length;
  for (let guard = 0; guard < 40; guard++) {
    const c = masterCell(type, li, ai);
    if (c.arrow) {
      li += c.arrow === 'down' ? 1 : -1;
      if (li < 0 || li >= rows) throw new Error('Arrow left the table');
      path.push(LETTERS[li]);
      continue;
    }
    return { letter: LETTERS[li], n: SAMPLE[type][li], ac: c.ac, re: c.re, path, unverified: isUnverified(type, li, ai) };
  }
  throw new Error('Arrow loop');
}

export function codeLetter(lot, level) {
  const lv = LEVELS.indexOf(level);
  if (lv < 0) throw new Error('Unknown inspection level');
  const r = LOT_RANGES.find(([lo, hi]) => lot >= lo && lot <= hi);
  return r ? { letter: r[2][lv], range: r } : null;
}

// ---- Operating characteristic (probability of acceptance) ----
const lnFact = (() => { const t = [0]; return (k) => { for (let i = t.length; i <= k; i++) t[i] = t[i - 1] + Math.log(i); return t[k]; }; })();
/** P(X <= c), X ~ Binomial(n, p). */
export function binomCdf(c, n, p) {
  if (p <= 0) return 1; if (p >= 1) return c >= n ? 1 : 0;
  let s = 0;
  for (let k = 0; k <= Math.min(c, n); k++) s += Math.exp(lnFact(n) - lnFact(k) - lnFact(n - k) + k * Math.log(p) + (n - k) * Math.log1p(-p));
  return Math.min(1, s);
}
/** P(X <= c), X ~ Poisson(m). */
export function poissonCdf(c, m) {
  if (m <= 0) return 1;
  let s = 0;
  for (let k = 0; k <= c; k++) s += Math.exp(-m + k * Math.log(m) - lnFact(k));
  return Math.min(1, s);
}

/** Probability of acceptance for a quality level q in % (defective, or defects per hundred units). */
export function pAccept(plan, q, model) {
  // The lot is accepted with up to Re-1 found: equal to Ac except in reduced plans where Re > Ac+1 (accept, back to normal).
  const c = plan.re - 1;
  return model === 'poisson' ? poissonCdf(c, plan.n * q / 100) : binomCdf(c, plan.n, q / 100);
}

/** Quality levels for the OC summary: 0.5x, 1x, 2x, 3x, 5x the AQL, plus the level accepted 10% of the time. */
export function ocSummary(plan, aql, model) {
  const a = Number(aql);
  const qs = [0.5, 1, 2, 3, 5].map((k) => k * a).filter((q) => model === 'poisson' || q < 100);
  const rows = qs.map((q) => ({ q, pa: pAccept(plan, q, model) }));
  // LTPD-like: quality accepted only 10% of the time (bisection; Pa falls as q rises).
  let lo = 0, hi = model === 'poisson' ? Math.max(1000, a * 50) : 100;
  if (pAccept(plan, hi, model) > 0.1) return { rows, q10: null };
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (pAccept(plan, m, model) > 0.1) lo = m; else hi = m; }
  return { rows, q10: (lo + hi) / 2 };
}

export const DEFAULTS = { lot: 5000, level: 'II', aql: '2.5', type: 'normal' };
export const MAX_LOT = 1e12;

/** Whole calculation from the form values. Never throws on user input: returns { ok:false, error }. */
export function compute(input) {
  const s = String(input.lot ?? '').replace(/[\s,_ ']/g, '');
  if (!/^\d{1,13}$/.test(s)) return { ok: false, error: 'Enter the lot size as a whole number, for example 5000.' };
  const lot = Number(s);
  if (lot < 2) return { ok: false, error: 'The lot must have at least 2 units.' };
  if (lot > MAX_LOT) return { ok: false, error: 'Lot size too large (max 1,000,000,000,000).' };
  const level = LEVELS.includes(input.level) ? input.level : null;
  const aql = AQLS.includes(String(input.aql)) ? String(input.aql) : null;
  const type = TYPES.includes(input.type) ? input.type : null;
  if (!level || !aql || !type) return { ok: false, error: 'Pick an inspection level, an AQL and an inspection type from the lists.' };
  const { letter, range } = codeLetter(lot, level);
  const plan = resolve(type, letter, aql);
  const full = plan.n >= lot;
  const model = Number(aql) <= 10 ? 'binomial' : 'poisson';
  const r = { ok: true, lot, level, aql, type, letter, range, ...plan, planLetter: plan.letter, codeLetter: letter, full, model, inspect: full ? lot : plan.n };
  r.letter = letter;
  r.oc = full || plan.unverified ? null : ocSummary(plan, aql, model);
  return r;
}

export const fmtInt = (n) => Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '–';
export const fmtPct = (x) => {
  if (!Number.isFinite(x)) return '–';
  const v = x * 100;
  if (v >= 99.95) return v >= 100 ? '100%' : '>99.9%';
  if (v < 0.05) return v <= 0 ? '0%' : '<0.1%';
  return v.toFixed(1) + '%';
};
export const fmtQ = (q) => (q >= 10 ? String(Math.round(q * 10) / 10) : String(Number(q.toPrecision(3))));

const TYPE_NAME = { normal: 'normal', tightened: 'tightened', reduced: 'reduced' };
const unit = (m) => (m === 'poisson' ? 'defects per hundred units' : '% defective');

/** Plain-English sentence for the result. */
export function meaning(r) {
  if (!r.ok) return '';
  if (r.unverified) return 'This combination (reduced inspection, sample of 2, AQL 25 or more) prints differently in the copies we checked, so no plan is shown. Use normal inspection or check Table II-C of your copy of the standard.';
  const few = (what) => (r.ac === 0 ? `no ${what.replace(/^defects/, 'defect').replace(/^defective units/, 'defective unit')}` : `${r.ac} or fewer ${what}`);
  const gap = r.re > r.ac + 1
    ? ` If you find ${r.ac + 1 === r.re - 1 ? r.ac + 1 : r.ac + 2 === r.re - 1 ? `${r.ac + 1} or ${r.re - 1}` : `${r.ac + 1} to ${r.re - 1}`}, accept this lot but go back to normal inspection for the next lots.`
    : '';
  const rej = r.re === 1 ? '1 or more' : `${r.re} or more`;
  if (r.full) return `The plan's sample (${fmtInt(r.n)}) is as large as the lot (${fmtInt(r.lot)}), so inspect every unit (100% inspection). If you find ${few(r.model === 'poisson' ? 'defects' : 'defective units')}, accept the lot; if you find ${rej}, reject it.${gap}`;
  const what = r.model === 'poisson' ? 'defects (count every defect, a unit can have several)' : 'defective units';
  return `Pick ${fmtInt(r.n)} units at random from the lot of ${fmtInt(r.lot)} and inspect them. If you find ${few(what)}, accept the lot; if you find ${rej}, reject it.${gap}`;
}

export function arrowNote(r) {
  if (!r.ok || r.path.length < 2) return '';
  const dir = LETTERS.indexOf(r.path[1]) > LETTERS.indexOf(r.path[0]) ? 'down' : 'up';
  return `Code letter ${r.codeLetter} has an arrow at AQL ${r.aql} (${TYPE_NAME[r.type]}): the table sends you ${dir} to letter ${r.planLetter}, so the sample size is ${fmtInt(r.n)}, not ${fmtInt(SAMPLE[r.type][LETTERS.indexOf(r.codeLetter)])}.`;
}

export const ocText = (r) => r.model === 'poisson'
  ? 'Chance of accepting a lot with this many defects per hundred units (Poisson).'
  : 'Chance of accepting a lot with this % defective (binomial).';

/** CSV of the result (formulaSafe on every text cell; plain numbers stay numbers). */
export function resultsCSV(r, sep, formulaSafe) {
  const q = (v) => {
    const t = String(v ?? '');
    const s = /^-?\d+(\.\d+)?$/.test(t) ? t : formulaSafe(t, sep);
    return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['Field', 'Value'],
    ['Lot size', r.lot], ['Inspection level', r.level], ['AQL', r.aql], ['Inspection type', r.type], ['Sampling', 'single'],
    ['Code letter (Table I)', r.codeLetter], ['Plan letter after arrows', r.planLetter], ['Sample size n', r.n],
    ['Units to inspect', r.inspect], ['Accept number Ac', r.unverified ? '' : r.ac], ['Reject number Re', r.unverified ? '' : r.re],
    ['100% inspection', r.full ? 'yes' : 'no'], ['Meaning', meaning(r)]];
  if (r.oc) {
    rows.push(['', ''], [`Quality (${unit(r.model)})`, 'Probability of acceptance']);
    for (const o of r.oc.rows) rows.push([fmtQ(o.q), (o.pa * 100).toFixed(2)]);
    if (r.oc.q10 != null) rows.push(['Quality accepted 10% of the time', fmtQ(r.oc.q10)]);
  }
  rows.push(['Source', 'MIL-STD-105E Tables I and II-A/B/C (single sampling); same plans as ANSI/ASQ Z1.4 and ISO 2859-1']);
  return rows.map((row) => row.map(q).join(sep)).join('\r\n') + '\r\n';
}
