// Security review 2027-01-01 14:25 (rodadas/20270101-1425-seguranca-calibration.md): hostile pastes must not freeze the tab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseData } from '../site/process-capability-calculator/capability.js';
import { analyze as chart } from '../site/control-chart-calculator/control.js';
import { readInputs } from '../site/tur-calculator/tur.js';

const fast = (f, ms = 500) => { const t0 = Date.now(); const r = f(); assert.ok(Date.now() - t0 < ms, `took ${Date.now() - t0} ms`); return r; };
const D = '1'.repeat(199_000);

test('long digit runs with comma, dot or trailing text fail fast (Cpk parser)', () => {
  for (const s of [D + 'x', '1,' + D + 'x', D + '.' + 'x', 'a\n' + D + 'x']) {
    assert.equal(fast(() => parseData(s)).ok, false);
  }
  // Line 1 with a word ("x") is a header and is skipped: only speed matters here.
  assert.deepEqual(fast(() => parseData('10 ' + D + ',x\n1\n2')).values, [1, 2]);
});
test('control chart uses the same parser: fails fast', () => {
  assert.equal(fast(() => chart(D + 'x', { chart: 'imr' })).ok, false);
});
test('TUR fields: huge values with unit text or +/- fail fast', () => {
  for (const v of ['1'.repeat(500_000) + 'mm1', '+' + ' '.repeat(200_000) + '/x', '±' + '1'.repeat(300_000) + ' mm']) {
    assert.equal(fast(() => readInputs({ nominal: v, tol: v })).ok, false);
  }
});
test('error text built from input is plain text, clipped', () => {
  const r = parseData('1\n<img src=x onerror=alert(1)>aaaaaaaaaaaaaaaaaaaa');
  assert.equal(r.ok, false); assert.ok(r.error.length < 200);
});
