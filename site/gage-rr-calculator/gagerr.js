// Gage R&R calculator logic (crossed study): parsing, ANOVA and Average & Range. Pure functions, no DOM.
import { formulaSafe, clipCell } from '../calib.js';

export const LIMITS = { chars: 2_000_000, rows: 10_000, parts: 500, operators: 26, trials: 50 };

// AIAG MSA (4th ed.) constants. K1 by trials, K2 by operators, K3 by parts.
export const K1 = { 2: 0.8862, 3: 0.5908 };
export const K2 = { 2: 0.7071, 3: 0.5231 };
export const K3 = { 2: 0.7071, 3: 0.5231, 4: 0.4467, 5: 0.4030, 6: 0.3742, 7: 0.3534, 8: 0.3375, 9: 0.3249, 10: 0.3146 };
export const D4 = { 2: 3.267, 3: 2.574 };

/* ---------- math helpers ---------- */

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function lnGamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = 0.99999999999980993;
  const t = x + 7.5;
  for (let i = 0; i < 8; i++) a += LANCZOS[i] / (x + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function betacf(a, b, x) {
  const FPMIN = 1e-300; let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN; d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d;
    const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break;
  }
  return h;
}
/** Regularized incomplete beta I_x(a, b). */
export function betaInc(x, a, b) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
/** Upper-tail p-value of an F statistic. */
export function fPValue(F, d1, d2) {
  if (!Number.isFinite(F)) return F > 0 ? 0 : NaN;
  if (F <= 0) return 1;
  return betaInc(d2 / (d2 + d1 * F), d2 / 2, d1 / 2);
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/* ---------- parsing ---------- */

const RE = {
  part: /^(part|parts|part no|part number|part #|part id|sample|samples|sample no|item|piece|unit|specimen|pt)$/,
  op: /^(operator|operators|appraiser|appraisers|op|oper|inspector|technician|tech|person|user)$/,
  trial: /^(trial|trials|trial no|replicate|rep|repeat|repetition|run|try|measurement no|reading no|attempt)$/,
  value: /^(measurement|measurements|value|values|result|results|reading|readings|data|y|response|measure|measured value)$/,
};
const norm = (h) => String(h).slice(0, 40).toLowerCase().replace(/[_.]/g, ' ').replace(/\s+/g, ' ').trim();
const role = (h) => { const n = norm(h); for (const k of Object.keys(RE)) if (RE[k].test(n)) return k; return null; };

export function detectDelimiter(text) {
  const first = text.split('\n', 5).join('\n');
  if (first.includes('\t')) return '\t';
  const sc = (first.match(/;/g) || []).length, cm = (first.match(/,/g) || []).length;
  return sc > 0 && sc >= cm / 2 ? ';' : ',';
}
function splitRow(line, d) {
  // Simple CSV: quotes around a field allowed, no embedded newlines. `blank` tracks "field holds only spaces so far"
  // so a quote can open a quoted field without re-trimming the growing field (that was O(n^2) on many quotes).
  const out = []; let cur = '', q = false, blank = true;
  const add = (ch) => { cur += ch; if (blank && ch.trim() !== '') blank = false; };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { add('"'); i++; } else q = false; } else add(ch); }
    else if (ch === '"' && blank) { q = true; cur = ''; }
    else if (ch === d) { out.push(cur.trim()); cur = ''; blank = true; }
    else add(ch);
  }
  out.push(cur.trim());
  return out;
}
/** Number from a cell; decimal comma allowed when the separator is not a comma. */
export function toNum(s, d) {
  let t = String(s ?? '').trim().replace(/−/g, '-');
  if (t === '' || t.length > 40) return NaN;
  if (d !== ',' && /^[+-]?\d*,\d+(e[+-]?\d+)?$/i.test(t)) t = t.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return NaN;
  const v = Number(t);
  // Infinity (1e309) or huge values (1e200 squared overflows) would turn the whole analysis into NaN.
  return Number.isFinite(v) && Math.abs(v) <= 1e100 ? v : NaN;
}
const fail = (error) => ({ ok: false, error });

