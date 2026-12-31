import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { analyze, compute, rangeSigma, patnaikDf, D2, D3, PV_MIN, parseStudy, readSettings, tInv2, resultsCSV, verdictText, fmt, EXAMPLE, EXAMPLE_SETTINGS, LIMITS } from '../site/gage-linearity-and-bias-study/linearity.js';
import { linearityXLSX, sheetXML, sampleStudy, computeCells, formulas, RESULTS, FIRST, LAST, REF_FIRST } from '../site/gage-linearity-and-bias-study/linxlsx.js';
import { tTwoSided } from '../site/type-1-gage-study/type1.js';
import { unzipStore } from '../site/log-template/logtemplate.js';

const dir = new URL('../site/gage-linearity-and-bias-study/', import.meta.url);
const site = new URL('../site/', import.meta.url);
const dec = new TextDecoder();
const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const close = (a, b, msg, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.max(1e-12, Math.abs(b)), `${msg}: ${a} vs ${b}`);

// AIAG MSA 4th ed. linearity example (5 parts x 12 trials), also Minitab's sample data for this study.
const AIAG = [
  [2, [2.7, 2.5, 2.4, 2.5, 2.7, 2.3, 2.5, 2.5, 2.4, 2.4, 2.6, 2.4]],
  [4, [5.1, 3.9, 4.2, 5.0, 3.8, 3.9, 3.9, 3.9, 3.9, 4.0, 4.1, 3.8]],
  [6, [5.8, 5.7, 5.9, 5.9, 6.0, 6.1, 6.0, 6.1, 6.4, 6.3, 6.0, 6.1]],
  [8, [7.6, 7.7, 7.8, 7.7, 7.8, 7.8, 7.8, 7.7, 7.8, 7.5, 7.6, 7.7]],
  [10, [9.1, 9.3, 9.5, 9.3, 9.4, 9.5, 9.5, 9.5, 9.6, 9.2, 9.3, 9.4]],
];
const UNEVEN = [[0.5, [0.512, 0.498, 0.505]], [1.5, [1.49, 1.51, 1.503, 1.497, 1.508]], [2.5, [2.52]], [4.0, [3.99, 4.012, 4.004, 3.998, 4.006, 4.001, 3.995]], [7.25, [7.24, 7.262, 7.255, 7.249]]];
const toText = (d) => d.map(([r, v]) => [r, ...v].join('\t')).join('\n');
const groupsOf = (d) => d.map(([reference, values]) => ({ reference, values }));

// Independent Python 3 + numpy + scipy (stats.linregress, stats.ttest_1samp, stats.t.ppf), run 31/12/2026 (uvx --with scipy).
const PY = {
  aiag: { d: AIAG, pv: 16.5368, want: { slope: -0.13166666666666668, constant: 0.7366666666666667, s: 0.23953978864653694, rsq: 0.7143184159322422,
    seSlope: 0.01093344547181068, seConst: 0.07252427259161259, pSlope: 2.037715582285776e-17, pConst: 1.7337995954622695e-14, avgBias: -0.05333333333333335,
    pctLinearity: 13.166666666666668, pBias: 0.08942202272135744 },
    refs: [[0.4916666666666667, 2.8723331044428382e-08], [0.12499999999999989, 0.3539913252676833], [0.024999999999999984, 0.6671307107628142], [-0.29166666666666674, 6.419480505543586e-07], [-0.6166666666666666, 1.5544448003802917e-08]], band: false },
  example: { d: null, pv: 1.2, want: { slope: -0.012149999999999989, constant: 0.07429999999999992, s: 0.014107474378262593, rsq: 0.8607475000728826, seSlope: 0.0007053737189131297,
    seConst: 0.004678919925224935, pSlope: 3.479343126506932e-22, pConst: 9.735827243265346e-21, avgBias: 0.001399999999999979, linearity: 0.014579999999999985, pctBias: 0.11666666666666492, pBias: 0.4998269706868045 },
    refs: [[0.049999999999999954, 1.1683873213484152e-05], [0.02499999999999991, 0.00037331297065582063], [0.0019999999999999575, 0.6424151377207893], [-0.021999999999999888, 0.0005042705761362694], [-0.04800000000000004, 1.0819774092142823e-06]], band: false },
  uneven: { d: UNEVEN, pv: 3, want: { slope: -0.0004851847479636639, constant: 0.004411757761775529, s: 0.008415671999223752, rsq: 0.019177816062038843, seSlope: 0.0008178364321105683,
    seConst: 0.0033745045140623287, pSlope: 0.5603923548150165, pConst: 0.2075382165332524, avgBias: 0.0027499999999999803, linearity: 0.0014555542438909916, pctBias: 0.09166666666666601, pBias: 0.1429068012982607 },
    refs: [[0.0050000000000000044, 0.3415730780407793], [0.0016000000000000014, 0.6852609801958027], [0.020000000000000018, null], [0.0008571428571428896, 0.7669630187874994], [0.0014999999999998348, 0.7688373103144828]], band: true },
};
const exGroups = () => parseStudy(EXAMPLE).groups;
const studyOf = (name) => ({ groups: PY[name].d ? groupsOf(PY[name].d) : exGroups(), processVariation: PY[name].pv });

