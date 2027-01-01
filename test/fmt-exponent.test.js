import test from 'node:test';
import assert from 'node:assert/strict';
import { fmt as turFmt } from '../site/tur-calculator/tur.js';
import { fmt as capFmt } from '../site/process-capability-calculator/capability.js';
import { fmt as t1Fmt } from '../site/type-1-gage-study/type1.js';
import { fmt as ccFmt } from '../site/control-chart-calculator/control.js';
import { fmtNum } from '../site/gage-rr-calculator/gagerr.js';

test('e-notation drops trailing zeros in the mantissa', () => {
  assert.equal(turFmt(5.37e-4), '5.37e-4');
  assert.equal(turFmt(1e9), '1e+9');
  assert.equal(turFmt(-1.5e12), '-1.5e+12');
  assert.equal(turFmt(1.23457e10), '1.23457e+10');
  assert.equal(capFmt(2e7), '2e+7');
  assert.equal(capFmt(1.5e-12), '1.5e-12');
  assert.equal(t1Fmt(3e-10), '3e-10');
  assert.equal(ccFmt(4.2e-4), '4.2e-4');
  assert.equal(ccFmt(1.2e7), '1.2e+7');
  assert.equal(fmtNum(2e6), '2e+6');
  assert.equal(fmtNum(1.234e-9), '1.234e-9');
});

test('fixed notation is unchanged', () => {
  assert.equal(turFmt(0.0011), '0.0011');
  assert.equal(turFmt(45.5), '45.5');
  assert.equal(ccFmt(100), '100');
});

test('NaN shows a dash and -Infinity shows −∞ in every formatter', () => {
  for (const f of [turFmt, capFmt, t1Fmt, ccFmt, fmtNum]) {
    assert.equal(f(NaN), '–');
    assert.equal(f(-Infinity), '−∞');
    assert.equal(f(Infinity), '∞');
  }
});