/**
 * Parse pasted text into a balanced study: { ok, layout, parts:[names], operators:[names], trials, data[p][o][t], note }.
 * Layouts: 'long' (Part, Operator, [Trial], Measurement), 'wide' (Part, Operator, trial 1..r),
 * 'aiag' (Operator, [Trial], one column per part).
 */
export function parseStudy(text) {
  if (typeof text !== 'string' || !text.trim()) return fail('Paste your measurements first, or press Load example.');
  if (text.length > LIMITS.chars) return fail('That is more than 2 MB of text. A gage study needs far less: paste only the measurement table.');
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '');
  if (lines.length > LIMITS.rows + 1) return fail(`That is ${lines.length} lines; the limit is ${LIMITS.rows.toLocaleString('en-US')} rows.`);
  const d = detectDelimiter(text);
  const rows = lines.map((l) => splitRow(l, d));
  const head = rows[0];
  const roles = head.map(role);
  const pi = roles.indexOf('part'), oi = roles.indexOf('op'), ti = roles.indexOf('trial'), vi = roles.indexOf('value');
  const sepName = d === '\t' ? 'tabs' : d === ';' ? 'semicolons' : 'commas';
  if (oi < 0) {
    if (head.every((c) => !Number.isNaN(toNum(c, d)))) return fail('The first row has no headers. Add a header row, for example: Part, Operator, Trial, Measurement.');
    return fail('No Operator column found. Name one column Operator (or Appraiser), plus Part and the measurements. Headers seen: ' + head.slice(0, 8).map((h) => clipCell(h, 20)).join(', ') + '.');
  }
  const body = rows.slice(1);
  const cells = new Map(); // key part\u0000op -> array of values
  const partOrder = [], opOrder = [];
  const seenP = new Set(), seenO = new Set();
  const add = (p, o, v, line) => {
    if (!seenP.has(p)) { seenP.add(p); partOrder.push(p); }
    if (!seenO.has(o)) { seenO.add(o); opOrder.push(o); }
    const k = p + '\u0000' + o;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(v);
  };
  const bad = (line, col, v) => fail(`Row ${line}, column "${clipCell(head[col] ?? col + 1, 20)}": "${clipCell(v, 20)}" is not a number. Fix it or remove the row.`);
  let layout;
  if (pi >= 0) {
    const valueCols = head.map((_, i) => i).filter((i) => i !== pi && i !== oi && i !== ti && (vi < 0 || i === vi || roles[i] === null));
    // Long: exactly one value column (named, or the only other one).
    const longCol = vi >= 0 ? vi : valueCols.length === 1 ? valueCols[0] : -1;
    if (longCol >= 0 && (vi >= 0 || ti >= 0 || valueCols.length === 1)) {
      layout = 'long';
      for (let r = 0; r < body.length; r++) {
        const row = body[r];
        const p = row[pi] ?? '', o = row[oi] ?? '', raw = row[longCol] ?? '';
        if (!p || !o) return fail(`Row ${r + 2} has no ${!p ? 'Part' : 'Operator'}. Fill it in or remove the row.`);
        const v = toNum(raw, d);
        if (Number.isNaN(v)) { if (raw === '') return fail(`Row ${r + 2} (part ${clipCell(p, 20)}, operator ${clipCell(o, 20)}) has no measurement. Every part needs the same number of trials from every operator.`); return bad(r + 2, longCol, raw); }
        add(p, o, v, r + 2);
      }
    } else {
      layout = 'wide';
      const tcols = valueCols;
      if (tcols.length < 2) return fail('Found Part and Operator but only one measurement column. Use one column per trial (Trial 1, Trial 2, ...) or name it Measurement and add a Trial column.');
      for (let r = 0; r < body.length; r++) {
        const row = body[r];
        const p = row[pi] ?? '', o = row[oi] ?? '';
        if (!p || !o) return fail(`Row ${r + 2} has no ${!p ? 'Part' : 'Operator'}. Fill it in or remove the row.`);
        for (const c of tcols) {
          const raw = row[c] ?? '';
          const v = toNum(raw, d);
          if (Number.isNaN(v)) { if (raw === '') return fail(`Row ${r + 2} (part ${clipCell(p, 20)}, operator ${clipCell(o, 20)}) is missing "${clipCell(head[c], 20)}". Every part needs the same number of trials from every operator.`); return bad(r + 2, c, raw); }
          add(p, o, v, r + 2);
        }
      }
    }
  } else {
    // AIAG layout: rows are operator (x trial), columns are parts.
    layout = 'aiag';
    const pcols = head.map((_, i) => i).filter((i) => i !== oi && i !== ti && roles[i] !== 'value');
    if (pcols.length < 2) return fail('No Part column found. Add a Part column, or use one column per part (Operator, Trial, 1, 2, 3, ...).');
    for (let r = 0; r < body.length; r++) {
      const row = body[r];
      const o = row[oi] ?? '';
      if (!o) return fail(`Row ${r + 2} has no Operator. Fill it in or remove the row.`);
      for (const c of pcols) {
        const raw = row[c] ?? '';
        const v = toNum(raw, d);
        const pname = head[c] || `Part ${c + 1}`;
        if (Number.isNaN(v)) { if (raw === '') return fail(`Row ${r + 2} (operator ${clipCell(o, 20)}) is missing part "${clipCell(pname, 20)}". Every part needs the same number of trials from every operator.`); return bad(r + 2, c, raw); }
        add(pname, o, v, r + 2);
      }
    }
  }
  const P = partOrder.length, O = opOrder.length;
  if (P > LIMITS.parts) return fail(`Found ${P} parts; the limit is ${LIMITS.parts}.`);
  if (O > LIMITS.operators) return fail(`Found ${O} operators; the limit is ${LIMITS.operators}. Check that the Operator column holds operator names.`);
  if (P < 2) return fail('Found only 1 part. A gage R&R study needs at least 2 parts (10 is typical).');
  if (O < 2) return fail('Found only 1 operator. This calculator needs at least 2 operators (3 is typical).');
  let r = -1;
  for (const p of partOrder) for (const o of opOrder) {
    const n = (cells.get(p + '\u0000' + o) || []).length;
    if (n === 0) return fail(`Part ${clipCell(p, 20)} has no measurements by operator ${clipCell(o, 20)}. Every operator must measure every part (unbalanced data is not supported).`);
    if (r < 0) r = n;
    else if (n !== r) return fail(`Part ${clipCell(p, 20)}, operator ${clipCell(o, 20)} has ${n} trials, but others have ${r}. Every part needs the same number of trials from every operator.`);
  }
  if (r < 2) return fail('Each operator measured each part only once. Repeatability needs at least 2 trials per part and operator.');
  if (r > LIMITS.trials) return fail(`Found ${r} trials per part and operator; the limit is ${LIMITS.trials}.`);
  const data = partOrder.map((p) => opOrder.map((o) => cells.get(p + '\u0000' + o)));
  const layoutText = { long: 'one row per measurement (Part, Operator, Measurement)', wide: 'one row per part and operator, one column per trial', aiag: 'one column per part, rows by operator and trial (AIAG layout)' }[layout];
  return { ok: true, layout, parts: partOrder, operators: opOrder, trials: r, data,
    note: `Read ${P} parts × ${O} operators × ${r} trials = ${P * O * r} measurements, ${layoutText}, separated by ${sepName}.` };
}

