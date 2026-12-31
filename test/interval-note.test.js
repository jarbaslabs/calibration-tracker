import test from 'node:test';
import assert from 'node:assert/strict';
import { importRows, fractionToDays, parseInterval } from '../site/calib.js';

const hdr = ['ID', 'Last', 'Interval', 'Unit'];
const map = { id: 0, last: 1, interval: 2, unit: 3 };
const imp = (rows) => importRows([hdr, ...rows], map);

test('fractional month import adds a note, not an error', () => {
  const { items, errors } = imp([['G-1', '2026-01-10', '1.5', 'months'], ['G-2', '2026-01-10', '12', 'months']]);
  assert.equal(items[0].interval, 46);
  assert.equal(items[0].unit, 'days');
  assert.deepEqual(errors, [{ line: 2, reason: 'interval "1.5" read as 46 days', note: true }]);
});

test('no note for whole numbers, days, weeks or noise', () => {
  for (const [v, u] of [['12', 'months'], ['90', 'days'], ['1.5', 'weeks'], ['12.00001', 'months'], ['0.5', 'years'], ['annual', '']]) {
    const { errors } = imp([['G', '2026-01-10', v, u]]);
    assert.deepEqual(errors.filter((e) => e.note), [], `${v} ${u}`);
  }
});

test('fractionToDays matches parseInterval', () => {
  assert.equal(fractionToDays('2,5 months', 'months', parseInterval('2,5 months')), true);
  assert.equal(fractionToDays('0.7 years', 'months', parseInterval('0.7 years')), true);
  assert.equal(fractionToDays('1.5 days', 'days', parseInterval('1.5 days')), false);
  assert.equal(fractionToDays('x', 'months', null), false);
  assert.equal(fractionToDays('9'.repeat(400) + '.5', 'months', parseInterval('9'.repeat(400) + '.5')), false);
});