test('compute (sample standard deviation method) matches independent Python/scipy on 3 datasets (AIAG example, page example, uneven with a single reading)', () => {
  for (const name of Object.keys(PY)) {
    const st = studyOf(name), r = compute(st.groups, { ...st, method: 'sd' }), d = PY[name];
    for (const [k, want] of Object.entries(d.want)) close(r[k], want, `${name} ${k}`, /^p/.test(k) ? 1e-7 : 1e-9);
    d.refs.forEach(([avg, p], i) => {
      close(r.refs[i].avgBias, avg, `${name} ref ${i} bias`, 1e-9);
      if (p == null) assert.equal(r.refs[i].p, null); else close(r.refs[i].p, p, `${name} ref ${i} p`, 1e-7);
    });
    assert.equal(r.zeroInBand, d.band, name + ' band');
  }
});

test('AIAG example matches Minitab published results (%Linearity 13.2, %Bias per reference 0.2 to 3.7, slope p 0.000)', () => {
  const r = analyze(toText(AIAG), { processVariation: '16.5368' });
  assert.equal(r.ok, true); assert.equal(r.n, 60); assert.equal(r.g, 5);
  assert.equal(r.pctLinearity.toFixed(1), '13.2');
  const pcts = r.refs.map((q) => q.pctBias);
  assert.equal(Math.min(...pcts).toFixed(1), '0.2'); assert.equal(Math.max(...pcts).toFixed(1), '3.7');
  assert.ok(r.pSlope < 0.0005); assert.equal(r.linearityPresent, true);
  assert.deepEqual(r.refs.map((q) => q.significant), [true, false, false, true, true], 'refs 2, 8, 10 biased; 4 and 6 not (as Minitab)');
  assert.equal(verdictText(r).head, 'Linearity present');
});

test('t quantile and band', () => {
  close(tInv2(0.05, 58), 2.0017174841452174, 't.ppf(0.975, 58)', 1e-9);
  close(tInv2(0.05, 1), 12.706204736174707, 'df 1', 1e-9);
  close(tTwoSided(tInv2(0.01, 7), 7), 0.01, 'roundtrip', 1e-9);
  assert.ok(Number.isNaN(tInv2(0, 5))); assert.ok(Number.isNaN(tInv2(0.05, 0)));
  const r = analyze(toText(UNEVEN), { processVariation: '3' });
  assert.equal(r.zeroInBand, true); assert.equal(r.linearityPresent, false);
  assert.ok(r.notes.some((n) => /single measurement/.test(n))); assert.ok(r.notes.some((n) => /fewer than 10/.test(n)));
});