/* ---------- ANOVA ---------- */

/** Two-way crossed ANOVA with interaction; pools interaction into repeatability when p > alpha. */
export function anova(data, { alpha = 0.05 } = {}) {
  const p = data.length, o = data[0].length, r = data[0][0].length, N = p * o * r;
  const all = data.flat(2);
  const g = mean(all);
  const pm = data.map((row) => mean(row.flat()));
  const om = Array.from({ length: o }, (_, j) => mean(data.map((row) => row[j]).flat()));
  const cm = data.map((row) => row.map(mean));
  let ssT = 0; for (const v of all) ssT += (v - g) ** 2;
  let ssP = 0; for (const m of pm) ssP += (m - g) ** 2; ssP *= o * r;
  let ssO = 0; for (const m of om) ssO += (m - g) ** 2; ssO *= p * r;
  let ssC = 0; for (const row of cm) for (const m of row) ssC += (m - g) ** 2; ssC *= r;
  let ssE = 0; for (let i = 0; i < p; i++) for (let j = 0; j < o; j++) for (const v of data[i][j]) ssE += (v - cm[i][j]) ** 2;
  const ssI = Math.max(0, ssC - ssP - ssO);
  const dfP = p - 1, dfO = o - 1, dfI = dfP * dfO, dfE = p * o * (r - 1), dfT = N - 1;
  const msP = ssP / dfP, msO = ssO / dfO, msI = ssI / dfI, msE = ssE / dfE;
  const div = (a, b) => (b > 0 ? a / b : a > 0 ? Infinity : 0);
  const fI = div(msI, msE), pI = fPValue(fI, dfI, dfE);
  const full = {
    rows: [
      { source: 'Part', df: dfP, ss: ssP, ms: msP, F: div(msP, msI), p: fPValue(div(msP, msI), dfP, dfI) },
      { source: 'Operator', df: dfO, ss: ssO, ms: msO, F: div(msO, msI), p: fPValue(div(msO, msI), dfO, dfI) },
      { source: 'Part × Operator', df: dfI, ss: ssI, ms: msI, F: fI, p: pI },
      { source: 'Repeatability', df: dfE, ss: ssE, ms: msE },
      { source: 'Total', df: dfT, ss: ssT },
    ],
  };
  const pooled = pI > alpha;
  const notes = [];
  let vRep, vOp, vInt, vPart, table;
  if (pooled) {
    const dfR = dfI + dfE, msR = (ssI + ssE) / dfR;
    table = [
      { source: 'Part', df: dfP, ss: ssP, ms: msP, F: div(msP, msR), p: fPValue(div(msP, msR), dfP, dfR) },
      { source: 'Operator', df: dfO, ss: ssO, ms: msO, F: div(msO, msR), p: fPValue(div(msO, msR), dfO, dfR) },
      { source: 'Repeatability', df: dfR, ss: ssI + ssE, ms: msR },
      { source: 'Total', df: dfT, ss: ssT },
    ];
    vRep = msR; vInt = 0; vOp = (msO - msR) / (p * r); vPart = (msP - msR) / (o * r);
    notes.push(`The Part × Operator interaction is not significant (p = ${fmtP(pI)} > ${alpha}), so it was pooled into repeatability, as Minitab does by default.`);
  } else {
    table = full.rows;
    vRep = msE; vInt = (msI - msE) / r; vOp = (msO - msI) / (p * r); vPart = (msP - msI) / (o * r);
    notes.push(`The Part × Operator interaction is significant (p = ${fmtP(pI)} ≤ ${alpha}): it stays in the model and counts as reproducibility. Some operators measure some parts differently.`);
  }
  const neg = [];
  if (vOp < 0) { neg.push('Operator'); vOp = 0; }
  if (vInt < 0) { neg.push('Part × Operator'); vInt = 0; }
  if (vPart < 0) { neg.push('Part-to-part'); vPart = 0; }
  if (neg.length) notes.push(`The estimated variance for ${neg.join(' and ')} came out negative and was set to 0 (normal when that effect is tiny compared with repeatability).`);
  return { table, full: full.rows, pooled, interactionP: pI, alpha, notes, negative: neg,
    var: { repeat: vRep, operator: vOp, interaction: vInt, part: vPart } };
}
export const fmtP = (v) => (!Number.isFinite(v) ? '-' : v < 0.001 ? '< 0.001' : v.toFixed(3));

