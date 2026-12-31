// Export -> import round trip: the formula apostrophe our CSV adds must not stick to values read back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formulaSafe, formulaUnsafe, importRows, toCSV, parseCSV, guessMapping, mergeById } from '../site/calib.js';

const samples = ['-0.02', '=1+1', '+5 mV', '@home', 'x;=1+1', 'x; "=2', 'x,-3', '＝1', "it's fine", "'quoted'", 'plain', ''];

test('formulaUnsafe undoes formulaSafe', () => {
  for (const s of samples) assert.equal(formulaUnsafe(formulaSafe(s)), s, s);
});

test('formulaUnsafe leaves ordinary apostrophes alone', () => {
  assert.equal(formulaUnsafe("O'Brien's gauge"), "O'Brien's gauge");
  assert.equal(formulaUnsafe("'abc"), "'abc");
});

test('tracker CSV export imports back without the apostrophe', () => {
  const list = [{ id: 'G-1', description: '=cmd', location: 'Lab;@x', owner: 'QA', last: '2026-01-10', interval: 12, unit: 'months',
    history: [{ date: '2026-01-10', asFound: '-0.02', asLeft: '+0.01', cert: 'C-9', by: 'Ana' }] }];
  const csv = toCSV(list, '2026-12-31');
  const rows = parseCSV(csv);
  const { items, errors } = importRows(rows, guessMapping(rows[0]));
  assert.deepEqual(errors, []);
  const it = items[0];
  assert.equal(it.description, '=cmd');
  assert.equal(it.location, 'Lab;@x');
  const merged = mergeById([], items)[0];
  const rec = merged.history[merged.history.length - 1];
  assert.equal(rec.asFound, '-0.02');
  assert.equal(rec.asLeft, '+0.01');
  // Re-export is neutralized again.
  assert.match(toCSV([merged], '2026-12-31'), /'=cmd/);
});
