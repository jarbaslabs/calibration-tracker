// Attribute Agreement Analysis (Minitab-style): % agreement with exact 95% CIs and Fleiss' kappa with SE, z and p.
// Pure functions, no DOM. Formulas: Minitab "Methods and formulas for Attribute Agreement Analysis" (kappa statistics),
// Fleiss (1971) and Fleiss, Levin & Paik (2003) for the variance under kappa = 0.
import { parseCSV, detectDelimiter, formulaSafe, clipCell } from '../calib.js';
import { betaInc } from '../gage-rr-calculator/gagerr.js';

export const LIMITS = { chars: 1_000_000, rows: 20_000, cols: 200, parts: 1000, appraisers: 26, trials: 20, categories: 20, cellChars: 40 };

// ---------- distributions ----------
/** Inverse of the regularized incomplete beta, by bisection (monotone, 200 steps is far below 1e-15). */
export function betaInv(p, a, b) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (betaInc(mid, a, b) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
/** Exact (Clopper-Pearson) two-sided CI for x successes in n trials. */
export function clopperPearson(x, n, conf = 0.95) {
  const a = (1 - conf) / 2;
  return [x === 0 ? 0 : betaInv(a, x, n - x + 1), x === n ? 1 : betaInv(1 - a, x + 1, n - x)];
}
/** Upper tail of the standard normal, P(Z > z). erfc by its continued fraction / series (double precision). */
export function normSf(z) {
  if (!Number.isFinite(z)) return z > 0 ? 0 : 1;
  if (z < 0) return 1 - normSf(-z);
  const x = z / Math.SQRT2;
  if (x < 2) { // series for erf
    let sum = x, term = x; for (let n = 1; n < 200; n++) { term *= -x * x / n; const t = term / (2 * n + 1); sum += t; if (Math.abs(t) < 1e-17) break; }
    return 0.5 * (1 - 2 / Math.sqrt(Math.PI) * sum);
  }
  // continued fraction for erfc (Lentz)
  let f = x, C = x, D = 0; const tiny = 1e-300;
  for (let n = 1; n < 300; n++) {
    const an = n / 2; D = x + an * D; D = D === 0 ? tiny : D; C = x + an / C; C = C === 0 ? tiny : C; D = 1 / D; const d = C * D; f *= d; if (Math.abs(d - 1) < 1e-16) break;
  }
  return 0.5 * Math.exp(-x * x) / (f * Math.sqrt(Math.PI));
}

// ---------- kappa ----------
/**
 * Fleiss' kappa. counts[i][j] = how many of the m ratings of subject i fell in category j.
 * Returns overall kappa with Var under H0 and per-category kappa (Var = 2 / (n m (m-1))). null where undefined.
 */
export function fleiss(counts, m) {
  const n = counts.length, k = counts[0].length, nm = n * m, den = n * m * (m - 1);
  const p = Array.from({ length: k }, (_, j) => counts.reduce((s, r) => s + r[j], 0) / nm);
  const pq = p.map((v) => v * (1 - v));
  const spq = pq.reduce((a, b) => a + b, 0);
  const sx2 = counts.reduce((s, r) => s + r.reduce((t, x) => t + x * x, 0), 0);
  const varJ = 2 / den;
  const per = p.map((pj, j) => {
    if (pq[j] === 0) return { kappa: null, variance: null };
    const dis = counts.reduce((s, r) => s + r[j] * (m - r[j]), 0);
    return { kappa: 1 - dis / (den * pq[j]), variance: varJ };
  });
  if (spq === 0) return { kappa: null, variance: null, per };
  const kappa = 1 - (n * m * m - sx2) / (den * spq);
  const variance = 2 / den * (spq * spq - pq.reduce((s, v, j) => s + v * (1 - 2 * p[j]), 0)) / (spq * spq);
  return { kappa, variance, per };
}
/** Average of several Fleiss results (known standard): kappa = mean, Var = sum(Var) / m². */
function averageKappa(list) {
  const m = list.length;
  const mean = (v) => (v.some((x) => x == null) ? null : v.reduce((a, b) => a + b, 0) / m);
  const varMean = (v) => (v.some((x) => x == null) ? null : v.reduce((a, b) => a + b, 0) / (m * m));
  return {
    kappa: mean(list.map((r) => r.kappa)), variance: varMean(list.map((r) => r.variance)),
    per: list[0].per.map((_, j) => ({ kappa: mean(list.map((r) => r.per[j].kappa)), variance: varMean(list.map((r) => r.per[j].variance)) })),
  };
}
const withZ = (r) => {
  const se = r.variance == null ? null : Math.sqrt(r.variance);
  const z = r.kappa == null || !se ? null : r.kappa / se;
  return { kappa: r.kappa, se, z, p: z == null ? null : normSf(z) };
};
const finish = (r, cats) => ({ ...withZ(r), per: cats.map((c, j) => ({ category: c, ...withZ(r.per[j]) })) });

/** Cohen's kappa for two raters on the same subjects, with SE under H0 (Fleiss, Cohen & Everitt 1969). */
export function cohen(x, y, k) {
  const n = x.length, t = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let i = 0; i < n; i++) t[x[i]][y[i]]++;
  const row = t.map((r) => r.reduce((a, b) => a + b, 0) / n), col = t[0].map((_, j) => t.reduce((s, r) => s + r[j], 0) / n);
  const po = t.reduce((s, r, i) => s + r[i], 0) / n, pe = row.reduce((s, r, i) => s + r * col[i], 0);
  if (pe === 1) return { kappa: null, se: null, z: null, p: null };
  const kappa = (po - pe) / (1 - pe);
  const v0 = (pe + pe * pe - row.reduce((s, r, i) => s + r * col[i] * (r + col[i]), 0)) / ((1 - pe) ** 2 * n);
  const se = Math.sqrt(v0), z = se ? kappa / se : null;
  return { kappa, se, z, p: z == null ? null : normSf(z) };
}

