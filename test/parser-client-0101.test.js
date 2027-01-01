// New-customer report 2027-01-01 14:19 (rodadas/20270101-1419-calibracao-cliente.md): WRONG 1-3, BLOCKING 1, MINOR 1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseData, analyze as cpk } from '../site/process-capability-calculator/capability.js';
import { analyze as chart } from '../site/control-chart-calculator/control.js';
import { readInputs, unitTail } from '../site/tur-calculator/tur.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('WRONG 1: decimal comma per value, a whole "10" does not split the others', () => {
  const r = cpk('10,012\n10,008\n10\n10,011\n10,009', { lsl: '9.95', usl: '10.05' });
  assert.equal(r.n, 5);
  assert.deepEqual(r.values, [10.012, 10.008, 10, 10.011, 10.009]);
  assert.ok(!r.notes.some((n) => /far outside/.test(n)));
  const c = chart('10,012\n10,008\n10\n10,011\n10,009', { subgroups: false });
  assert.equal(c.count, 5);
});

test('WRONG 1: space-separated rows with decimal commas give 3 values near 10.01', () => {
  const p = parseData('10,012 10,008 10,015');
  assert.deepEqual(p.rows, [[10.012, 10.008, 10.015]]);
  for (const v of p.values) near(v, 10.01, 0.01);
});

test('WRONG 1: "1,234"-style values get an explicit thousands-vs-decimal note and the far-outside sanity note', () => {
  const r = cpk('1,234\n1,240\n1,236\n1,238', { lsl: '1200', usl: '1300' });
  assert.ok(r.notes.some((n) => /Read "1,234" as 1\.234.*thousands/.test(n)));
  assert.ok(r.notes.some((n) => /far outside the specification limits: check the units or the separators/.test(n)));
});

test('WRONG 1: ragged comma split of a one-value-per-line paste stops and asks', () => {
  const p = parseData('10,012\n10,1,2\n10,011');
  assert.equal(p.ok, false);
  assert.match(p.error, /We read 7 values from 3 lines\. Are the commas decimal separators/);
});

test('comma CSV with dot decimals still splits on commas', () => {
  assert.deepEqual(parseData('10.01,10.02,10.03\n10.02,10.00,10.01').rows, [[10.01, 10.02, 10.03], [10.02, 10, 10.01]]);
  assert.deepEqual(parseData('10, 11, 12').rows, [[10, 11, 12]]);
});

const SG = '1\t10.01\t10.02\t10.00\n2\t10.03\t10.01\t10.02\n3\t10.02\t10.00\t10.01\n4\t10.02\t10.01\t10.00';
test('WRONG 2: a first column of subgroup numbers is ignored, with a note (control chart and Cpk)', () => {
  const r = chart(SG, { subgroups: true });
  assert.equal(r.n, 3); assert.equal(r.count, 4);
  near(r.top.cl, 10.0125, 1e-9);
  assert.ok(r.notes.includes('Ignored the first column (subgroup numbers).'));
  const c = cpk(SG, { lsl: '9.95', usl: '10.05', subgroups: true });
  assert.equal(c.n, 12);
  assert.ok(c.notes.includes('Ignored the first column (subgroup numbers).'));
  // whole-number data is not touched
  assert.deepEqual(parseData('1 5 6\n2 7 8\n3 6 5').rows, [[1, 5, 6], [2, 7, 8], [3, 6, 5]]);
});

test('BLOCKING 1: line 1 is a header when any token is not a number', () => {
  assert.deepEqual(parseData('Subgroup\tx1\tx2\tx3\n1\t10.01\t10.02\t10.00\n2\t10.03\t10.01\t10.02').rows, [[10.01, 10.02, 10], [10.03, 10.01, 10.02]]);
  assert.deepEqual(parseData('Reading 1\tReading 2\n10.01\t10.02\n10.03\t10.00').rows, [[10.01, 10.02], [10.03, 10]]);
  assert.deepEqual(parseData('Diameter 1\n10.01\n10.02').values, [10.01, 10.02]);
  assert.match(parseData('10.01\nabc\n10.02').error, /"abc" is not a number/);
});

test('WRONG 3: no AQL link inside the Cpk control chart sentence; AQL kept in related tools; TUR footer reads right', () => {
  const html = readFileSync(new URL('../site/process-capability-calculator/index.html', import.meta.url), 'utf8');
  assert.ok(!/control chart calculator<\/a>, <a href="\.\.\/aql-calculator\/">AQL calculator<\/a> \(X-bar/.test(html));
  assert.match(html, /<li><a href="\.\.\/aql-calculator\/">AQL calculator<\/a>:/);
  const tur = readFileSync(new URL('../site/tur-calculator/index.html', import.meta.url), 'utf8');
  assert.match(tur, /control chart calculator<\/a> and <a href="\.\.\/aql-calculator\/">AQL calculator<\/a>\. Not affiliated/);
});

test('MINOR 1: TUR strips a leading ± or +/-, and unit text gets a clear message', () => {
  const base = { nominal: '10', unc: '0.002' };
  for (const tol of ['±0.02', '± 0.02', '+/-0.02', '+/- 0.02', '+-0.02']) {
    const r = readInputs({ ...base, tol });
    assert.ok(r.ok, tol); near(r.span, 0.04, 1e-12);
  }
  assert.ok(readInputs({ ...base, tol: '0.02', unc: '±0.002' }).ok);
  assert.equal(readInputs({ ...base, tol: '0.02 mm' }).error, 'The tolerance "0.02 mm" has unit text: type the number only (0.02) and put mm in Units.');
  assert.match(readInputs({ ...base, tol: '0.02', unc: '2 µm' }).error, /type the number only \(2\) and put µm in Units/);
  assert.equal(unitTail('1e5'), null);
  assert.equal(unitTail('0.02'), null);
});

// Leader fixes after security BLOCK 01/01 14:26 and skeptic minors.
import { parseData as _pd } from '../site/process-capability-calculator/capability.js';
import { unitTail as _ut } from '../site/tur-calculator/tur.js';
import { test as _t } from 'node:test';
import _a from 'node:assert/strict';
_t('ReDoS: 199,990 digits + x on line 1 returns fast', () => {
  const t0 = Date.now(); const r = _pd('1'.repeat(199_990) + 'x'); _a.ok(Date.now() - t0 < 500); _a.equal(r.ok, false);
});
_t('ReDoS: unitTail with 20k digits returns fast', () => {
  const t0 = Date.now(); _a.equal(_ut('1'.repeat(20_000) + 'x1'), null); _a.ok(Date.now() - t0 < 200);
});
_t('typo "10.0l" on line 1 is an error, not a silent header', () => {
  const r = _pd('10.0l\n10.02\n10.03'); _a.equal(r.ok, false);
});
_t('integer measurement column not starting at 1 is kept', () => {
  const r = _pd('10 10.5 10.2\n11 10.8 10.1\n12 10.4 10.3'); _a.equal(r.ok, true); _a.equal(r.rows[0].length, 3); _a.equal(r.notes.length, 0);
});
_t('subgroup numbers 1..3 still dropped', () => {
  const r = _pd('1\t10.01\t10.02\n2\t10.03\t10.01\n3\t10.02\t10.00'); _a.equal(r.rows[0].length, 2); _a.ok(r.notes.some((n) => /subgroup numbers/.test(n)));
});
_t('header "Subgroup x1 x2" still skipped', () => {
  const r = _pd('Subgroup\tx1\tx2\n1\t10.01\t10.02\n2\t10.03\t10.01\n3\t10.02\t10.00'); _a.equal(r.ok, true); _a.equal(r.rows.length, 3);
});
