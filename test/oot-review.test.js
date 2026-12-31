import test from 'node:test';
import assert from 'node:assert/strict';
import { asFoundFailed, reviewNote, recordCalibration } from '../site/calib.js';

test('asFoundFailed reads out-of-tolerance As found wording', () => {
  for (const t of ['Out of tolerance', 'OOT', 'OOT as found', 'Failed as found', 'Fail (as found)', 'Out of spec +0.03 mm', 'Not in tolerance'])
    assert.equal(asFoundFailed(t), true, t);
  for (const t of ['', 'In tolerance', 'Pass', '10.002 mm', 'Not failed', 'OK as found', null, {}, ['OOT']])
    assert.equal(asFoundFailed(t), false, String(t));
});

test('reviewNote names the window since the previous calibration', () => {
  const inst = { id: 'CAL-01', last: '2025-06-10', history: [{ date: '2024-06-01' }, { date: '2025-06-10' }] };
  const n = reviewNote(inst, '2026-06-09', 'Out of tolerance');
  assert.match(n, /CAL-01 was out of tolerance as found/);
  assert.match(n, /since 2025-06-10/);
  assert.match(n, /7\.1\.5\.2/);
  assert.equal(reviewNote(inst, '2026-06-09', 'In tolerance'), '');
});

test('reviewNote ignores later or same-day dates and works without history', () => {
  assert.match(reviewNote({ id: 'X', last: '2027-01-01' }, '2026-06-09', 'OOT'), /since its previous calibration/);
  assert.match(reviewNote({ id: 'X', history: [{ date: '2026-06-09' }] }, '2026-06-09', 'OOT'), /since its previous calibration/);
  assert.match(reviewNote({ id: 'X' }, '2026-06-09', 'OOT'), /since its previous calibration/);
});

test('reviewNote is computed before recording, so the window is not the new date', () => {
  const inst = { id: 'G', last: '2025-01-15', history: [{ date: '2025-01-15' }] };
  const note = reviewNote(inst, '2026-01-14', 'OOT');
  recordCalibration(inst, '2026-01-14', { asFound: 'OOT' });
  assert.match(note, /since 2025-01-15/);
});

test('reviewNote bounds hostile input', () => {
  const t0 = Date.now();
  assert.equal(typeof reviewNote({ id: 'A'.repeat(100000) }, '2026-01-01', 'fail ' + ' '.repeat(200000)), 'string');
  assert.ok(reviewNote({ id: 'A'.repeat(100000) }, '2026-01-01', 'fail').length < 300);
  assert.ok(Date.now() - t0 < 500);
});

test('reviewNote survives malformed items (non-array history, object id/last) without throwing', () => {
  for (const inst of [{ id: 'X', history: '2025-01-01' }, { id: 'X', history: { a: 1 } }, { id: { toString: null } },
    { id: 'X', last: ['2025-01-01'], history: [null, 5, { date: {} }] }, null])
    assert.equal(typeof reviewNote(inst, '2026-01-01', 'OOT'), 'string');
  assert.match(reviewNote({ id: 'X', last: { toString: () => '2025-01-01' } }, '2026-01-01', 'OOT'), /since its previous calibration/);
});