// ---------- parsing ----------
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const H = {
  part: ['part', 'sample', 'item', 'partno', 'partnumber', 'sampleno', 'piece', 'unit', 'subject'],
  appraiser: ['appraiser', 'operator', 'inspector', 'rater', 'assessor', 'person', 'judge', 'evaluator'],
  trial: ['trial', 'replicate', 'rep', 'repeat', 'run', 'round'],
  result: ['result', 'rating', 'response', 'value', 'attribute', 'decision', 'assessment', 'call', 'grade'],
  standard: ['standard', 'reference', 'ref', 'expert', 'known', 'truth', 'master', 'attribute standard', 'std', 'true'].map(norm),
};
const find = (hdr, keys) => hdr.findIndex((h) => keys.includes(h));
const fail = (error) => ({ ok: false, error });

/** Parse a pasted study. Long: Part, Appraiser, Trial, Result[, Standard]. Wide: Part[, Standard], A-1, A-2, B-1, ... */
export function parseStudy(text) {
  const src = String(text ?? '');
  if (!src.trim()) return fail('Paste your study first (with a header row), or press Load example.');
  if (src.length > LIMITS.chars) return fail(`That is ${src.length.toLocaleString('en-US')} characters; the limit is ${LIMITS.chars.toLocaleString('en-US')}. Paste only the study table.`);
  const d = detectDelimiter(src);
  const rows = parseCSV(src, d);
  if (rows.length < 3) return fail('Need a header row and at least 2 parts. Paste the header row too (Part, Appraiser, Trial, Result).');
  if (rows.length > LIMITS.rows + 1) return fail(`Too many rows (${rows.length - 1}); the limit is ${LIMITS.rows.toLocaleString('en-US')}.`);
  const width = Math.max(...rows.map((r) => r.length));
  if (width > LIMITS.cols) return fail(`Too many columns (${width}); the limit is ${LIMITS.cols}.`);
  for (const r of rows) for (const c of r) if (c.length > LIMITS.cellChars) return fail(`A cell is longer than ${LIMITS.cellChars} characters ("${clipCell(c, 20)}"). Ratings should be short labels such as Pass/Fail or 1-5.`);
  const hdr = rows[0].map(norm), body = rows.slice(1);
  const iP = find(hdr, H.part), iA = find(hdr, H.appraiser), iT = find(hdr, H.trial), iR = find(hdr, H.result), iS = find(hdr, H.standard);
  const sepName = d === '\t' ? 'tabs' : d === ';' ? 'semicolons' : 'commas';
  let recs = []; let layout;
  if (iA >= 0 && iR >= 0) {
    if (iP < 0) return fail('Found Appraiser and Result columns but no Part column. Name the part column "Part".');
    layout = 'one row per rating';
    const seen = new Map();
    for (const [n, r] of body.entries()) {
      const part = r[iP] ?? '', app = r[iA] ?? '', res = r[iR] ?? '';
      if (!part || !app || !res) return fail(`Row ${n + 2} is missing the part, appraiser or result. Fill it in or delete the row.`);
      const key = part + '\u0000' + app;
      const t = iT >= 0 && r[iT] ? r[iT] : String((seen.get(key) ?? 0) + 1);
      seen.set(key, (seen.get(key) ?? 0) + 1);
      recs.push({ part, app, trial: t, res, std: iS >= 0 ? (r[iS] ?? '') : null, row: n + 2 });
    }
  } else {
    if (iP < 0) return fail('Could not find a Part column. Use a header row like "Part, Appraiser, Trial, Result" (one row per rating) or "Part, Standard, A-1, A-2, B-1, B-2" (one row per part).');
    layout = 'one row per part, one column per appraiser and trial';
    const cols = [];
    rows[0].forEach((h, j) => {
      if (j === iP || j === iS || !h.trim()) return;
      const m = /^(.*?)[\s\-_.:#]*(?:t(?:rial)?\s*)?(\d+)$/i.exec(h.trim());
      const app = m && m[1] ? m[1].trim() : h.trim(); const trial = m && m[1] ? m[2] : '1';
      cols.push({ j, app, trial });
    });
    if (!cols.length) return fail('No rating columns found. After Part (and Standard) add one column per appraiser and trial, e.g. A-1, A-2, B-1, B-2.');
    for (const [n, r] of body.entries()) {
      const part = r[iP] ?? '';
      if (!part) return fail(`Row ${n + 2} has no part. Fill it in or delete the row.`);
      for (const c of cols) {
        const res = r[c.j] ?? '';
        if (!res) return fail(`Row ${n + 2} (part ${clipCell(part, 20)}) has an empty rating in column "${clipCell(rows[0][c.j], 20)}". Every appraiser rates every part in every trial.`);
        recs.push({ part, app: c.app, trial: c.trial, res, std: iS >= 0 ? (r[iS] ?? '') : null, row: n + 2 });
      }
    }
  }
  // Index everything; categories are matched case-insensitively and shown as first written.
  const catKey = new Map(), cats = [];
  const cat = (v) => { const k = v.toLowerCase(); if (!catKey.has(k)) { catKey.set(k, cats.length); cats.push(v); } return catKey.get(k); };
  const parts = [], partIx = new Map(), apps = [], appIx = new Map(), trialsOf = new Map();
  for (const r of recs) {
    if (!partIx.has(r.part)) { partIx.set(r.part, parts.length); parts.push(r.part); }
    if (!appIx.has(r.app)) { appIx.set(r.app, apps.length); apps.push(r.app); trialsOf.set(r.app, []); }
    const tl = trialsOf.get(r.app); if (!tl.includes(r.trial)) tl.push(r.trial);
  }
  if (parts.length < 2) return fail('Need at least 2 parts.');
  if (parts.length > LIMITS.parts) return fail(`Too many parts (${parts.length}); the limit is ${LIMITS.parts}.`);
  if (apps.length > LIMITS.appraisers) return fail(`Too many appraisers (${apps.length}); the limit is ${LIMITS.appraisers}.`);
  const T = trialsOf.get(apps[0]).length;
  for (const a of apps) if (trialsOf.get(a).length !== T) return fail(`Appraiser ${clipCell(a, 20)} has ${trialsOf.get(a).length} trial(s) but ${clipCell(apps[0], 20)} has ${T}. Every appraiser needs the same number of trials.`);
  if (T > LIMITS.trials) return fail(`Too many trials (${T}); the limit is ${LIMITS.trials}.`);
  if (apps.length < 2 && T < 2) return fail('With 1 appraiser you need at least 2 trials (or add a second appraiser).');
  const P = parts.length, A = apps.length;
  const R = Array.from({ length: P }, () => Array.from({ length: A }, () => new Array(T).fill(-1)));
  const std = iS >= 0 ? new Array(P).fill(-1) : null;
  for (const r of recs) {
    const i = partIx.get(r.part), a = appIx.get(r.app), t = trialsOf.get(r.app).indexOf(r.trial);
    if (R[i][a][t] !== -1) return fail(`Part ${clipCell(r.part, 20)}, appraiser ${clipCell(r.app, 20)}, trial ${clipCell(r.trial, 10)} appears twice (row ${r.row}). Keep one rating per part, appraiser and trial.`);
    R[i][a][t] = cat(r.res);
    if (std) {
      if (!r.std) return fail(`Row ${r.row} has an empty standard. Fill in the known answer for part ${clipCell(r.part, 20)}, or delete the Standard column.`);
      const s = cat(r.std);
      if (std[i] !== -1 && std[i] !== s) return fail(`Part ${clipCell(r.part, 20)} has two different standards. Each part has one known answer.`);
      std[i] = s;
    }
  }
  for (let i = 0; i < P; i++) for (let a = 0; a < A; a++) for (let t = 0; t < T; t++) if (R[i][a][t] === -1) return fail(`Part ${clipCell(parts[i], 20)} has no rating from appraiser ${clipCell(apps[a], 20)} in trial ${t + 1}. Every appraiser rates every part in every trial.`);
  if (cats.length > LIMITS.categories) return fail(`Found ${cats.length} different ratings; the limit is ${LIMITS.categories}. Check for typos (e.g. "Pass" vs "Passs").`);
  if (cats.length < 2) return fail(`Every rating is "${clipCell(cats[0], 20)}". Agreement needs at least 2 possible answers among the ratings.`);
  return { ok: true, parts, appraisers: apps, trials: T, categories: cats, ratings: R, standard: std,
    note: `Read ${P} parts × ${A} appraiser(s) × ${T} trial(s) = ${P * A * T} ratings${std ? ' with a known standard' : ''}, ${layout}, separated by ${sepName}. Ratings: ${cats.map((c) => clipCell(c, 20)).join(', ')}.` };
}

// ---------- analysis ----------
const agreeRow = (x, n) => { const [lo, hi] = clopperPearson(x, n); return { matched: x, inspected: n, pct: 100 * x / n, lo: 100 * lo, hi: 100 * hi }; };
const countsOf = (lists, k) => lists.map((l) => { const c = new Array(k).fill(0); for (const v of l) c[v]++; return c; });

export const BAD_WORDS = /^(fail|failed|bad|reject|rejected|ng|nok|no|nogo|defect|defective|nonconforming|nc|out|scrap|0)$/i;

export function analyze(study, { bad } = {}) {
  const { parts, appraisers, trials: T, categories: cats, ratings: R, standard: S } = study;
  const P = parts.length, A = appraisers.length, k = cats.length;
  const allEq = (arr) => arr.every((v) => v === arr[0]);
  const within = T >= 2 ? appraisers.map((name, a) => {
    const x = R.filter((r) => allEq(r[a])).length;
    return { appraiser: name, ...agreeRow(x, P), kappa: finish(fleiss(countsOf(R.map((r) => r[a]), k), T), cats) };
  }) : null;
  let vsStd = null, allVsStd = null, disagreement = null;
  if (S) {
    const perTrial = (a, t) => fleiss(countsOf(R.map((r, i) => [r[a][t], S[i]]), k), 2);
    vsStd = appraisers.map((name, a) => {
      const x = R.filter((r, i) => r[a].every((v) => v === S[i])).length;
      return { appraiser: name, ...agreeRow(x, P), kappa: finish(averageKappa(Array.from({ length: T }, (_, t) => perTrial(a, t))), cats) };
    });
    const x = R.filter((r, i) => r.every((ra) => ra.every((v) => v === S[i]))).length;
    const lists = []; for (let a = 0; a < A; a++) for (let t = 0; t < T; t++) lists.push(perTrial(a, t));
    allVsStd = { ...agreeRow(x, P), kappa: finish(averageKappa(lists), cats) };
    if (k === 2) {
      // Binary with a standard: AIAG-style effectiveness, miss rate and false alarm rate, rating by rating.
      let b = Number.isInteger(bad) && bad >= 0 && bad < 2 ? bad : cats.findIndex((c) => BAD_WORDS.test(c.trim()));
      if (b < 0) b = 1;
      const g = 1 - b, nBad = S.filter((s) => s === b).length, nGood = P - nBad;
      disagreement = { bad: b, badLabel: cats[b], goodLabel: cats[g], rows: appraisers.map((name, a) => {
        let correct = 0, miss = 0, fa = 0, mixed = 0;
        R.forEach((r, i) => { if (!allEq(r[a])) mixed++; for (const v of r[a]) { if (v === S[i]) correct++; else if (S[i] === b) miss++; else fa++; } });
        return { appraiser: name, effectiveness: 100 * correct / (P * T), miss: nBad ? 100 * miss / (nBad * T) : null, missN: miss, falseAlarm: nGood ? 100 * fa / (nGood * T) : null, falseAlarmN: fa, mixed, mixedPct: 100 * mixed / P };
      }), nBad, nGood };
    }
  }
  const between = A >= 2 ? (() => {
    const x = R.filter((r) => allEq(r.flat())).length;
    return { ...agreeRow(x, P), kappa: finish(fleiss(countsOf(R.map((r) => r.flat()), k), A * T), cats) };
  })() : null;
  const cohenBetween = A === 2 && T === 1 ? cohen(R.map((r) => r[0][0]), R.map((r) => r[1][0]), k) : null;
  return { ok: true, study, within, vsStd, between, allVsStd, disagreement, cohenBetween, verdict: verdict({ within, vsStd, between, allVsStd, disagreement }) };
}

const kLevel = (k) => (k == null ? null : k > 0.75 ? 'good' : k >= 0.40 ? 'marginal' : 'bad');
export const eLevel = (e) => (e >= 90 ? 'good' : e >= 80 ? 'marginal' : 'bad');
export const missLevel = (v) => (v == null ? null : v <= 2 ? 'good' : v <= 5 ? 'marginal' : 'bad');
export const faLevel = (v) => (v == null ? null : v <= 5 ? 'good' : v <= 10 ? 'marginal' : 'bad');
const worst = (ls) => (ls.includes('bad') ? 'bad' : ls.includes('marginal') ? 'marginal' : 'good');

/** Verdict from the commonly cited AIAG MSA (4th ed.) guidelines. Guidelines, not limits. */
export function verdict({ vsStd, between, allVsStd, disagreement, within }) {
  const main = allVsStd ?? between ?? null;
  const basis = allVsStd ? 'all appraisers vs standard' : between ? 'between appraisers' : 'within appraiser';
  const kappa = main ? main.kappa.kappa : within ? Math.min(...within.map((w) => w.kappa.kappa ?? 1)) : null;
  const levels = [kLevel(kappa)].filter(Boolean);
  const lines = [];
  lines.push(kappa == null ? 'Kappa could not be computed (all ratings in one category).' : `Fleiss' kappa (${basis}) = ${kappa.toFixed(3)}: ${kappa > 0.75 ? 'above 0.75, good agreement' : kappa >= 0.40 ? 'between 0.40 and 0.75, marginal agreement' : 'below 0.40, poor agreement'}.`);
  // Within appraiser repeatability counts too: a good overall kappa can hide one appraiser who disagrees with themself.
  if (main && within && within.length) {
    const ws = within.filter((w) => w.kappa.kappa != null);
    if (ws.length) {
      const w = ws.reduce((a, b) => (b.kappa.kappa < a.kappa.kappa ? b : a));
      levels.push(kLevel(w.kappa.kappa));
      if (kLevel(w.kappa.kappa) !== 'good') lines.push(`Lowest within appraiser kappa: ${clipCell(w.appraiser, 20)} = ${w.kappa.kappa.toFixed(3)} (${kLevel(w.kappa.kappa) === 'marginal' ? 'marginal' : 'poor'} repeatability).`);
    }
  }
  if (disagreement) {
    for (const r of disagreement.rows) {
      levels.push(eLevel(r.effectiveness)); if (r.miss != null) levels.push(missLevel(r.miss)); if (r.falseAlarm != null) levels.push(faLevel(r.falseAlarm));
    }
    const lowE = disagreement.rows.filter((r) => r.effectiveness < 90).map((r) => clipCell(r.appraiser, 20));
    lines.push(lowE.length ? `Effectiveness below 90% for: ${lowE.join(', ')}.` : 'Every appraiser is at 90% effectiveness or more.');
  }
  const level = levels.length ? worst(levels) : 'marginal';
  return { level, label: { good: 'Acceptable', marginal: 'Marginal', bad: 'Unacceptable' }[level], lines, basis, kappa };
}

// ---------- output ----------
export const f3 = (v) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(4));
export const fp = (v) => (v == null || !Number.isFinite(v) ? '-' : v < 0.0001 ? '0.0000' : v.toFixed(4));
export const f1 = (v) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(2));