/** Build the result rows (variance, %Contribution, SD, study var, %SV, %Tol) from variance components. */
export function components(v, { k = 6, tolerance } = {}) {
  const vi = v.interaction ?? 0;
  const grrV = v.repeat + v.operator + vi;
  const reproV = v.operator + vi;
  const totV = grrV + v.part;
  const src = [
    ['Total Gage R&R', grrV], ['Repeatability (EV)', v.repeat], ['Reproducibility (AV)', reproV],
    ['Operator', v.operator], ['Part × Operator', v.interaction], ['Part-to-part (PV)', v.part], ['Total variation (TV)', totV],
  ];
  if (v.interaction === undefined) src.splice(3, 2);
  const tol = Number(tolerance) > 0 ? Number(tolerance) : null;
  const sdT = Math.sqrt(totV);
  const rows = src.map(([source, variance]) => {
    const sd = Math.sqrt(variance);
    return { source, variance, contribution: totV > 0 ? 100 * variance / totV : 0, sd, studyVar: k * sd,
      pctStudy: sdT > 0 ? 100 * sd / sdT : 0, pctTol: tol ? 100 * k * sd / tol : null };
  });
  const grrSd = Math.sqrt(grrV), partSd = Math.sqrt(v.part);
  const ndc = grrSd > 0 ? Math.max(0, Math.floor(1.41 * partSd / grrSd)) : Infinity;
  return { rows, ndc, grr: rows[0], k, tolerance: tol };
}

