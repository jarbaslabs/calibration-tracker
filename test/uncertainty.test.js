import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze, readRow, typeA, kFor, P95, resultsCSV, round2, cleanText, fmtPct, EXAMPLE_ROWS, EXAMPLE_SETTINGS, LIMITS } from '../site/measurement-uncertainty-calculator/uncertainty.js';

const dir = new URL('../site/measurement-uncertainty-calculator/', import.meta.url);
const site = new URL('../site/', import.meta.url);
const close = (a, b, msg, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

// Reference values from Python 3 + scipy 1.x, 31/12/2026:
//   p = norm.cdf(2) - norm.cdf(-2); t.ppf((1 + p) / 2, df)
const SCIPY_K = { 1: 13.967730199244548, 2: 4.526536687430166, 3: 3.306822175005651, 4: 2.869309414628827, 5: 2.6486494307027026,
  6: 2.5165240556531296, 8: 2.366415784041984, 10: 2.2836782024779296, 12: 2.2313480940240513, 15: 2.1811626350751743,
  20: 2.1330254804541866, 30: 2.0868443273103687, 50: 2.051248172881657, 100: 2.0253091279034594, 1000: 2.00250306536122 };

test('coverage probability of k = 2 is 95.45%', () => close(P95, 0.9544997361036416, 'P95', 1e-13));

test('k from Student t at 95.45% matches scipy t.ppf (and GUM Table G.2)', () => {
  for (const [df, k] of Object.entries(SCIPY_K)) close(kFor(Number(df)), k, `k(${df})`, 1e-9);
  assert.equal(kFor(Infinity), 2);
  close(kFor(24.1), kFor(24), 'truncated down'); assert.ok(kFor(24.9) === kFor(24));
  close(kFor(10.7355), SCIPY_K[10], 'nu 10.7 -> 10');
  assert.ok(Number.isNaN(kFor(0.5)));
});

test('example budget matches an independent scipy computation', () => {
  // scipy: uc 0.0005372770855589011, nu 24.10119754628987, k 2.1096960195183114, U 0.0011334913287820128, % 61.1085/0.3118/28.8684/9.7113
  const r = analyze(EXAMPLE_ROWS, EXAMPLE_SETTINGS);
  assert.ok(r.ok, r.error);
  close(r.uc, 0.0005372770855589011, 'uc'); close(r.nuEff, 24.10119754628987, 'nu'); close(r.k, 2.1096960195183114, 'k'); close(r.U, 0.0011334913287820128, 'U');
  [61.10854503464203, 0.3117782909930716, 28.868360277136258, 9.71131639722864].forEach((p, i) => close(r.sources[i].pct, p, 'pct ' + i));
  assert.equal(r.reported, 0.0011);
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.ok(html.includes('gives uc = 0.000537 mm, 24.1 effective degrees of freedom, k = 2.11 and U = 0.0011 mm (repeatability is 61% of the variance)'), 'example text matches');
});

test('mixed budget: triangular, U-shaped, negative c, two Type A sources (vs scipy)', () => {
  // scipy: uc 1.0242883708539636, nu 10.73553993281318, k 2.2836782024779296 (df 10), U 2.3391450255708266
  const rows = [
    { type: 'A', value: '0.8', dof: '4' },
    { type: 'B', value: '0.5', dist: 'tri', c: '2' },
    { type: 'B', value: '1.2', dist: 'u', c: '-0.5' },
    { type: 'B', value: '0.3', dist: 'normal', divisor: '2' },
    { type: 'A', value: '0.2', dof: '12' },
  ];
  const r = analyze(rows, {});
  close(r.uc, 1.0242883708539636, 'uc'); close(r.nuEff, 10.73553993281318, 'nu'); close(r.k, 2.2836782024779296, 'k'); close(r.U, 2.3391450255708266, 'U');
  [61.000794281175516, 15.885623510722795, 17.15647339158061, 2.144559173947577, 3.8125496425734697].forEach((p, i) => close(r.sources[i].pct, p, 'pct ' + i));
  close(r.sources[1].divisor, Math.sqrt(6), 'tri divisor'); close(r.sources[2].divisor, Math.sqrt(2), 'U divisor');
  const f = analyze(rows, { kMode: 'fixed', k: '2' });
  assert.equal(f.k, 2); close(f.U, 2 * 1.0242883708539636, 'U fixed');
  assert.ok(f.notes.some((n) => /covers less than 95%/.test(n)));
});

test('only Type B -> infinite dof, k = 2; single Type A with 3 dof -> k 3.3068', () => {
  const b = analyze([{ type: 'B', value: '0.5', dist: 'rect' }], {});
  assert.equal(b.nuEff, Infinity); assert.equal(b.k, 2); close(b.uc, 0.5 / Math.sqrt(3), 'uc rect');
  const a = analyze([{ type: 'A', value: '2', dof: '3' }], {});
  close(a.k, 3.306822175005651, 'k 3'); close(a.U, 6.613644350011302, 'U');
});

test('Type A from readings: mean, s, s/sqrt(n), n-1 (vs Python statistics)', () => {
  const a = typeA('10.02\n10.05\n9.98\n10.01\n10.04\n9.99');
  close(a.mean, 10.015, 'mean'); close(a.s, 0.027386127875258175, 's'); close(a.sMean, 0.011180339887498896, 's/sqrt n');
  assert.equal(a.dof, 5); assert.equal(a.u, a.sMean);
  assert.equal(typeA('10.02\n10.05', 'single').u, typeA('10.02\n10.05').s);
  const comma = typeA('10,02\n10,05\n9,98');
  close(comma.mean, 10.016666666666667, 'decimal comma');
  assert.equal(typeA('').ok, false); assert.equal(typeA('5').ok, false); assert.equal(typeA('abc\n1\nx').ok, false);
});

test('defaults: blank divisor -> distribution, blank c -> 1, blank dof -> infinite; empty rows skipped', () => {
  const r = readRow({ type: 'B', value: '1', dist: 'rect' });
  close(r.divisor, Math.sqrt(3), 'rect'); assert.equal(r.c, 1); assert.equal(r.dof, Infinity);
  assert.equal(readRow({ type: 'A', value: '1' }).divisor, 1);
  const x = analyze([{ type: 'B', dist: 'rect' }, { type: 'B', value: '1', dist: 'normal' }, { type: 'A' }], {});
  assert.equal(x.sources.length, 1); close(x.uc, 0.5, 'normal default divisor 2');
});

test('errors say what to do and name the row', () => {
  const e = (rows, s = {}) => analyze(rows, s).error;
  assert.match(e([]), /Add at least one source/);
  assert.match(e([{ name: 'Block', value: '' }]), /Row 1 \(Block\): type the value/);
  assert.match(e([{ value: '1' }, { value: 'x' }]), /Row 2 .*not a number/);
  assert.match(e([{ value: '-1' }]), /sensitivity coefficient/);
  assert.match(e([{ value: '1', divisor: '0' }]), /divisor must be/);
  assert.match(e([{ value: '1', dof: '0' }]), /1 or more/);
  assert.match(e([{ value: '1', c: 'a' }]), /sensitivity coefficient is not a number/);
  assert.match(e([{ value: '1' }], { kMode: 'fixed', k: '50' }), /between 0.5 and 10/);
  assert.match(e([{ value: '0' }]), /Every contribution is 0/);
  assert.match(e(Array.from({ length: LIMITS.rows + 1 }, () => ({ value: '1' }))), /limit is 50/);
});

test('extreme magnitudes stay finite (scale-free sums)', () => {
  const big = analyze([{ value: '1e100', c: '1' }, { value: '1e100', dof: '5', type: 'A' }], {});
  assert.ok(big.ok && Number.isFinite(big.uc) && Number.isFinite(big.nuEff));
  const tiny = analyze([{ value: '1e-100', type: 'A', dof: '4' }, { value: '1e-100', type: 'A', dof: '4' }], {});
  close(tiny.nuEff, 8, 'nu tiny'); close(tiny.uc / 1e-100, Math.SQRT2, 'uc tiny');
});

test('names and units: controls, bidi and zero-width removed; CSV formula-safe, numbers stay numbers', () => {
  assert.equal(cleanText('‮Block​\u0007﻿', 60), 'Block');
  const r = analyze([{ name: '=HYPERLINK("x")', value: '0.5', dist: 'rect' }, { name: '@SUM(1;2)', value: '1', type: 'A', dof: '9' }], { units: '‮mm‎' });
  assert.equal(r.units, 'mm');
  const csv = resultsCSV(r);
  assert.ok(!/(^|[,\r\n])"?[=+\-@](?!\d)/.test(csv), 'no formula start');
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  assert.match(csv, /Degrees of freedom/); assert.match(csv, /,infinite,/);
  assert.match(resultsCSV(r, ';'), /"'@SUM\(1;2\)"/);
  assert.equal([...cleanText('x'.repeat(100), LIMITS.nameChars)].length, 60);
});

test('format helpers', () => {
  assert.equal(round2(0.0011334913), 0.0011); assert.equal(round2(2.339), 2.3); assert.equal(fmtPct(61.1085), '61.1%'); assert.equal(fmtPct(0.001), '< 0.01%');
});

test('page: keyword in title/H1/URL, JSON-LD, 6 FAQ visible, analytics, no HTML sinks, links, sitemap, llms.txt', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.match(html, /<title>Measurement Uncertainty Calculator \(Uncertainty Budget, GUM\)/);
  assert.match(html, /<h1>Measurement Uncertainty Calculator \(Uncertainty Budget\)<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/measurement-uncertainty-calculator\/">/);
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline handlers');
  assert.ok(!/\sstyle=/i.test(html), 'no style attributes');
  assert.ok(!/<script(?![^>]*application\/ld\+json)(?![^>]*\bsrc=)[^>]*>/.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'no inline scripts');
  assert.match(html, /cloudflareinsights/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const graph = ld[0]['@graph'];
  assert.equal(graph.find((g) => g['@type'] === 'WebApplication').offers.price, '0');
  const faq = graph.find((g) => g['@type'] === 'FAQPage').mainEntity;
  assert.equal(faq.length, 6);
  for (const q of faq) {
    assert.ok(html.includes(`<summary>${q.name.replace(/&/g, '&amp;')}</summary>`), 'FAQ visible: ' + q.name);
    assert.ok(html.includes(`<p>${q.acceptedAnswer.text.replace(/&/g, '&amp;')}</p>`), 'FAQ answer same: ' + q.name);
  }
  const faqText = JSON.stringify(faq);
  for (const s of ['JCGM 100:2008', '7.6', '√3', '√6', '√2', 'Welch-Satterthwaite']) assert.ok(faqText.includes(s), 'FAQ mentions ' + s);
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|setAttribute\('style'/.test(js), 'no HTML sinks in page.js');
  for (const id of ['rows', 'add', 'readings', 'reportAs', 'addA', 'msgA', 'kMode', 'k', 'units', 'ex', 'csv', 'out', 'msg']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.includes('href="../tur-calculator/"'));
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/measurement-uncertainty-calculator\//);
  assert.match(readFileSync(new URL('llms.txt', site), 'utf8'), /calibration\/measurement-uncertainty-calculator\//);
  assert.match(readFileSync(new URL('index.html', site), 'utf8'), /href="measurement-uncertainty-calculator\/"/);
  assert.match(readFileSync(new URL('tur-calculator/index.html', site), 'utf8'), /href="\.\.\/measurement-uncertainty-calculator\/"/);
});

test('security 31/12: hostile names/units never start a live cell, even after ; , tab or CR inside the text', () => {
  const names = ['+1+1', '-1+cmd', '\t=1', '\r=1', 'x;=1', 'x,=1', '‮=evil', '​=1', '＝1'];
  const r = analyze(names.map((name) => ({ name, value: '1', dist: 'rect' })), { units: '=1+1' });
  assert.equal(r.ok, true);
  const csv = resultsCSV(r, ',');
  for (const line of csv.split('\r\n')) for (const cell of line.split(/[,;]/)) assert.ok(!/^"?[=+\-@＝]/.test(cell) || /^"?-?\d/.test(cell), `live cell: ${cell}`);
  assert.ok(!/[‮​\t]/.test(csv));
});