export function resultsCSV(res, sep = ',') {
  // Pure numbers (kappa, z can be negative) leave as numbers: an ' before them makes Excel read text (cético 31/12).
  const q = (v) => { const s = /^-?\d+(\.\d+)?$/.test(String(v ?? '')) ? String(v) : formulaSafe(v, sep); return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const line = (a) => a.map(q).join(sep);
  const out = [line(['Attribute Agreement Analysis (Jarbas Labs)', res.study.note])];
  out.push(line(['Section', 'Appraiser', '# Inspected', '# Matched', 'Percent', '95% CI low', '95% CI high', 'Kappa', 'SE kappa', 'Z', 'P (vs > 0)']));
  const row = (sec, name, r) => out.push(line([sec, name, r.inspected, r.matched, f1(r.pct), f1(r.lo), f1(r.hi), f3(r.kappa.kappa), f3(r.kappa.se), f3(r.kappa.z), fp(r.kappa.p)]));
  for (const r of res.within ?? []) row('Within appraiser', r.appraiser, r);
  for (const r of res.vsStd ?? []) row('Each appraiser vs standard', r.appraiser, r);
  if (res.between) row('Between appraisers', 'All', res.between);
  if (res.allVsStd) row('All appraisers vs standard', 'All', res.allVsStd);
  out.push(line(['Kappa by category', 'Section', 'Appraiser', 'Category', 'Kappa', 'SE kappa', 'Z', 'P (vs > 0)']));
  const cat = (sec, name, kap) => { for (const c of kap.per) out.push(line(['Kappa by category', sec, name, c.category, f3(c.kappa), f3(c.se), f3(c.z), fp(c.p)])); };
  for (const r of res.within ?? []) cat('Within appraiser', r.appraiser, r.kappa);
  for (const r of res.vsStd ?? []) cat('Each appraiser vs standard', r.appraiser, r.kappa);
  if (res.between) cat('Between appraisers', 'All', res.between.kappa);
  if (res.allVsStd) cat('All appraisers vs standard', 'All', res.allVsStd.kappa);
  if (res.cohenBetween) out.push(line(['Cohen kappa (2 appraisers, 1 trial)', f3(res.cohenBetween.kappa), f3(res.cohenBetween.se), f3(res.cohenBetween.z), fp(res.cohenBetween.p)]));
  if (res.disagreement) {
    out.push(line(['Effectiveness', 'Appraiser', 'Effectiveness %', `Miss rate % (${res.disagreement.badLabel} rated ${res.disagreement.goodLabel})`, `False alarm rate % (${res.disagreement.goodLabel} rated ${res.disagreement.badLabel})`, '# Mixed', '% Mixed']));
    for (const r of res.disagreement.rows) out.push(line(['Effectiveness', r.appraiser, f1(r.effectiveness), f1(r.miss), f1(r.falseAlarm), r.mixed, f1(r.mixedPct)]));
  }
  out.push(line(['Verdict (guideline, AIAG MSA 4th ed.)', res.verdict.label, ...res.verdict.lines]));
  return out.join('\r\n') + '\r\n';
}

/** 12 parts, 3 appraisers, 2 trials, Pass/Fail with a standard. Made-up numbers for the demo. */
export const EXAMPLE = [
  'Part\tStandard\tA-1\tA-2\tB-1\tB-2\tC-1\tC-2',
  '1\tPass\tPass\tPass\tPass\tPass\tPass\tPass',
  '2\tPass\tPass\tPass\tPass\tFail\tPass\tPass',
  '3\tFail\tFail\tFail\tFail\tFail\tFail\tFail',
  '4\tFail\tFail\tFail\tPass\tFail\tFail\tFail',
  '5\tPass\tPass\tPass\tPass\tPass\tPass\tPass',
  '6\tPass\tPass\tPass\tPass\tPass\tFail\tPass',
  '7\tFail\tFail\tFail\tFail\tFail\tFail\tFail',
  '8\tPass\tPass\tPass\tPass\tPass\tPass\tPass',
  '9\tFail\tFail\tPass\tFail\tFail\tFail\tFail',
  '10\tPass\tPass\tPass\tPass\tPass\tPass\tPass',
  '11\tFail\tFail\tFail\tFail\tFail\tFail\tFail',
  '12\tPass\tPass\tPass\tFail\tFail\tPass\tPass',
].join('\n');

export function analyzeText(text, opts) { const s = parseStudy(text); return s.ok ? analyze(s, opts) : s; }