test('parser: wide and long layouts, header, Minitab Part column, decimal comma, errors, caps', () => {
  const wide = parseStudy('Reference\tR1\tR2\n2\t2.1\t2.0\n4\t4.1\t3.9').groups;
  assert.deepEqual(wide, [{ reference: 2, values: [2.1, 2.0] }, { reference: 4, values: [4.1, 3.9] }]);
  const long = parseStudy('2,2.1\n4,4.1\n2,2.0\n4,3.9').groups;
  assert.deepEqual(long, wide, 'long rows group by reference');
  assert.deepEqual(parseStudy('Part\tReference\tResponse\n1\t2\t2.1\n1\t2\t2.0\n2\t4\t4.1\n2\t4\t3.9').groups, wide, 'Minitab layout');
  assert.deepEqual(parseStudy('2;2,1;2,0\n4;4,1;3,9').groups, wide, 'decimal comma with ;');
  assert.deepEqual(parseStudy('2 2.1 2.0\r\n4 4.1 3.9').groups, wide);
  assert.match(parseStudy('').error, /Paste/);
  assert.match(parseStudy('2\t2.1\n2\t2.0').error, /At least 2 different/);
  assert.match(parseStudy('2\t2.1\n4').error, /Row 2 has a reference value but no measurement/);
  assert.match(parseStudy('abc\t1\n2\t2.1\n4\t4.1').groups ? 'ok' : 'header', /ok/);
  assert.match(parseStudy('2\t2.1\n4\tabc').error, /"abc" is not a number/);
  assert.match(parseStudy('2\t2.1\n4\t=HYPERLINK("x")').error, /not a number/);
  assert.match(parseStudy('2\t2.1\n4\t1e309').error, /out of range/);
  assert.match(parseStudy('2\t2.1\n4\t' + 'x'.repeat(5000)).error, /too many characters/);
  assert.ok(parseStudy('2\t2.1\n4\t' + 'x'.repeat(5000)).error.length < 200, 'error does not echo the cell');
  assert.match(parseStudy('1\t1\n'.repeat(LIMITS.values + 1)).error, /limit/);
  assert.match(parseStudy('1 '.repeat(LIMITS.chars)).error, /too much text/);
  assert.match(parseStudy(Array.from({ length: 101 }, (_, i) => `${i}\t${i}`).join('\n')).error, /reference values/);
  assert.equal(readSettings({ processVariation: '6,5' }).processVariation, 6.5);
  assert.match(readSettings({ processVariation: '-1' }).error, /positive/);
  assert.equal(readSettings({ processVariation: '' }).processVariation, null);
});

test('analyze: errors and notes', () => {
  assert.match(analyze('1\t1.1\n2\t2.1', {}).error, /At least 3/);
  assert.match(analyze('1\t1.1\t1.1\n2\t2.1\t2.1', {}).error, /spread around the line is 0/);
  assert.match(analyze('1\t1.1\n2\t2.1', { processVariation: 'abc' }).error, /process variation/);
  const r = analyze(EXAMPLE, {});
  assert.equal(r.ok, true); assert.equal(r.linearity, null); assert.equal(r.pctBias, null);
  assert.ok(r.notes.some((n) => /process variation/.test(n)));
  assert.equal(analyze(EXAMPLE, EXAMPLE_SETTINGS).notes.length, 0);
  const huge = analyze('1e100\t-1e100\t1e100\n-1e100\t1e100\t0', {});
  if (huge.ok) for (const k of ['slope', 'constant', 's']) assert.ok(Number.isFinite(huge[k]), k);
});

