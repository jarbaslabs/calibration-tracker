import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { analyze, compute, parseData, readSettings, c4, D2, PhiInv, bissell, verdict, fmtPPM, resultsCSV, histogram, EXAMPLE, EXAMPLE_SETTINGS, LIMITS } from '../site/process-capability-calculator/capability.js';

const site = new URL('../site/', import.meta.url);
const dir = new URL('process-capability-calculator/', site);
// Reference numbers from scripts/capability-validate.py (Python 3 + numpy + scipy, run 31/12/2026 with uvx):
// d2 by scipy.integrate.quad, c4 by scipy.special.gammaln, tails by scipy.stats.norm.sf/cdf, Z.bench by norm.isf.
const PY = JSON.parse(readFileSync(new URL('capability-py.json', import.meta.url), 'utf8'));
const close = (a, b, msg, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.max(1e-12, Math.abs(b)), `${msg}: ${a} vs ${b}`);

const IND = [10.2, 9.8, 10.1, 10.4, 9.9, 10.0, 10.3, 9.7, 10.1, 10.2, 10.0, 9.9, 10.5, 10.1, 9.8, 10.0, 10.2, 10.3, 9.9, 10.1];
const ONE = [0.42, 0.38, 0.51, 0.47, 0.40, 0.36, 0.55, 0.44, 0.39, 0.48, 0.41, 0.50, 0.37, 0.45, 0.43, 0.52, 0.46, 0.40, 0.38, 0.49, 0.44, 0.41, 0.47, 0.53, 0.39, 0.42, 0.45, 0.48, 0.36, 0.50, 0.43, 0.46, 0.41, 0.44, 0.40, 0.49, 0.47, 0.38, 0.52, 0.45];
const UNEQ = [[5.01, 5.03, 4.99], [5.02, 5.00], [4.98, 5.01, 5.02, 5.00], [5.04, 5.02, 5.03], [5.00]];

function same(r, py, name) {
  close(r.n, py.n, name + ' n'); close(r.mean, py.mean, name + ' mean'); close(r.s, py.s, name + ' s'); close(r.within.sigma, py.sw, name + ' within sigma', 1e-8);
  for (const [side, got] of [['w', r.within], ['o', r.overall]]) {
    for (const k of ['p', 'k', 'up', 'lo']) {
      if (py[side][k] == null) assert.equal(got[k], null, `${name} ${side}.${k}`); else close(got[k], py[side][k], `${name} ${side}.${k}`, 1e-8);
    }
    close(got.ppm, py[side].ppm, `${name} ${side}.ppm`, 1e-6);
    close(got.zbench, py[side].zbench, `${name} ${side}.zbench`, 1e-8);
  }
  if (py.cpm == null) assert.equal(r.cpm, null); else close(r.cpm, py.cpm, name + ' cpm');
  close(r.cpkCI.lo, py.ci[0], name + ' ci lo', 1e-8); close(r.cpkCI.hi, py.ci[1], name + ' ci hi', 1e-8);
}

test('d2 (2..25) and c4 match scipy', () => {
  PY.d2.forEach((v, i) => close(D2[i + 2], v, 'd2 ' + (i + 2), 1e-9));
  for (const [m, v] of Object.entries(PY.c4)) close(c4(Number(m)), v, 'c4 ' + m, 1e-12);
});

test('example, pooled s / c4 (subgroups of 5, target) matches scipy', () => {
  const r = analyze(EXAMPLE, EXAMPLE_SETTINGS);
  assert.ok(r.ok, r.error); same(r, PY.ex_pooled, 'ex pooled');
  assert.equal(r.subgroupCount, 25); assert.equal(r.within.method, 'pooled');
  assert.equal(verdict(r.within.k).key, 'warn');
});

test('example, Rbar / d2 matches scipy', () => {
  const r = analyze(EXAMPLE, { ...EXAMPLE_SETTINGS, method: 'rbar' });
  assert.ok(r.ok, r.error); same(r, PY.ex_rbar, 'ex rbar'); assert.match(r.within.label, /Rbar \/ d2/);
});

test('individuals (moving range / 1.128), two-sided, n = 20 matches scipy and warns about small n', () => {
  const r = analyze(IND.join('\n'), { lsl: '9', usl: '11' });
  assert.ok(r.ok, r.error); same(r, PY.ind, 'ind'); assert.equal(r.within.method, 'mr');
  assert.ok(r.notes.some((n) => /Only 20 measurements/.test(n)));
});

test('one-sided (USL only): Cp, Pp and Cpl are null, Cpk = Cpu; matches scipy', () => {
  const r = analyze(ONE.join(', '), { usl: '0.70' });
  assert.ok(r.ok, r.error); same(r, PY.one, 'one');
  assert.equal(r.within.k, r.within.up);
  assert.ok(r.notes.some((n) => /One-sided/.test(n)));
});

test('unequal subgroups with pooled s matches scipy; Rbar refuses them', () => {
  const text = UNEQ.map((r) => r.join('\t')).join('\n');
  const r = analyze(text, { lsl: '4.95', usl: '5.06', target: '5.0', subgroups: true, method: 'pooled' });
  assert.ok(r.ok, r.error); same(r, PY.uneq, 'uneq');
  assert.ok(r.notes.some((n) => /single value/.test(n)));
  const b = analyze(text, { lsl: '4.95', usl: '5.06', subgroups: true, method: 'rbar' });
  assert.equal(b.ok, false); assert.match(b.error, /same size/);
});

