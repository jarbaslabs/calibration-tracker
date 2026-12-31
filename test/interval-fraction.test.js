import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInterval, importRows, guessMapping, parseCSV, nextDue } from '../site/calib.js';

test('fractional months become days instead of rounding to a whole month', () => {
  assert.deepEqual(parseInterval('1.5'), { n: 46, unit: 'days' });
  assert.deepEqual(parseInterval('1,5 months'), { n: 46, unit: 'days' });
  assert.deepEqual(parseInterval('0.5'), { n: 15, unit: 'days' });
  assert.deepEqual(parseInterval('2.5 years'), { n: 30, unit: 'months' });
  assert.deepEqual(parseInterval('0.5 year'), { n: 6, unit: 'months' });
  assert.deepEqual(parseInterval('0.3333333 years'), { n: 4, unit: 'months' });
  assert.deepEqual(parseInterval('12.00001'), { n: 12, unit: 'months' });
  assert.deepEqual(parseInterval('1.5 weeks'), { n: 11, unit: 'days' });
  assert.deepEqual(parseInterval('10.4', 'days'), { n: 10, unit: 'days' });
  assert.equal(parseInterval('0.01'), null);
});

test('import of a 1.5 month interval gives a due date about 46 days out, not 2 months', () => {
  const rows = parseCSV('ID,Last calibration,Interval\nG-1,2026-01-01,1.5', ',');
  const mapping = guessMapping(rows[0]);
  const res = importRows(rows, mapping, { dateOrder: 'iso' });
  const items = res.items || res;
  const g = items.find((x) => x.id === 'G-1');
  assert.equal(g.interval, 46);
  assert.equal(g.unit, 'days');
  assert.equal(nextDue(g), '2026-02-16');
});
