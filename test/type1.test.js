import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { analyze, compute, parseValues, readSettings, tTwoSided, resultsCSV, EXAMPLE, EXAMPLE_SETTINGS, LIMITS } from '../site/type-1-gage-study/type1.js';
import { type1XLSX, sheetXML, sampleStudy, computeCells, formulas, RESULTS, FIRST, LAST } from '../site/type-1-gage-study/type1xlsx.js';
import { unzipStore } from '../site/log-template/logtemplate.js';

const dir = new URL('../site/type-1-gage-study/', import.meta.url);
const site = new URL('../site/', import.meta.url);
const dec = new TextDecoder();
const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const close = (a, b, msg, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.max(1e-12, Math.abs(b)), `${msg}: ${a} vs ${b}`);

// Reference numbers computed independently in Python 3 with numpy + scipy (scipy.stats.t.sf and ttest_1samp agree),
// run 31/12/2026 (uvx --with scipy). Formulas from Minitab's "Methods and formulas for Type 1 Gage Study".
const exValues = EXAMPLE.split('\n').map(Number);
const PY = {
  example: { v: exValues, ref: 25.0, tol: 0.06, K: 20, L: 6,
    want: { n: 50, mean: 25.00042, s: 0.0013414886644078413, t: 2.2138453792172013, p: 0.03152454883713097, cg: 1.4908810287136032, cgk: 1.3865193567040708, pctRep: 13.414886644078413, pctRepBias: 14.424609294703604 } },
  small: { v: [10.02, 10.01, 9.99, 10.03, 10.00, 10.02, 10.01, 9.98, 10.02, 10.01, 10.00, 10.03], ref: 10.0, tol: 0.5, K: 20, L: 6,
    want: { n: 12, mean: 10.01, s: 0.01537412229571582, t: 2.253202848596432, p: 0.045632906787249794, cg: 1.0840727259800078, cgk: 0.867258180784011, pctRep: 18.448946754858987, pctRepBias: 23.061183443573608 } },
  bigbias: { v: [5.11, 5.12, 5.10, 5.13, 5.11, 5.12, 5.10, 5.11, 5.12, 5.11], ref: 5.0, tol: 1.0, K: 20, L: 6,
    want: { n: 10, mean: 5.113, s: 0.009486832980505205, t: 37.66666666666655, p: 3.2510302775213294e-11, cg: 3.5136418446315076, cgk: -0.45677343980211105, pctRep: 5.692099788303123, pctRepBias: null } },
  k15l4: { v: [2.501, 2.503, 2.499, 2.502, 2.500, 2.504, 2.498, 2.501, 2.503, 2.502, 2.500, 2.501, 2.499, 2.502, 2.503, 2.501, 2.500, 2.502, 2.501, 2.500, 2.503, 2.499, 2.502, 2.501, 2.500], ref: 2.5, tol: 0.02, K: 15, L: 4,
    want: { n: 25, mean: 2.50108, s: 0.001525341491819634, t: 3.5401908549396355, p: 0.0016678166441059985, cg: 0.49169317429718534, cgk: 0.13767408880322177, pctRep: 30.50682983639268, pctRepBias: 108.95296370139461 } },
};
const studyOf = (d) => ({ values: d.v, reference: d.ref, tolerance: d.tol, K: d.K, L: d.L, resolution: null });

test('compute matches an independent Python/scipy computation on 4 datasets', () => {
  for (const [name, d] of Object.entries(PY)) {
    const r = compute(d.v, studyOf(d));
    for (const [k, want] of Object.entries(d.want)) {
      if (want === null) assert.equal(r[k], null, `${name} ${k}`);
      else close(r[k], want, `${name} ${k}`, k === 'p' ? 1e-8 : 1e-9);
    }
  }
  assert.equal(compute(PY.example.v, studyOf(PY.example)).capable, true);
  assert.equal(compute(PY.bigbias.v, studyOf(PY.bigbias)).capable, false);
});