/* ---------- Average & Range (AIAG) ---------- */

export function averageRange(data, { k = 6, tolerance } = {}) {
  const p = data.length, o = data[0].length, r = data[0][0].length;
  if (!K1[r] || !K2[o] || !K3[p]) {
    const why = [!K1[r] && `${r} trials`, !K2[o] && `${o} operators`, !K3[p] && `${p} parts`].filter(Boolean).join(', ');
    return { available: false, reason: `Average & Range uses the AIAG constants for 2-3 trials, 2-3 operators and 2-10 parts; this study has ${why}. Use the ANOVA results.` };
  }
  const ranges = data.map((row) => row.map((t) => Math.max(...t) - Math.min(...t)));
  const rbarOp = Array.from({ length: o }, (_, j) => mean(ranges.map((row) => row[j])));
  const rbar = mean(rbarOp);
  const xbarOp = Array.from({ length: o }, (_, j) => mean(data.map((row) => row[j]).flat()));
  const xdiff = Math.max(...xbarOp) - Math.min(...xbarOp);
  const partMeans = data.map((row) => mean(row.flat()));
  const rp = Math.max(...partMeans) - Math.min(...partMeans);
  const EV = rbar * K1[r];
  const av2 = (xdiff * K2[o]) ** 2 - EV ** 2 / (p * r);
  const AV = av2 > 0 ? Math.sqrt(av2) : 0;
  const GRR = Math.hypot(EV, AV), PV = rp * K3[p], TV = Math.hypot(GRR, PV);
  const ucl = D4[r] * rbar;
  const outOfControl = [];
  for (let i = 0; i < p; i++) for (let j = 0; j < o; j++) if (ranges[i][j] > ucl + 1e-12) outOfControl.push([i, j]);
  const notes = [];
  if (av2 <= 0) notes.push('The reproducibility term came out negative under the square root and was set to 0.');
  notes.push('Average & Range has no Part × Operator interaction term; ANOVA does.');
  const v = { repeat: EV * EV, operator: AV * AV, part: PV * PV };
  const comp = components({ ...v, interaction: undefined }, { k, tolerance });
  return { available: true, EV, AV, GRR, PV, TV, rbar, rbarOp, xbarOp, xdiff, rp, partMeans, ucl, outOfControl, notes, ...comp,
    ndc: GRR > 0 ? Math.max(0, Math.floor(1.41 * PV / GRR)) : Infinity };
}