test('CSV export: anti-formula, numbers, one row per measurement', () => {
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  const csv = resultsCSV(r);
  assert.match(csv, /\r\nSlope,'-0\.01215,SE,/, 'negative numbers get the quote like the other calibration CSVs');
  assert.match(csv, /Verdict \(slope p < 0\.05\),Linearity present/);
  assert.equal(csv.trim().split('\r\n').filter((l) => /^\d+(\.\d+)?,\d+(\.\d+)?,'?-?\d[\d.]*$/.test(l)).length, 50);
  for (const l of csv.trim().split('\r\n')) for (const c of l.split(',')) assert.ok(!/^[=+\-@]/.test(c), 'formula-safe cell ' + c);
  for (const l of resultsCSV(r, ';').trim().split('\r\n')) for (const c of l.split(';')) assert.ok(!/^[=+\-@]/.test(c), 'formula-safe cell ' + c);
});

/* ---------- .xlsx ---------- */

function parseSheet(xml) {
  const cells = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const [, ref, attrs, body = ''] = m;
    const f = body.match(/<f>([\s\S]*?)<\/f>/), v = body.match(/<v>([\s\S]*?)<\/v>/), t = body.match(/<t[^>]*>([\s\S]*?)<\/t>/);
    const type = (attrs.match(/t="(\w+)"/) || [])[1];
    cells[ref] = { f: f ? unxml(f[1]) : null, type, v: t ? unxml(t[1]) : v ? (type === 'str' ? unxml(v[1]) : Number(v[1])) : null };
  }
  return cells;
}

/** Tiny spreadsheet evaluator for the functions this template uses. Text and blanks are skipped like Excel does. */
function evaluate(cells) {
  const memo = {};
  const col = (r) => r.match(/^[A-Z]+/)[0], row = (r) => Number(r.replace(/^[A-Z]+/, ''));
  const V = (ref) => {
    if (ref in memo) return memo[ref];
    const c = cells[ref];
    const out = !c ? null : c.f ? run(c.f) : c.v === '' ? null : c.v;
    memo[ref] = out; return out;
  };
  const R = (a, b) => {
    const out = [];
    for (let ci = col(a).charCodeAt(0); ci <= col(b).charCodeAt(0); ci++) for (let ri = row(a); ri <= row(b); ri++) out.push(V(String.fromCharCode(ci) + ri));
    return out;
  };
  const isN = (x) => typeof x === 'number';
  const nums = (args) => args.flat().filter(isN);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const pairs = (ys, xs) => { const p = []; ys.forEach((y, i) => { if (isN(y) && isN(xs[i])) p.push([xs[i], y]); }); return p; };
  const fit = (ys, xs) => {
    const p = pairs(ys, xs), mx = mean(p.map((q) => q[0])), my = mean(p.map((q) => q[1]));
    let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of p) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
    const b = sxy / sxx; return { n: p.length, b, a: my - b * mx, sxx, sxy, syy };
  };
  const crit = (c) => (typeof c === 'string' && /^>/.test(c) ? (x) => isN(x) && x > Number(c.slice(1)) : (x) => x === c);
  const fn = {
    IF: (c, a, b = false) => (c ? a : b), COUNT: (...a) => nums(a).length, AND: (...a) => a.every(Boolean), OR: (...a) => a.some(Boolean),
    ISNUMBER: isN, SUM: (...a) => nums(a).reduce((x, y) => x + y, 0), AVERAGE: (...a) => mean(nums(a)),
    DEVSQ: (...a) => { const n = nums(a), m = mean(n); return n.reduce((s, x) => s + (x - m) ** 2, 0); },
    SLOPE: (y, x) => fit(y, x).b, INTERCEPT: (y, x) => fit(y, x).a,
    STEYX: (y, x) => { const f = fit(y, x); return Math.sqrt((f.syy - f.sxy ** 2 / f.sxx) / (f.n - 2)); },
    RSQ: (y, x) => { const f = fit(y, x); return f.sxy ** 2 / (f.sxx * f.syy); },
    COUNTIF: (r, c) => r.filter(crit(c)).length,
    AVERAGEIF: (r, c, s) => { const k = crit(c), v = s.filter((x, i) => k(r[i]) && isN(x)); return mean(v); },
    SUMIF: (r, c, s) => { const k = crit(c); return s.reduce((t, x, i) => t + (k(r[i]) && isN(x) ? x : 0), 0); },
    SQRT: Math.sqrt, ABS: Math.abs, N: (x) => (isN(x) ? x : 0),
    TDIST2T: (x, df) => (isN(x) ? tTwoSided(x, df) : NaN),
  };
  const run = (f) => {
    const js = f.replace(/\$/g, '').replace(/_xlfn\.T\.DIST\.2T\(/g, 'TDIST2T(')
      .replace(/"[^"]*"|([A-Z]+\d+):([A-Z]+\d+)|\b([A-Z][A-Z0-9]*)\(|\b([A-Z]+\d+)\b|\^|&|<>|<=|>=|=/g, (m, a, b, name, ref) => {
        if (m.startsWith('"')) return JSON.stringify(m.slice(1, -1));
        if (a) return `R("${a}","${b}")`;
        if (name) { assert.ok(fn[name], 'unknown function ' + name); return `fn.${name}(`; }
        if (ref) return `V("${ref}")`;
        return { '^': '**', '&': '+', '<>': '!==', '<=': '<=', '>=': '>=', '=': '===' }[m];
      });
    return new Function('fn', 'R', 'V', `return (${js});`)(fn, R, V);
  };
  return V;
}
const sheetOf = (bytes) => dec.decode(unzipStore(bytes).find((f) => f.name === 'xl/worksheets/sheet1.xml').data);
const checkAll = (cells, V, name) => {
  for (const [ref, c] of Object.entries(cells)) if (c.f) {
    if (typeof c.v === 'number') close(V(ref), c.v, `${name} eval ${ref}`, 1e-9); else assert.equal(V(ref) ?? '', c.v ?? '', `${name} eval ${ref}`);
  }
};

