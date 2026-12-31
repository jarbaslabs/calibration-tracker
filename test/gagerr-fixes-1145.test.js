// Fixes from the 31/12 11:30 reviews of /calibration/gage-rr-calculator/ (design BLOCK, cético, segurança).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStudy, analyze, toNum, fmtNum, verdict, EXAMPLE } from '../site/gage-rr-calculator/gagerr.js';

const html = readFileSync(new URL('../site/gage-rr-calculator/index.html', import.meta.url), 'utf8');
const page = readFileSync(new URL('../site/gage-rr-calculator/page.js', import.meta.url), 'utf8');

test('splitRow is linear: 200k quotes after text parse in well under 1 s', () => {
  const text = 'Part,Operator,Measurement\n1,a' + '"'.repeat(200000);
  const t0 = performance.now();
  const r = parseStudy(text);
  const ms = performance.now() - t0;
  assert.equal(r.ok, false);
  assert.ok(ms < 1000, `took ${ms} ms`);
});

test('splitRow quoting still works (quoted names, doubled quotes, spaces before a quote)', () => {
  const txt = 'Part,Operator,Trial,Measurement\n' + ['"P, 1"', '  "P2"'].flatMap((p) => ['"Ana ""A"""', 'Ben'].flatMap((o) => [1, 2].map((t) => `${p},${o},${t},${(Math.random() + 1).toFixed(3)}`))).join('\n');
  const r = parseStudy(txt);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.parts, ['P, 1', 'P2']);
  assert.deepEqual(r.operators, ['Ana "A"', 'Ben']);
});

test('toNum rejects non-finite and huge values', () => {
  assert.ok(Number.isNaN(toNum('1e309', ',')));
  assert.ok(Number.isNaN(toNum('-1e309', ',')));
  assert.ok(Number.isNaN(toNum('1e200', ',')));
  assert.ok(Number.isNaN(toNum('1.1e100', ',')));
  assert.equal(toNum('1e100', ','), 1e100);
  assert.equal(toNum('2,5', ';'), 2.5);
});

const study = (bad) => 'Part,Operator,Trial,Measurement\n' + [1, 2].flatMap((p) => ['A', 'B'].flatMap((o) => [1, 2].map((t) => `${p},${o},${t},${p === 1 && o === 'A' && t === 1 ? bad : (p * 1.1 + t * 0.01 + (o === 'B' ? 0.02 : 0)).toFixed(3)}`))).join('\n');

test('1e309 and 1e200 give a clear error, never a verdict', () => {
  for (const bad of ['1e309', '1e200']) {
    const r = analyze(study(bad));
    assert.equal(r.ok, false, bad);
    assert.match(r.error, /not a number/);
  }
});

test('non-finite components fail clearly (tiny tolerance overflows %Tolerance)', () => {
  const r = analyze(study('1.101'), { tolerance: '1e-320' });
  assert.equal(r.ok, false);
  assert.match(r.error, /too large/);
  assert.ok(!/acceptable/i.test(r.error));
  assert.equal(analyze(study('1.101'), { tolerance: '0.5' }).ok, true);
});

test('fmtNum: fixed notation for small numbers, not 9.292e-5', () => {
  assert.equal(fmtNum(9.292e-5), '0.00009292');
  assert.equal(fmtNum(3.687207977e-5), '0.00003687');
  assert.equal(fmtNum(0.0005605), '0.0005605');
  assert.equal(fmtNum(0.0082744), '0.0082744');
  assert.equal(fmtNum(0), '0');
  assert.equal(fmtNum(null), '');
  assert.equal(fmtNum(Infinity), '∞');
  assert.equal(fmtNum(1.5e-10), '1.500e-10');
  assert.ok(!/e/.test(fmtNum(-4.2e-6)));
});

test('verdict starts with a word label', () => {
  assert.equal(verdict(5, 6).label, 'Acceptable');
  assert.equal(verdict(20, 6).label, 'Marginal (10-30%)');
  assert.equal(verdict(40, 2).label, 'Unacceptable');
  const r = analyze(EXAMPLE, { tolerance: '0.5' });
  assert.equal(r.ok, true);
  assert.ok(['Acceptable', 'Marginal (10-30%)', 'Unacceptable'].includes(r.verdict.label));
  assert.match(page, /res\.verdict\.label/);
});

test('page: result revealed and focused, reduced motion respected, short live summary', () => {
  assert.match(html, /<div id="out"><\/div>/);
  assert.match(page, /scrollIntoView/);
  assert.match(page, /prefers-reduced-motion: reduce/);
  assert.match(page, /tabIndex = -1/);
  assert.match(page, /focus\(\{ preventScroll: true \}\)/);
  assert.match(html, /<p id="msg" class="msg" aria-live="polite">/);
});

test('page: empty cells show a dash and are hidden in card mode', () => {
  assert.match(page, /c === '' \? '–' : c/);
  assert.match(html, /table\.grr td:empty \{ display: none; \}/);
});

test('page: charts at real width with 13 px text and short labels when narrow', () => {
  assert.match(page, /Math\.max\(300, Math\.min\(640, \$\('out'\)\.clientWidth/);
  assert.match(page, /narrow = W < 420, L = narrow \? 118 : 170/);
  assert.match(html, /\.chart \{[^}]*width: 100%; max-width: 640px/);
  assert.match(html, /\.chart text \{ font: 13px/);
});

test('page: layouts hint in <details> below the buttons, textarea rows=6', () => {
  assert.match(html, /<textarea id="data" rows="6"/);
  const btns = html.indexOf('<div class="btns">'), det = html.indexOf('<details class="layouts">'), hint = html.indexOf('id="data-hint"');
  assert.ok(btns > 0 && det > btns && hint > det);
});

test('page: out-of-control bars outlined + marker + listed', () => {
  assert.match(page, /'stroke-width': 2/);
  assert.match(page, /'▲'/);
  assert.match(page, /outOfControl\.slice\(0, 12\)\.map/);
});

test('page: example tolerance is cleared on paste and the tolerance used is always shown', () => {
  assert.match(page, /exampleTol && \$\('data'\)\.value !== EXAMPLE && \$\('tol'\)\.value === '0\.5'/);
  assert.match(page, /Using tolerance = \$\{num\(res\.tolerance\)\}/);
});