/* ---------- verdict, full run, exports ---------- */

/** Display number: 5 significant digits; small values in fixed notation (0.00009292, as Minitab shows), never 9.292e-5. */
export function fmtNum(v) {
  if (v == null) return '';
  if (Number.isNaN(v)) return '–';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e6) return String(Number(v.toPrecision(5)));
  if (a >= 1e-8 && a < 1e-3) return v.toFixed(Math.min(12, 3 - Math.floor(Math.log10(a))));
  return v.toExponential(3).replace(/\.?0+e/, 'e');
}

/** Common guideline (AIAG MSA): <10% acceptable, 10-30% may be acceptable, >30% unacceptable; ndc >= 5. */
export function verdict(pct, ndc) {
  const level = pct < 10 ? 'good' : pct <= 30 ? 'marginal' : 'bad';
  const text = level === 'good' ? 'Under 10%: generally considered acceptable.'
    : level === 'marginal' ? '10% to 30%: may be acceptable depending on the application, cost of the gage and cost of repair.'
      : 'Over 30%: generally considered unacceptable; improve the measurement system.';
  const ndcText = ndc >= 5 ? `ndc = ${Number.isFinite(ndc) ? ndc : '∞'} (5 or more is the common target).` : `ndc = ${ndc}, below the common target of 5: the gage cannot tell enough part groups apart.`;
  const label = level === 'good' ? 'Acceptable' : level === 'marginal' ? 'Marginal (10-30%)' : 'Unacceptable';
  return { level, label, text, ndcOk: ndc >= 5, ndcText };
}

export function analyze(text, { k = 6, tolerance, alpha = 0.05 } = {}) {
  const study = parseStudy(text);
  if (!study.ok) return study;
  const kk = Number(k) === 5.15 ? 5.15 : 6;
  const a = Number(alpha) === 0.25 ? 0.25 : 0.05;
  const an = anova(study.data, { alpha: a });
  const comp = components(an.var, { k: kk, tolerance });
  const ar = averageRange(study.data, { k: kk, tolerance });
  const basis = comp.tolerance ? Math.max(comp.grr.pctStudy, comp.grr.pctTol) : comp.grr.pctStudy;
  const nums = [basis, ...comp.rows.flatMap((r) => [r.variance, r.sd, r.studyVar, r.contribution, r.pctStudy, ...(comp.tolerance ? [r.pctTol] : [])])];
  if (!nums.every(Number.isFinite)) return fail('The values are too large or too spread out to analyze reliably. Check for typos, or rescale the measurements (for example, use another unit).');
  return { ok: true, study, anova: an, ...comp, ar, verdict: verdict(basis, comp.ndc),
    basis: comp.tolerance && comp.grr.pctTol > comp.grr.pctStudy ? '%Tolerance' : '%Study Var' };
}

const f = (v, d = 4) => (v == null ? '' : !Number.isFinite(v) ? (v > 0 ? 'inf' : '') : Number(v.toPrecision(6)).toString().length > 12 ? v.toExponential(d) : Number(v.toPrecision(6)).toString());
const f2 = (v) => (v == null ? '' : v.toFixed(2));

