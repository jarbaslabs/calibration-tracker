// Fixes from the new-customer run of 31/12 09:00 (rodadas/20261231-0900-calibracao-cliente.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessMapping, importRows } from '../site/calib.js';

test('"Cal By" and vendor/lab headers map to Calibrated by, not Owner', () => {
  for (const h of ['Cal By', 'Cal. by', 'Vendor', 'Lab', 'Calibration vendor']) {
    const m = guessMapping(['Gage ID', 'Last Cal', 'Freq (months)', h]);
    assert.equal(m.by, 3, h);
    assert.equal(m.owner, -1, h);
  }
  const m = guessMapping(['Gage ID', 'Owner', 'Vendor cert no', 'Cal By']);
  assert.equal(m.owner, 1); assert.equal(m.cert, 2); assert.equal(m.by, 3);
});

test('a row with a date but no interval gets a note, not an error, and is kept', () => {
  const rows = [['ID', 'Last cal', 'Interval'], ['G-1', '2025-01-02', '12'], ['G-6', '2025-03-01', '']];
  const { items, errors } = importRows(rows, guessMapping(rows[0]), { dateOrder: 'ymd' });
  assert.equal(items.length, 2);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].line, 3);
  assert.equal(errors[0].note, true);
  assert.equal(errors[0].missing, true);
  assert.match(errors[0].reason, /no interval/);
});

test('no note when both date and interval are blank (nothing to compute either way)', () => {
  const rows = [['ID', 'Last cal', 'Interval'], ['G-7', '', '']];
  const { errors } = importRows(rows, guessMapping(rows[0]));
  assert.equal(errors.filter((e) => e.missing).length, 0);
});

test('"Vendor part no" is not Calibrated by; "Cal vendor" and "Calibration vendor" are', () => {
  assert.equal(guessMapping(['Asset', 'Vendor part no', 'Last cal', 'Interval']).by, -1);
  assert.equal(guessMapping(['Asset', 'Vendor model', 'Last cal', 'Interval']).by, -1);
  assert.equal(guessMapping(['Asset', 'Cal vendor', 'Last cal', 'Interval']).by, 1);
  assert.equal(guessMapping(['Asset', 'Calibration vendor', 'Last cal', 'Interval']).by, 1);
});