test('Student t two-sided p-value', () => {
  close(tTwoSided(2, 9), 0.07655282377070101, 't=2 df=9 (scipy)', 1e-9);
  assert.equal(tTwoSided(0, 5), 1);
  close(tTwoSided(1.959963984540054, 1e7), 0.05, 'large df -> normal', 1e-5);
  close(tTwoSided(12.706204736174707, 1), 0.05, 't table df=1', 1e-9);
  assert.equal(tTwoSided(Infinity, 3), 0);
  assert.ok(Number.isNaN(tTwoSided(NaN, 3)));
});

test('analyze: example is capable with significant bias; notes and errors', () => {
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  assert.equal(r.ok, true); assert.equal(r.n, 50); assert.equal(r.capable, true);
  assert.ok(r.p < 0.05); close(r.resPct, 100 * 0.001 / 0.06, 'resolution %');
  assert.equal(r.notes.length, 0);
  const few = analyze('1.01\n1.02\n0.99', { reference: '1', tolerance: '1' });
  assert.equal(few.ok, true); assert.match(few.notes[0], /at least 10/);
  const bb = analyze(PY.bigbias.v.join('\n'), { reference: '5', tolerance: '1' });
  assert.ok(bb.notes.some((n) => /not defined/.test(n))); assert.ok(bb.notes.some((n) => /outside/.test(n)));
  assert.match(analyze('1\n2', { reference: '', tolerance: '1' }).error, /reference value/);
  assert.match(analyze('1\n2', { reference: '1', tolerance: '' }).error, /tolerance/);
  assert.match(analyze('1\n2', { reference: '1', tolerance: '-1' }).error, /positive/);
  assert.match(analyze('1\n2', { reference: '1', tolerance: '0' }).error, /positive/);
  assert.equal(analyze('1\n2', { reference: '1', usl: '2', lsl: '1.5' }).settings.tolerance, 0.5);
  assert.match(analyze('1\n2', { reference: '1', tolerance: '1', K: '200' }).error, /K/);
  assert.match(analyze('1\n2', { reference: '1', tolerance: '1', L: '0' }).error, /L/);
  assert.match(analyze('1\n2', { reference: '1e309', tolerance: '1' }).error, /reference/);
  assert.match(analyze('1\n2', { reference: '1', tolerance: '1e309' }).error, /tolerance/);
  assert.match(analyze('5', { reference: '1', tolerance: '1' }).error, /At least 2/);
  assert.match(analyze('', { reference: '1', tolerance: '1' }).error, /Paste/);
  assert.match(analyze('2.5\n2.5\n2.5\n2.5', { reference: '2.5', tolerance: '1' }).error, /identical/);
  assert.match(analyze(Array(30).fill('0.1').join('\n'), { reference: '0', tolerance: '1' }).error, /identical/);
  for (const bad of ['1e309\n2', '1\n-1e309', '1\nInfinity', '1\nNaN', '1\n1e101']) {
    const e = analyze(bad, { reference: '1', tolerance: '1' });
    assert.equal(e.ok, false, bad); if (/\d/.test(bad.split('\n')[1])) assert.doesNotMatch(e.error, /Infinity|NaN|∞/, bad);
  }
  const huge = analyze('1e100\n-1e100\n0', { reference: '0', tolerance: '1' });
  if (huge.ok) for (const k of ['mean', 's', 'cg', 'cgk', 'pctRep', 't', 'p']) assert.ok(Number.isFinite(huge[k]), k);
});

