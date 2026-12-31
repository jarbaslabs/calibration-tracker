import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeById, parseCSV, guessMapping, importRows, nextDue } from '../site/calib.js';

test('blank imported cells do not erase saved values', () => {
  const saved = [{ id: 'A', description: 'Caliper', location: 'Shop', owner: 'Q', last: '2026-01-01', interval: 90, unit: 'days', history: [] }];
  const rows = parseCSV('ID,Last cal,Location\nA,2026-06-01,');
  const merged = mergeById(saved, importRows(rows, guessMapping(rows[0])).items);
  assert.equal(merged[0].location, 'Shop');
  assert.equal(merged[0].description, 'Caliper');
  assert.equal(merged[0].owner, 'Q');
  assert.equal(merged[0].last, '2026-06-01');
  assert.equal(merged[0].interval, 90);
  assert.equal(merged[0].unit, 'days');
  assert.equal(nextDue(merged[0]), '2026-08-30');
});

test('non-blank imported cells still win, interval and unit travel together', () => {
  const saved = [{ id: 'A', location: 'Shop', last: '2026-01-01', interval: 90, unit: 'days', history: [] }];
  const merged = mergeById(saved, [{ id: 'A', location: 'Lab 2', interval: 12, unit: 'months' }]);
  assert.equal(merged[0].location, 'Lab 2');
  assert.equal(merged[0].interval, 12);
  assert.equal(merged[0].unit, 'months');
  assert.equal(merged[0].last, '2026-01-01');
});

test('whitespace-only cell counts as blank; new IDs are added as-is', () => {
  const merged = mergeById([{ id: 'A', location: 'Shop', history: [] }], [{ id: 'A', location: '   ' }, { id: 'B', location: '' }]);
  assert.equal(merged[0].location, 'Shop');
  assert.equal(merged.length, 2);
  assert.equal(merged[1].id, 'B');
});

test('hostile keys and malformed history do not reach the merged item', () => {
  const inc = JSON.parse('[{"id":"A","__proto__":{"last":"2020-01-01","polluted":1},"constructor":"x"}]');
  const merged = mergeById([{ id: 'A', history: { a: 1 } }], inc);
  assert.equal(Object.getPrototypeOf(merged[0]), Object.prototype);
  assert.equal(merged[0].last, null);
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.hasOwn(merged[0], 'constructor'), false);
  assert.doesNotThrow(() => mergeById([{ id: 'B', history: [] }], [{ id: 'B', history: 'abc' }]));
  assert.deepEqual(mergeById([{ id: 'B', history: [] }], [{ id: 'B', history: 'abc' }])[0].history, []);
});
