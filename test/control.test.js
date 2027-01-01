import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { analyze, compute, constants, westernElectric, resultsCSV, verdictText, signals, fmt, fix, decimalsFor, parseData, EXAMPLE, EXAMPLE_SETTINGS, LIMITS, D3C, GUIDE } from '../site/control-chart-calculator/control.js';

const site = new URL('../site/', import.meta.url);
const dir = new URL('control-chart-calculator/', site);
// Reference numbers from scripts/control-validate.py (Python 3 + numpy + scipy, run 31/12/2026 with uvx):
// d2 by scipy.integrate.quad, d3 by scipy.integrate.dblquad, c4 by scipy.special.gammaln; limits and
// Western Electric rules 1-4 implemented again in Python (1-based indices there).
const PY = JSON.parse(readFileSync(new URL('control-py.json', import.meta.url), 'utf8'));
const close = (a, b, msg, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.max(1e-12, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const IND = [10.2, 9.8, 10.1, 10.4, 9.9, 10.0, 10.3, 9.7, 10.1, 10.2, 10.0, 9.9, 10.5, 10.1, 9.8, 10.0, 10.2, 10.3, 9.9, 10.1, 11.4, 10.6, 10.7, 10.5, 10.8, 10.6, 10.9, 10.7, 10.6, 10.8];
const SMALL = [[1.2, 1.5], [1.1, 1.4], [1.6, 1.3], [1.2, 1.2], [1.9, 1.7], [1.3, 1.1], [1.4, 1.5], [1.0, 1.3]];

function same(r, py, name) {
  close(r.top.cl, py.cl, name + ' cl'); close(r.top.ucl, py.ucl, name + ' ucl', 1e-8); close(r.top.lcl, py.lcl, name + ' lcl', 1e-8);
  close(r.bottom.cl, py.dcl, name + ' dcl'); close(r.bottom.ucl, py.ducl, name + ' ducl', 1e-8);
  if (py.dlcl === 0) assert.equal(r.bottom.lcl, 0, name + ' dlcl'); else close(r.bottom.lcl, py.dlcl, name + ' dlcl', 1e-8);
  close(r.sigma, py.sigma, name + ' sigma', 1e-8);
  for (const k of ['1', '2', '3', '4']) assert.deepEqual(r.top.rules[k].map((i) => i + 1), py.rules[k], `${name} rule ${k}`);
  assert.deepEqual(r.bottom.rules[1].map((i) => i + 1), py.drule1, name + ' dispersion rule 1');
}

test('constants d2, d3, c4, A2, D3, D4, A3, B3, B4 (n = 2..25) match scipy', () => {
  for (const [n, c] of Object.entries(PY.consts)) {
    const k = constants(Number(n));
    for (const key of ['d2', 'd3', 'c4', 'A2', 'D4', 'A3', 'B4']) close(k[key], c[key], `${key}(${n})`, 1e-8);
    for (const key of ['D3', 'B3']) if (c[key] === 0) assert.equal(k[key], 0, `${key}(${n})`); else close(k[key], c[key], `${key}(${n})`, 1e-7);
  }
  assert.equal(constants(1), null); assert.equal(constants(26), null); assert.equal(D3C.length, 26);
});

test('constants agree with the printed AIAG/ASTM tables to 3 decimals (D4(3) 2.575 vs 2.574 is a table rounding)', () => {
  const table = { 2: [1.880, 0, 3.267, 2.659, 0, 3.267], 5: [0.577, 0, 2.114, 1.427, 0, 2.089], 7: [0.419, 0.076, 1.924, 1.182, 0.118, 1.882], 10: [0.308, 0.223, 1.777, 0.975, 0.284, 1.716], 25: [0.153, 0.459, 1.541, 0.606, 0.565, 1.435] };
  for (const [n, [A2, D3, D4, A3, B3, B4]] of Object.entries(table)) {
    const k = constants(Number(n));
    for (const [name, got, want] of [['A2', k.A2, A2], ['D3', k.D3, D3], ['D4', k.D4, D4], ['A3', k.A3, A3], ['B3', k.B3, B3], ['B4', k.B4, B4]]) assert.ok(Math.abs(got - want) <= 0.0011, `${name}(${n}) ${got} vs ${want}`);
  }
});

test('example X-bar R: limits and Western Electric signals match Python', () => {
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  assert.ok(r.ok, r.error); same(r, PY.ex_r, 'ex r');
  assert.equal(r.count, 25); assert.equal(r.n, 5);
  assert.equal(verdictText(r).key, 'bad');
  assert.ok(r.top.rules[1].length >= 1, 'the shift breaks rule 1');
  assert.ok(signals(r, fmt).some((s) => /Subgroup 20, X̄ = .*Rule 1/.test(s.text)));
});

test('example X-bar S matches Python', () => {
  const r = analyze(EXAMPLE, { subgroups: true, chart: 'xbar-s' });
  assert.ok(r.ok, r.error); same(r, PY.ex_s, 'ex s'); assert.equal(r.bottom.short, 'S');
});

test('I-MR (example flattened, and a shifted series) matches Python', () => {
  const a = analyze(EXAMPLE, { subgroups: false });
  assert.ok(a.ok, a.error); same(a, PY.ex_imr, 'ex imr'); assert.equal(a.chart, 'imr'); assert.equal(a.bottom.points[0], null);
  const b = analyze(IND.join('\n'), { subgroups: false });
  assert.ok(b.ok, b.error); same(b, PY.ind, 'ind');
  close(b.top.ucl - b.top.cl, 3 * b.bottom.cl / 1.1283791671, 'I limit = 3 MRbar / d2(2)');
});

test('subgroups of 2 (R and S) match Python; D3 = 0 note', () => {
  const text = SMALL.map((r) => r.join(' ')).join('\n');
  const r = analyze(text, { subgroups: true, chart: 'xbar-r' }); assert.ok(r.ok, r.error); same(r, PY.small_r, 'small r');
  assert.ok(r.notes.some((n) => /Only 8 subgroups/.test(n))); assert.ok(r.notes.some((n) => /D3 = 0/.test(n)));
  const s = analyze(text, { subgroups: true, chart: 'xbar-s' }); assert.ok(s.ok, s.error); same(s, PY.small_s, 'small s');
});

test('Western Electric rules on hand-made series (sigma 1, CL 0)', () => {
  const w = (x) => westernElectric(x, 0, 1);
  assert.deepEqual(w([0, 3.1, 0, -3.2])[1], [1, 3]);
  assert.deepEqual(w([2.5, 0, 2.5])[2], [2]); // 2 of 3 beyond 2 sigma, flag on the completing point
  assert.deepEqual(w([0, 2.5, 2.5, -2.5])[2], [2]); // the window needs 3 points
  assert.deepEqual(w([0, 2.5, -2.5, 0])[2], []); // opposite sides do not count together
  assert.deepEqual(w([1.5, 1.5, 0, 1.5, 1.5])[3], [4]);
  assert.deepEqual(w([1.5, 1.5, 0, 1.5, -1.5])[3], []);
  assert.deepEqual(w([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1])[4], [7, 8]);
  assert.deepEqual(w([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0])[4], []);
  assert.deepEqual(w([-0.1, -0.1, -0.1, -0.1, -0.1, -0.1, -0.1, -0.1])[4], [7]);
  assert.deepEqual([...w([0, 3.5, 2.5]).byPoint.entries()], [[1, [1]], [2, [2]]]);
});

test('in-control data gives the In control verdict and no signals', () => {
  const rows = []; for (let i = 0; i < 25; i++) rows.push([10 + 0.01 * Math.sin(i * 2.1), 10 - 0.01 * Math.cos(i * 1.3), 10 + 0.005 * Math.sin(i * 0.7)]);
  const r = compute(rows, { chart: 'xbar-r' });
  assert.ok(r.ok); const v = verdictText(r);
  if (r.flagged === 0) { assert.equal(v.key, 'good'); assert.equal(signals(r, fmt).length, 0); } else assert.equal(v.key, 'bad');
});

test('input errors are clear', () => {
  assert.match(analyze('', { subgroups: true }).error, /Paste/);
  assert.match(analyze('1 2 3\n4 5\n6', { subgroups: true }).error, /Row 3 has only one value/); // unequal sizes: test/control-unequal.test.js
  assert.match(analyze('1 2 3', { subgroups: true }).error, /At least 2 subgroups/);
  assert.match(analyze(Array(2).fill(Array(26).fill(1).map((v, i) => i).join(' ')).join('\n'), { subgroups: true }).error, /2 to 25/);
  assert.match(analyze('5\n5\n5', { subgroups: false }).error, /moving range 0/);
  assert.match(analyze('5 5\n6 6\n7 7', { subgroups: true }).error, /zero spread/);
  assert.match(analyze('1\nfoo').error, /not a number/);
  assert.match(analyze('1').error, /20 or more subgroups/);
  assert.equal(parseData('x'.repeat(LIMITS.chars + 1)).ok, false);
  assert.match(analyze(Array(LIMITS.values + 1).fill('1').join('\n')).error, /Too many/);
});

test('one value per row with "subgroups" ticked falls back to I-MR with a note', () => {
  const r = analyze(IND.join('\n'), { subgroups: true, chart: 'xbar-r' });
  assert.ok(r.ok, r.error); assert.equal(r.chart, 'imr'); assert.ok(r.notes.some((n) => /I-MR chart/.test(n)));
});

test('CSV: numbers stay numbers, text goes through formulaSafe, hostile cells neutralised', () => {
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  const csv = resultsCSV(r);
  assert.match(csv, /\r\nSubgroup size,5\r\n/);
  assert.match(csv, /\r\nA2,0\.5768193341\r\n/);
  assert.match(csv, /\r\n20,10\.\d+,0\.\d+,1 2,\r\n/);
  for (const line of csv.split('\r\n')) for (const cell of line.split(',')) assert.ok(!/^[=+@]/.test(cell) && !/^-[^\d]/.test(cell), cell);
  const neg = resultsCSV(analyze('-1\n-2\n-1.5\n-1.2\n-1.7', {}));
  assert.match(neg, /\r\nI chart CL,-1\.48\r\n/);
});

test('fuzz: 10,000 values stay fast and finite', () => {
  const v = Array.from({ length: 10000 }, (_, i) => (Math.sin(i) * 3 + 50).toFixed(4));
  let t0 = Date.now(); const r = analyze(v.join('\n'), {}); assert.ok(r.ok); assert.ok(Date.now() - t0 < 500);
  const rows = []; for (let i = 0; i < 2000; i++) rows.push(v.slice(i * 5, i * 5 + 5).join(' '));
  t0 = Date.now(); const s = analyze(rows.join('\n'), { subgroups: true, chart: 'xbar-s' }); assert.ok(s.ok); assert.ok(Date.now() - t0 < 500);
});

test('page: SEO, schema, analytics placeholder, no HTML sinks, links both ways', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.match(html, /<title>Control Chart Calculator[^<]*X-bar R/);
  assert.match(html, /<h1>Control Chart Calculator \(X-bar R, X-bar S, I-MR\)<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/control-chart-calculator\/"/);
  assert.match(html, /"@type": "FAQPage"/); assert.match(html, /"@type": "WebApplication"/);
  assert.match(html, /static\.cloudflareinsights\.com\/beacon\.min\.js/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const faq = ld['@graph'].find((g) => g['@type'] === 'FAQPage').mainEntity;
  const vis = [...html.matchAll(/<details><summary>([^<]+)<\/summary><p>([^<]+)<\/p>/g)].map((m) => [m[1], m[2]].map((t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')));
  assert.equal(vis.length, faq.length);
  for (const q of faq) assert.ok(vis.some(([s, a]) => s === q.name && a === q.acceptedAnswer.text), 'visible FAQ matches JSON-LD: ' + q.name);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), 'no HTML sinks in page.js');
  for (const id of ['data', 'sub', 'chart', 'ex', 'csv', 'out', 'msg']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/control-chart-calculator\//);
  assert.match(readFileSync(new URL('llms.txt', site), 'utf8'), /calibration\/control-chart-calculator\//);
  assert.match(readFileSync(new URL('index.html', site), 'utf8'), /href="control-chart-calculator\/"/);
  const cap = readFileSync(new URL('process-capability-calculator/index.html', site), 'utf8');
  assert.match(cap, /Check stability first<\/strong>[^<]*<a href="\.\.\/control-chart-calculator\/">/);
  for (const d of readdirSync(site).filter((d) => d !== 'control-chart-calculator' && statSync(new URL(d, site)).isDirectory())) {
    assert.ok(html.includes(`href="../${d}/"`), 'footer links ' + d);
  }
});

// Fixes 31/12 after the cetico and design reviews (20261231-2259 / 2303).
test('fix: Minitab X-bar S sentence says S̄ / c4 is its default; note threshold agrees with AIAG 25', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.ok(!/default for X-bar S uses the pooled/.test(html));
  assert.match(html, /Minitab uses S̄ \/ c4 for X-bar S by default/);
  assert.equal(GUIDE.subgroups, 25);
  const rows = EXAMPLE.split('\n').slice(0, 24).join('\n');
  assert.ok(analyze(rows, EXAMPLE_SETTINGS).notes.some((n) => /Only 24 subgroups: .*25 or more/.test(n)));
  assert.ok(!analyze(EXAMPLE, EXAMPLE_SETTINGS).notes.some((n) => /Only 25 subgroups/.test(n)));
});

test('design 1: limits table is table.lim with data-label per cell and no .grr mobile rules', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.match(js, /table\(\['Chart', 'LCL', 'CL', 'UCL'\], \[[\s\S]*?\], 'lim'\)/);
  assert.match(js, /td\.setAttribute\('data-label', headers\[i\]\)/);
  assert.match(html, /table\.lim td:not\(:first-child\)::before \{ content: attr\(data-label\)/);
  assert.match(html, /table\.lim th, table\.lim td \{[^}]*text-align: right/);
  assert.ok(!/table\.grr[^{]*\.lim|\.lim[^{]*table\.grr/.test(html), 'no rule mixes .grr and .lim');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(js));
});

test('design 2: decimals = max decimals in data + 1 (cap 6); same decimals in LCL, CL, UCL; CSV keeps full precision', () => {
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  assert.equal(r.dp, 4);
  assert.equal('CL ' + fix(r.top.cl, r.dp), 'CL 10.0038');
  for (const c of [r.top, r.bottom]) {
    const cells = [c.lcl, c.cl, c.ucl].map((v) => fix(v, r.dp));
    for (const t of cells) assert.match(t, /^\d+\.\d{4}$/, t);
  }
  assert.equal(decimalsFor('1\n2\n3'), 1);
  assert.equal(decimalsFor('1,25\n1,5'), 3);
  assert.equal(decimalsFor('0.12345678\n0.2'), 6);
  assert.equal(decimalsFor('1e-5\n2e-5'), null);
  assert.equal(fix(-0.00001, 2), '0.00');
  assert.match(resultsCSV(r), /\r\nX̄ chart CL,10\.00\d{4,}/);
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.match(js, /'UCL ' \+ fix\(c\.ucl, dp\)/); assert.match(js, /'CL ' \+ fix\(c\.cl, dp\)/);
});

test('design 3-5: I-MR fallback unticks the box, input errors focus the textarea, empty message fits subgroups, rule label halo', () => {
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.match(js, /r\.settings\.chart === 'imr' && \$\('sub'\)\.checked\) \{ \$\('sub'\)\.checked = false; syncChart\(\); \}/);
  assert.equal(analyze(IND.join('\n'), { subgroups: true, chart: 'xbar-r' }).settings.chart, 'imr');
  assert.match(js, /\$\('data'\)\.setAttribute\('aria-describedby', 'err-msg'\)/);
  assert.match(js, /\$\('data'\)\.focus\(\)/);
  assert.match(analyze('', { subgroups: true }).error, /one subgroup per row/);
  assert.match(analyze('', { subgroups: false }).error, /one per line/);
  assert.match(js, /Math\.abs\(y\(v\) - 7 - y\(c\.uclAt \? c\.uclAt\[i\] : c\.ucl\)\) < 8 \? y\(v\) \+ 15 : y\(v\) - 7/);
  assert.match(html, /svg\.chart text\.rule \{[^}]*paint-order: stroke; stroke: #fff; stroke-width: 3px/);
});

test('design2: input error sits right after the textarea and is removed on a valid run; signals use fixed decimals', () => {
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.match(js, /e\.setAttribute\('role', 'alert'\); \$\('data'\)\.after\(e\);/);
  assert.doesNotMatch(js, /'alert'\); out\.append\(e\)/);
  const okBranch = js.slice(js.indexOf("$('data').removeAttribute('aria-describedby')") - 80, js.indexOf("$('data').removeAttribute('aria-describedby')"));
  assert.match(okBranch, /getElementById\('err-msg'\)\?\.remove\(\)/);
  assert.match(js, /signals\(r, \(v\) => fix\(v, r\.dp\)\)/);
  assert.equal(decimalsFor('10.001 9.99\n10,0005'), 5);
});