export function resultsCSV(res, sep = ',') {
  const q = (v) => { const s = formulaSafe(v, sep); return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const line = (a) => a.map(q).join(sep);
  const out = [];
  out.push(line(['Gage R&R Calculator (Jarbas Labs)', res.study.note]));
  out.push(line(['Method', 'Source', 'Variance', '%Contribution', 'StdDev', `Study Var (${res.k}*SD)`, '%Study Var', '%Tolerance']));
  for (const r of res.rows) out.push(line(['ANOVA', r.source, f(r.variance), f2(r.contribution), f(r.sd), f(r.studyVar), f2(r.pctStudy), r.pctTol == null ? '' : f2(r.pctTol)]));
  out.push(line(['ANOVA', 'ndc', res.ndc]));
  if (res.ar.available) {
    for (const r of res.ar.rows) out.push(line(['Average & Range', r.source, f(r.variance), f2(r.contribution), f(r.sd), f(r.studyVar), f2(r.pctStudy), r.pctTol == null ? '' : f2(r.pctTol)]));
    out.push(line(['Average & Range', 'ndc', res.ar.ndc]));
  }
  out.push(line(['ANOVA table', 'Source', 'DF', 'SS', 'MS', 'F', 'P']));
  for (const r of res.anova.table) out.push(line(['ANOVA table', r.source, r.df, f(r.ss), f(r.ms), f(r.F), r.p == null ? '' : fmtP(r.p)]));
  for (const n of res.anova.notes) out.push(line(['Note', n]));
  out.push(line(['Verdict (common guideline, AIAG MSA)', res.verdict.text, res.verdict.ndcText]));
  out.push(line(['Study parts', ...res.study.parts.map((p) => clipCell(p, 60))]));
  out.push(line(['Study operators', ...res.study.operators.map((o) => clipCell(o, 60))]));
  return out.join('\r\n') + '\r\n';
}

export function summaryText(res) {
  const s = [];
  s.push('Gage R&R (ANOVA, crossed) - Jarbas Labs Gage R&R Calculator');
  s.push(res.study.note);
  s.push(`Study variation = ${res.k} × SD${res.tolerance ? `; tolerance = ${res.tolerance}` : ''}.`);
  s.push('');
  s.push('Source | %Contribution | %Study Var' + (res.tolerance ? ' | %Tolerance' : ''));
  for (const r of res.rows) s.push(`${r.source} | ${f2(r.contribution)}% | ${f2(r.pctStudy)}%` + (res.tolerance ? ` | ${f2(r.pctTol)}%` : ''));
  s.push(`Number of distinct categories (ndc): ${Number.isFinite(res.ndc) ? res.ndc : '∞'}`);
  for (const n of res.anova.notes) s.push(n);
  if (res.ar.available) s.push(`Average & Range: %GRR = ${f2(res.ar.grr.pctStudy)}% of TV, EV = ${f(res.ar.EV)}, AV = ${f(res.ar.AV)}, PV = ${f(res.ar.PV)}, ndc = ${res.ar.ndc}.`);
  else s.push(res.ar.reason);
  s.push(`Common guideline (AIAG MSA), based on ${res.basis}: ${res.verdict.text} ${res.verdict.ndcText}`);
  return s.join('\n');
}

/** Made-up example: 10 parts × 3 operators × 3 trials, long format (TAB). Not from any manual. */
export const EXAMPLE = (() => {
  const truth = [2.48, 2.53, 2.41, 2.62, 2.57, 2.45, 2.59, 2.50, 2.66, 2.38];
  const bias = { Ana: 0, Ben: 0.011, Chen: -0.004 };
  let seed = 20261231; // fixed LCG, so the example is always the same
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const gauss = (sd) => sd * (rnd() + rnd() + rnd() + rnd() + rnd() + rnd() - 3) / 0.7071;
  const inter = truth.map(() => Object.keys(bias).map(() => gauss(0.002)));
  const lines = ['Part\tOperator\tTrial\tMeasurement'];
  Object.keys(bias).forEach((op, j) => { for (let t = 1; t <= 3; t++) truth.forEach((v, i) => {
    lines.push(`${i + 1}\t${op}\t${t}\t${(v + bias[op] + inter[i][j] + gauss(0.006)).toFixed(3)}`);
  }); });
  return lines.join('\n');
})();