test('parser: separators, decimal comma, header, caps', () => {
  assert.deepEqual(parseValues('Measurement\n1.5\n1.6').values, [1.5, 1.6]);
  assert.deepEqual(parseValues('1,5\n1,6\n1,7').values, [1.5, 1.6, 1.7]);
  assert.deepEqual(parseValues('1,5\t1,6\n1,7').values, [1.5, 1.6, 1.7]);
  assert.deepEqual(parseValues('1,5;1,6;1,7').values, [1.5, 1.6, 1.7]);
  assert.deepEqual(parseValues('1.5,1.6,1.7').values, [1.5, 1.6, 1.7]);
  assert.deepEqual(parseValues('1.5, 1.6\r\n1.7 1.8').values, [1.5, 1.6, 1.7, 1.8]);
  assert.deepEqual(parseValues('−0.5\n+0.5').values, [-0.5, 0.5]);
  assert.match(parseValues('1\nabc\n2').error, /"abc" is not a number/);
  assert.match(parseValues('1\n=HYPERLINK("x")\n2').error, /not a number/);
  assert.match(parseValues('1\n' + '9'.repeat(41)).error, /too many digits/);
  assert.match(parseValues('1\n' + 'x'.repeat(5000)).error, /too many digits/);
  assert.ok(parseValues('1\n' + 'x'.repeat(5000)).error.length < 200, 'error does not echo the whole cell');
  assert.match(parseValues(Array(LIMITS.values + 1).fill('1').join('\n')).error, /limit/);
  assert.match(parseValues('1\n'.repeat(LIMITS.chars)).error, /too much text/);
  assert.equal(parseValues(Array(LIMITS.values).fill('1.1').join('\n')).values.length, LIMITS.values);
  assert.equal(readSettings({ reference: '25,000', tolerance: '0,06' }).tolerance, 0.06);
});

test('CSV export: anti-formula, numbers, one row per measurement', () => {
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  const csv = resultsCSV(r);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.filter((l) => /^\d+,/.test(l)).length, 50);
  assert.match(csv, /\r\nCg,1\.49088102\d*\r\n/);
  assert.match(csv, /Verdict \(common guideline Cg and Cgk >= 1\.33\),Capable/);
  for (const l of lines) assert.ok(!/^[=+@]/.test(l), l);
  const neg = analyze('-1.01\n-1.02\n-0.99', { reference: '-1', tolerance: '1' });
  for (const l of resultsCSV(neg, ';').trim().split('\r\n')) for (const c of l.split(';')) assert.ok(!/^[=+\-@]/.test(c), 'formula-safe cell ' + c);
});

/* ---------- .xlsx ---------- */

function parseSheet(xml) {
  const cells = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const [, ref, attrs, body = ''] = m;
    const f = body.match(/<f>([\s\S]*?)<\/f>/), v = body.match(/<v>([\s\S]*?)<\/v>/), t = body.match(/<t[^>]*>([\s\S]*?)<\/t>/);
    const type = (attrs.match(/t="(\w+)"/) || [])[1];
    cells[ref] = { f: f ? unxml(f[1]) : null, type,
      v: t ? unxml(t[1]) : v ? (type === 'str' ? unxml(v[1]) : Number(v[1])) : null };
  }
  return cells;
}

/** Tiny spreadsheet evaluator for the functions this template uses (adapted from the gage R&R template test). */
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
  const nums = (args) => args.flat().filter((x) => typeof x === 'number');
  const fn = {
    IF: (c, a, b = false) => (c ? a : b), COUNT: (...a) => nums(a).length, AND: (...a) => a.every(Boolean),
    AVERAGE: (...a) => { const n = nums(a); return n.reduce((x, y) => x + y, 0) / n.length; },
    STDEV: (...a) => { const n = nums(a); const m = n.reduce((x, y) => x + y, 0) / n.length; return Math.sqrt(n.reduce((s, x) => s + (x - m) ** 2, 0) / (n.length - 1)); },
    SQRT: Math.sqrt, ABS: Math.abs, N: (x) => (typeof x === 'number' ? x : 0),
    TDIST2T: (x, df) => (typeof x === 'number' ? tTwoSided(x, df) : NaN),
  };
  const run = (f) => {
    const js = f.replace(/_xlfn\.T\.DIST\.2T\(/g, 'TDIST2T(')
      .replace(/"[^"]*"|([A-Z]+\d+):([A-Z]+\d+)|\b([A-Z][A-Z0-9]*)\(|\b([A-Z]+\d+)\b|\^|&|<=|>=|=/g, (m, a, b, name, ref) => {
        if (m.startsWith('"')) return JSON.stringify(m.slice(1, -1));
        if (a) return `R("${a}","${b}")`;
        if (name) { assert.ok(fn[name], 'unknown function ' + name); return `fn.${name}(`; }
        if (ref) return `V("${ref}")`;
        return { '^': '**', '&': '+', '<=': '<=', '>=': '>=', '=': '===' }[m];
      });
    return new Function('fn', 'R', 'V', `return (${js});`)(fn, R, V);
  };
  return V;
}
const sheetOf = (bytes) => dec.decode(unzipStore(bytes).find((f) => f.name === 'xl/worksheets/sheet1.xml').data);