test('PhiInv inverts tails down to 1e-15 and Bissell formula', () => {
  // scipy.stats.norm.ppf, 31/12/2026
  const want = { 0.1: -1.2815515655446004, 1e-3: -3.090232306167813, 1e-6: -4.753424308822899, 1e-9: -5.9978070150076865, 1e-15: -7.941345326170998 };
  for (const [p, z] of Object.entries(want)) { close(PhiInv(Number(p)), z, 'ppf ' + p, 1e-9); close(PhiInv(1 - Number(p)), -z, 'upper ' + p, Number(p) < 1e-8 ? 1e-3 : 1e-8); }
  assert.equal(PhiInv(0.5), 0);
  close(PhiInv(0.025), -1.959963984540054, 'z 0.025', 1e-12);
  const ci = bissell(1.33, 100); close(ci.se, Math.sqrt(1 / 900 + 1.33 ** 2 / 198), 'se');
  assert.equal(bissell(null, 100), null);
});

test('verdict bands: 1.33 capable, 1.00 marginal, below 1 not capable', () => {
  assert.equal(verdict(1.33).key, 'good'); assert.equal(verdict(1.3299).key, 'warn'); assert.equal(verdict(1).key, 'warn'); assert.equal(verdict(0.99).key, 'bad');
});

test('input errors are clear', () => {
  assert.match(readSettings({}).error, /at least one spec limit/);
  assert.match(readSettings({ lsl: '5', usl: '4' }).error, /USL must be above LSL/);
  assert.match(readSettings({ lsl: '1', usl: '2', target: '3' }).error, /target/);
  assert.match(readSettings({ lsl: 'abc', usl: '2' }).error, /LSL is not a number/);
  assert.match(parseData('').error, /Paste/);
  assert.match(parseData('1\nfoo').error, /not a number/);
  assert.match(parseData('1e309\n2').error, /out of range/);
  assert.equal(parseData('x'.repeat(LIMITS.chars + 1)).ok, false);
  assert.match(analyze('5\n5\n5', { usl: '6' }).error, /identical/);
  assert.match(analyze('1\n2\n3', { usl: '6', subgroups: true }).error, /only one value/);
  assert.match(analyze(Array(LIMITS.values + 1).fill('1').join('\n'), { usl: '2' }).error, /Too many/);
});

test('parser: header, decimal comma, semicolons, subgroup rows', () => {
  assert.deepEqual(parseData('Diameter\n1,5\n2,5').values, [1.5, 2.5]);
  assert.deepEqual(parseData('1,5;2,5\n3,5;4').rows, [[1.5, 2.5], [3.5, 4]]);
  assert.deepEqual(parseData('1, 2, 3').values, [1, 2, 3]);
});

test('CSV: numbers stay numbers, text goes through formulaSafe, one-sided blanks', () => {
  const r = analyze('-1\n-2\n-1.5\n-1.2', { usl: '0' });
  const csv = resultsCSV(r);
  assert.match(csv, /\r\nMean,-1\.425\r\n/);
  assert.match(csv, /\r\nCp,\r\n/);
  assert.ok(!/^[=+@]/m.test(csv));
  for (const line of csv.split('\r\n')) for (const cell of line.split(',')) assert.ok(!/^[=+@]/.test(cell) && !/^-[^\d]/.test(cell), cell);
});

test('histogram puts every value in a bin', () => {
  const h = histogram([1, 2, 3, 4, 5, 5, 5], 0, 6);
  assert.equal(h.counts.reduce((a, b) => a + b, 0), 7);
});

test('fuzz: large random input stays fast and finite', () => {
  const v = Array.from({ length: 10000 }, (_, i) => (Math.sin(i) * 3 + 50).toFixed(4));
  const t0 = Date.now(); const r = analyze(v.join('\n'), { lsl: '40', usl: '60' }); assert.ok(r.ok); assert.ok(Date.now() - t0 < 500);
  assert.equal(fmtPPM(0), '0'); assert.equal(fmtPPM(0.001), '< 0.01'); assert.equal(fmtPPM(12345.6), '12,346');
});

test('page: SEO, schema, analytics placeholder, no HTML sinks, links both ways', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.match(html, /<title>[^<]*Cpk Calculator/);
  assert.match(html, /<h1>[^<]*Cpk Calculator/);
  assert.match(html, /rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/process-capability-calculator\/"/);
  assert.match(html, /"@type": "FAQPage"/); assert.match(html, /"@type": "WebApplication"/);
  assert.match(html, /static\.cloudflareinsights\.com\/beacon\.min\.js/);
  assert.match(html, /href="\.\.\/gage-rr-calculator\/"/);
  const faqLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const faq = faqLd['@graph'].find((g) => g['@type'] === 'FAQPage').mainEntity;
  const summaries = [...html.matchAll(/<details><summary>([^<]+)<\/summary>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  for (const q of faq) assert.ok(summaries.includes(q.name), 'visible FAQ: ' + q.name);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), 'no HTML sinks in page.js');
  for (const id of ['data', 'lsl', 'usl', 'target', 'sub', 'method', 'ex', 'csv', 'out', 'msg']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/process-capability-calculator\//);
  assert.match(readFileSync(new URL('llms.txt', site), 'utf8'), /calibration\/process-capability-calculator\//);
  assert.match(readFileSync(new URL('index.html', site), 'utf8'), /href="process-capability-calculator\/"/);
  assert.match(readFileSync(new URL('type-1-gage-study/index.html', site), 'utf8'), /href="\.\.\/process-capability-calculator\/"/);
  for (const d of readdirSync(site).filter((d) => d !== 'process-capability-calculator' && statSync(new URL(d, site)).isDirectory())) {
    assert.ok(html.includes(`href="../${d}/"`), 'footer links ' + d);
  }
});
