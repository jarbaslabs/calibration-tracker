import test from 'node:test';
import assert from 'node:assert/strict';
import { toCSV } from '../site/calib.js';

const row = (csv) => csv.split('\r\n')[1].split(',');

test('CSV says Due today for an item due today, code stays due30', () => {
  const r = row(toCSV([{ id: 'G1', last: '2026-11-30', interval: 1, unit: 'months' }], '2026-12-30'));
  assert.equal(r[7], '2026-12-30');
  assert.equal(r[8], 'Due today');
  assert.equal(r[9], 'due30');
});

test('CSV keeps Due within 30 days for tomorrow and Failed wins over today', () => {
  assert.equal(row(toCSV([{ id: 'G2', last: '2026-12-01', interval: 1, unit: 'months' }], '2026-12-30'))[8], 'Due within 30 days');
  const failed = { id: 'G3', last: '2026-11-30', interval: 1, unit: 'months', history: [{ date: '2026-11-30', asLeft: 'Fail' }] };
  assert.equal(row(toCSV([failed], '2026-12-30'))[8], 'Failed - do not use');
});