test('committed .xlsx is the current build, valid stored zip, Excel function prefix', () => {
  const built = type1XLSX();
  const file = new Uint8Array(readFileSync(new URL('type-1-gage-study-template.xlsx', dir)));
  assert.deepEqual(file, built, 'run node scripts/build-type1-template.js');
  const files = unzipStore(file);
  for (const n of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml'])
    assert.ok(files.some((f) => f.name === n), n);
  assert.ok(files.every((f) => f.crcOk && f.method === 0));
  assert.match(dec.decode(files.find((f) => f.name === 'xl/workbook.xml').data), /fullCalcOnLoad="1"/);
  const xml = sheetOf(file);
  assert.match(xml, /<f>IF\(E9=&quot;&quot;,&quot;&quot;,_xlfn\.T\.DIST\.2T\(E9,E4-1\)\)<\/f>/);
  assert.doesNotMatch(xml.replace(/_xlfn\.T\.DIST\.2T/g, ''), /T\.DIST/, 'no unprefixed T.DIST');
  for (const m of xml.matchAll(/<f>([\s\S]*?)<\/f>/g)) assert.ok(!/[<>"]/.test(m[1]), 'escaped formula ' + m[1]);
  for (const f of Object.values(formulas())) {
    assert.equal([...f].filter((c) => c === '(').length, [...f].filter((c) => c === ')').length, f);
    assert.equal([...f].filter((c) => c === '"').length % 2, 0, f);
  }
  // 50 yellow measurement rows, inputs typed as numbers
  const cells = parseSheet(xml);
  assert.equal(LAST - FIRST + 1, 50);
  for (let r = FIRST; r <= LAST; r++) assert.ok(cells['B' + r], 'B' + r);
  assert.equal(cells.B4.v, 25); assert.equal(cells.B5.v, 0.06); assert.equal(cells.B6.v, 20); assert.equal(cells.B7.v, 6); assert.equal(cells.B8.v, 0.001);
  assert.equal(cells.E4.f, `COUNT(B${FIRST}:B${LAST})`);
  assert.equal(cells.E11.f, 'IF(AND(N(E8)>0,N(B5)>0),(B6/100*B5)/E8,"")');
  assert.equal(cells.E12.f, 'IF(AND(N(E8)>0,N(B5)>0),(B6/200*B5-ABS(E7))/(E8/2),"")');
});

test('cached values equal the online calculator and Python, and the formulas recompute them', () => {
  const s = sampleStudy();
  const cells = parseSheet(sheetOf(type1XLSX()));
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  const expect = { E4: r.n, E5: r.mean, E6: r.s, E7: r.bias, E8: r.sv, E9: r.t, E10: r.p, E11: r.cg, E12: r.cgk, E13: r.pctRep, E14: r.pctRepBias, E15: r.resPct, E20: r.lower, E21: r.upper };
  for (const [ref, want] of Object.entries(expect)) { assert.ok(cells[ref].f, ref + ' has a formula'); close(cells[ref].v, want, 'cache ' + ref, 1e-13); }
  assert.equal(cells.E16.v, 'Capable'); assert.equal(cells.E17.v, 'Significant'); assert.equal(cells.E18.v, 'OK'); assert.equal(cells.E16.type, 'str');
  close(cells.E11.v, PY.example.want.cg, 'python Cg'); close(cells.E12.v, PY.example.want.cgk, 'python Cgk'); close(cells.E10.v, PY.example.want.p, 'python p', 1e-8);
  assert.equal(s.values.length, 50);
  const V = evaluate(cells);
  for (const [ref, c] of Object.entries(cells)) if (c.f) {
    if (typeof c.v === 'number') close(V(ref), c.v, 'eval ' + ref, 1e-9); else assert.equal(V(ref), c.v, 'eval ' + ref);
  }
});

test('other datasets in the sheet: fewer rows, negative Cgk, other K and L, no resolution', () => {
  for (const [name, d] of Object.entries(PY)) {
    if (name === 'example') continue;
    const cells = parseSheet(sheetXML(studyOf(d)));
    const V = evaluate(cells);
    assert.equal(V('E4'), d.v.length, name + ' n');
    close(V('E11'), d.want.cg, name + ' eval Cg'); close(V('E12'), d.want.cgk, name + ' eval Cgk'); close(V('E10'), d.want.p, name + ' eval p', 1e-8);
    close(cells.E11.v, d.want.cg, name + ' cache Cg');
    if (d.want.pctRepBias == null) { assert.equal(V('E14'), ''); assert.equal(cells.E14.v, ''); assert.equal(V('E16'), 'Not capable'); }
    else close(V('E14'), d.want.pctRepBias, name + ' %Var rep+bias');
    assert.equal(V('E15'), ''); assert.equal(cells.E15.v, ''); assert.equal(V('E18'), '');
    assert.equal(cells['B' + LAST].v, null, name + ' unused rows empty');
    for (const [ref, c] of Object.entries(cells)) if (c.f) {
      if (typeof c.v === 'number') close(V(ref), c.v, `${name} eval ${ref}`); else assert.equal(V(ref), c.v, `${name} eval ${ref}`);
    }
  }
  const one = computeCells({ values: [1], reference: 1, tolerance: 1, K: 20, L: 6 });
  assert.equal(one.E6, ''); assert.equal(one.E11, ''); assert.equal(one.E16, '');
  for (const [ref] of RESULTS) assert.ok(ref in computeCells(sampleStudy()), ref);
});

/* ---------- page ---------- */

test('page: keyword in title/H1/URL, example above the paste box, JSON-LD, analytics, no innerHTML, links, sitemap, llms.txt', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.match(html, /<title>Type 1 Gage Study Calculator/);
  assert.match(html, /<h1>Type 1 Gage Study Calculator<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/type-1-gage-study\/">/);
  assert.match(html, /Excel template/);
  assert.match(html, /href="type-1-gage-study-template\.xlsx" download/);
  assert.ok(html.indexOf('id="ex"') < html.indexOf('id="ref"') && html.indexOf('id="ex"') < html.indexOf('id="data"'), 'example button first');
  assert.match(html, /href="\.\.\/gage-rr-calculator\/"/);
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline handlers');
  assert.ok(!/<script(?![^>]*application\/ld\+json)(?![^>]*\bsrc=)[^>]*>/.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'no inline scripts');
  assert.match(html, /cloudflareinsights/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const graph = ld[0]['@graph'];
  assert.equal(graph.find((g) => g['@type'] === 'WebApplication').offers.price, '0');
  const faq = graph.find((g) => g['@type'] === 'FAQPage').mainEntity;
  assert.equal(faq.length, 6);
  for (const q of faq) assert.ok(html.includes(`<summary>${q.name.replace(/&/g, '&amp;')}</summary>`), 'FAQ visible: ' + q.name);
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  assert.ok(html.includes(`Cg ${r.cg.toFixed(2)}, Cgk ${r.cgk.toFixed(2)}, Capable`), 'example numbers on the page match');
  const kb = Math.round(statSync(new URL('type-1-gage-study-template.xlsx', dir)).size / 1024);
  assert.ok(html.includes(`.xlsx, ${kb} KB`), 'file size on the button ' + kb);
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), 'no HTML sinks in page.js');
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/type-1-gage-study\//);
  assert.match(readFileSync(new URL('llms.txt', site), 'utf8'), /calibration\/type-1-gage-study\//);
  const pages = ['index.html', ...readdirSync(site).filter((d) => d !== 'type-1-gage-study' && statSync(new URL(d, site)).isDirectory()).map((d) => d + '/index.html')];
  for (const p of pages) assert.match(readFileSync(new URL(p, site), 'utf8'), /href="(\.\.\/)?type-1-gage-study\/"/, p);
});
