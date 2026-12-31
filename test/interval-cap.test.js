import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInterval, addInterval } from '../site/calib.js';

test('parseInterval rejects absurd intervals (over 100 years) instead of producing NaN dates', () => {
  assert.equal(parseInterval('9'.repeat(400)), null);
  assert.equal(parseInterval('99999999.5 months'), null);
  assert.equal(parseInterval('1000000 years'), null);
  assert.equal(parseInterval('36526 days'), null);
  assert.equal(parseInterval('101 years'), null);
  assert.deepEqual(parseInterval('100 years'), { n: 1200, unit: 'months' });
  assert.deepEqual(parseInterval('36525 days'), { n: 36525, unit: 'days' });
  const iv = parseInterval('1200');
  assert.match(addInterval('2026-01-31', iv.n, iv.unit), /^\d{4}-\d{2}-\d{2}$/);
});