test('committed .xlsx is the current build, valid stored zip, Excel function prefix', () => {
  const file = new Uint8Array(readFileSync(new URL('gage-linearity-and-bias-study-template.xlsx', dir)));
  assert.deepEqual(file, linearityXLSX(), 'run node scripts/build-linearity-template.js');
  const files = unzipStore(file);
  for (const n of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml'])
    assert.ok(files.some((f) => f.name === n), n);
  assert.ok(files.every((f) => f.crcOk && f.method === 0));
  assert.match(dec.decode(files.find((f) => f.name === 'xl/workbook.xml').data), /fullCalcOnLoad="1"/);
  const xml = sheetOf(file);
  assert.doesNotMatch(xml.replace(/_xlfn\.T\.DIST\.2T/g, ''), /T\.DIST/, 'no unprefixed T.DIST');
  assert.doesNotMatch(xml, /HYPERLINK|WEBSERVICE|DDE/);
  for (const m of xml.matchAll(/<f>([\s\S]*?)<\/f>/g)) assert.ok(!/[<>"]/.test(m[1]), 'escaped formula ' + m[1]);
  for (const f of Object.values(formulas())) {
    assert.equal([...f].filter((c) => c === '(').length, [...f].filter((c) => c === ')').length, f);
    assert.equal([...f].filter((c) => c === '"').length % 2, 0, f);
  }
  const cells = parseSheet(xml);
  assert.equal(LAST - FIRST + 1, 150);
  for (let r = FIRST; r <= LAST; r++) assert.ok(cells['A' + r] && cells['B' + r] && cells['C' + r].f, 'row ' + r);
  assert.equal(cells.B4.v, 1.2); assert.equal(cells.A9.v, 2); assert.equal(cells.B9.v, 2.06); assert.equal(cells['G' + REF_FIRST].v, 2);
});

test('cached values equal the calculator and Python, and the formulas recompute every cell', () => {
  const cells = parseSheet(sheetOf(linearityXLSX()));
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS), w = PY.example.want;
  const expect = { H4: r.n, H5: r.g, H8: w.slope, H9: w.constant, H10: w.s, H11: w.rsq, H12: w.seSlope, H13: w.seConst, H14: w.pSlope, H15: w.pConst, H16: w.linearity, H17: r.pctLinearity, H18: w.avgBias, H19: w.pctBias, H21: w.pBias };
  for (const [ref, want] of Object.entries(expect)) { assert.ok(cells[ref].f, ref + ' has a formula'); close(cells[ref].v, want, 'cache ' + ref, /H1[45]|H21/.test(ref) ? 1e-7 : 1e-9); }
  assert.equal(cells.H22.v, 'Linearity present'); assert.equal(cells.H23.v, 'All measurements in the table');
  PY.example.refs.forEach(([avg, p], i) => { close(cells['I' + (REF_FIRST + i)].v, avg, 'ref bias ' + i); close(cells['L' + (REF_FIRST + i)].v, p, 'ref p ' + i, 1e-7); });
  checkAll(cells, evaluate(cells), 'example');
});

test('other datasets in the sheet: AIAG (60 rows), uneven with a single reading, no process variation', () => {
  for (const name of ['aiag', 'uneven']) {
    const cells = parseSheet(sheetXML(studyOf(name)));
    const V = evaluate(cells), w = PY[name].want;
    close(V('H8'), w.slope, name + ' slope'); close(V('H14'), w.pSlope, name + ' p slope', 1e-7); close(V('H21'), w.pBias, name + ' p bias', 1e-7);
    PY[name].refs.forEach(([avg, p], i) => { close(V('I' + (REF_FIRST + i)), avg, `${name} ref ${i}`); if (p == null) assert.equal(V('L' + (REF_FIRST + i)), ''); else close(V('L' + (REF_FIRST + i)), p, `${name} ref p ${i}`, 1e-7); });
    checkAll(cells, V, name);
  }
  const nopv = parseSheet(sheetXML({ groups: exGroups(), processVariation: null }));
  const V = evaluate(nopv);
  assert.equal(V('H16'), ''); assert.equal(V('H19'), ''); assert.equal(nopv.H16.v, ''); assert.equal(V('M' + REF_FIRST), '');
  close(V('H17'), PY.example.want.slope * -100, '%Linearity without process variation');
  checkAll(nopv, V, 'nopv');
  for (const [ref] of RESULTS) assert.ok(ref in computeCells(sampleStudy()), ref);
});

/* ---------- page ---------- */

test('page: keyword in title/H1/URL, example first, JSON-LD, analytics, no innerHTML, footer links, sitemap, llms.txt', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.match(html, /<title>Gage Linearity and Bias Study Calculator/);
  assert.match(html, /<h1>Gage Linearity and Bias Study Calculator<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/gage-linearity-and-bias-study\/">/);
  assert.match(html, /href="gage-linearity-and-bias-study-template\.xlsx" download/);
  assert.ok(html.indexOf('id="ex"') < html.indexOf('id="data"'), 'example button first');
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline handlers');
  assert.ok(!/<script(?![^>]*application\/ld\+json)(?![^>]*\bsrc=)[^>]*>/.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'no inline scripts');
  assert.match(html, /cloudflareinsights/);
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  assert.equal(graph.find((g) => g['@type'] === 'WebApplication').offers.price, '0');
  const faq = graph.find((g) => g['@type'] === 'FAQPage').mainEntity;
  assert.equal(faq.length, 6);
  for (const q of faq) assert.ok(html.includes(`<summary>${q.name.replace(/&/g, '&amp;')}</summary>`), 'FAQ visible: ' + q.name);
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  assert.ok(html.includes(`%Linearity ${fmt(r.pctLinearity, 3)}%, linearity present`), 'example numbers on the page match');
  const kb = Math.round(statSync(new URL('gage-linearity-and-bias-study-template.xlsx', dir)).size / 1024);
  assert.ok(html.includes(`.xlsx, ${kb} KB`), 'file size on the button ' + kb);
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), 'no HTML sinks in page.js');
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/gage-linearity-and-bias-study\//);
  assert.match(readFileSync(new URL('llms.txt', site), 'utf8'), /calibration\/gage-linearity-and-bias-study\//);
  const pages = ['index.html', ...readdirSync(site).filter((d) => d !== 'gage-linearity-and-bias-study' && statSync(new URL(d, site)).isDirectory()).map((d) => d + '/index.html')];
  for (const p of pages) assert.match(readFileSync(new URL(p, site), 'utf8'), /href="(\.\.\/)?gage-linearity-and-bias-study\/"/, p);
});

// Range method (Minitab default). Independent Python 3 + scipy, 31/12/2026: d2, d3 by scipy.integrate.quad, Patnaik
// degrees of freedom by brentq on c4 (gammaln), p by stats.t.sf. AIAG example targets: Minitab's example output
// (ref 4 p 0.293, ref 6 p 0.688, average p 0.040) and the AIAG d2* table (m 12, g 1: 3.35016, 9.0 df).
const PYR = {
  aiag: { pBias: 0.04009650730677671, df: 44.0453748904833, refs: [1.7656727993695481e-07, 0.2934078150821223, 0.6882423434435415, 1.3122872472656091e-06, 1.7147682966229923e-07] },
  example: { pBias: 0.5090267679859692, df: 37.51555586648769, refs: [3.980750882855346e-05, 0.0011517321992596888, 0.6293024071063135, 0.0006389834077894347, 2.8988621917997953e-06] },
  uneven: { pBias: 0.18497487988745065, df: 11.810874259904294, refs: [0.35935087602474797, 0.6810819491411501, null, 0.7812322334249451, 0.7805423259753983] },
};

test('range method is the default and matches Minitab on the AIAG example (ref 4 p 0.293, ref 6 p 0.688, average p 0.040)', () => {
  const r = analyze(toText(AIAG), { processVariation: '16.5368' });
  assert.equal(r.method, 'range');
  assert.equal(r.refs[1].p.toFixed(3), '0.293'); assert.equal(r.refs[2].p.toFixed(3), '0.688'); assert.equal(r.pBias.toFixed(3), '0.040');
  assert.ok(r.pBias < 0.05, 'average bias significant, as in Minitab');
  close(r.d2star, 3.277001148, 'd2* m 12 g 5', 1e-6);
  const one = rangeSigma([{ range: 1, m: 12 }]);
  assert.equal(one.d2star.toFixed(5), '3.35016'); assert.equal(one.df.toFixed(1), '9.0');
  assert.equal(rangeSigma([{ range: 1, m: 2 }]).d2star.toFixed(5), '1.41421'); assert.equal(rangeSigma([{ range: 1, m: 2 }]).df.toFixed(1), '1.0');
  assert.equal(rangeSigma([{ range: 1, m: 5 }]).d2star.toFixed(4), '2.4812'); assert.equal(rangeSigma([{ range: 1, m: 10 }]).d2star.toFixed(5), '3.17905');
  assert.equal(verdictText(r).bias.includes('p = 0.040'), true);
  const sd = analyze(toText(AIAG), { processVariation: '16.5368', method: 'sd' });
  assert.equal(sd.method, 'sd'); assert.equal(sd.pBias.toFixed(3), '0.089');
});

test('range method matches independent Python/scipy on 3 datasets (equal and unequal m, a single reading)', () => {
  for (const name of Object.keys(PYR)) {
    const st = studyOf(name), r = compute(st.groups, st), d = PYR[name];
    assert.equal(r.method, 'range', name);
    close(r.pBias, d.pBias, name + ' p average', 2e-5); close(r.dfBias, d.df, name + ' df', 2e-5);
    d.refs.forEach((p, i) => { if (p == null) assert.equal(r.refs[i].p, null); else close(r.refs[i].p, p, `${name} ref ${i} p`, 2e-5); });
  }
});

test('range constants and Patnaik df: d2 table, asymptote, more than 50 readings falls back to sample standard deviation', () => {
  assert.equal(D2[12].toFixed(3), '3.258'); assert.equal(D3[12].toFixed(3), '0.778'); assert.equal(D2[2].toFixed(3), '1.128');
  close(patnaikDf(1e-7), 1 / 2e-7 - 0.25, 'asymptote', 1e-9);
  assert.ok(Math.abs(patnaikDf(1.01e-6) - patnaikDf(0.99e-6) * 0.99 / 1.01) < 1e3, 'continuous at the switch');
  assert.ok(Number.isNaN(patnaikDf(0)));
  const big = [[1, Array.from({ length: 60 }, (_, i) => 1 + (i % 7) * 0.01)], [2, Array.from({ length: 60 }, (_, i) => 2 + (i % 5) * 0.01)]];
  const r = analyze(toText(big), {});
  assert.equal(r.ok, true); assert.equal(r.method, 'sd'); assert.ok(r.notes.some((n) => /range method does not apply/.test(n)));
  const flat = analyze('1\t1\t1\t1\n2\t2.1\t2.2\t2.3', {});
  assert.equal(flat.ok, true); assert.equal(flat.refs[0].p, null, 'zero range: no test');
});

test('process variation below 1e-100 is rejected with a clear message (no infinite %Bias)', () => {
  for (const pv of ['1e-320', '1e-101', '0.5e-100']) {
    const r = analyze(toText(AIAG), { processVariation: pv });
    assert.equal(r.ok, false, pv); assert.match(r.error, /too small/);
  }
  const ok = analyze(toText(AIAG), { processVariation: String(PV_MIN) });
  assert.equal(ok.ok, true); assert.ok(Number.isFinite(ok.pctBias));
});

test('verdict says "p < 0.001", never "p = < 0.001" (linearity and type 1)', async () => {
  const r = analyze(toText(AIAG), { processVariation: '16.5368' });
  const v = verdictText(r);
  assert.match(v.lin, /\(p < 0\.001\)/); assert.ok(!/p = </.test(JSON.stringify(v)));
  const t1 = await import('../site/type-1-gage-study/type1.js');
  const vt = t1.verdictText({ capable: false, cg: 1, cgk: 1, bias: 0.5, p: 1e-9 });
  assert.match(vt.bias, /\(p < 0\.001\)/); assert.ok(!/p = </.test(vt.bias));
});

test('page: method selector defaults to range, bias table stays a table on phones, #out scroll margin, honest Minitab text', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.match(html, /<select id="method"><option value="range" selected>/);
  assert.match(html, /#out \{ scroll-margin-top|, #out \{ scroll-margin-top/);
  assert.ok(!/table\.grr thead \{ position: absolute/.test(html), 'only .stack tables become cards');
  assert.ok(!/slightly|and match it/.test(html));
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.match(js, /\['Average'\], 'num'\)/); assert.match(js, /'stack'\)/); assert.match(js, /method: \$\('method'\)\.value/);
});
