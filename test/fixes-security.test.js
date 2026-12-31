// Security round 2026-12-30: month-name dates stay linear on huge input; certificate keeps interval+unit as a pair.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate } from '../site/calib.js';
import { addToTrackerList } from '../site/certificate-template/cert.js';

test('month-name date regexes are linear on 50k-char hostile input', () => {
  const big = 50000;
  const inputs = ['1' + 'a'.repeat(big) + '!', '1 Mar' + 'a'.repeat(big) + 'x', 'Mar' + 'a'.repeat(big) + ' 1',
    '1 ' + '-'.repeat(big), 'Mar ' + '1'.repeat(big), ' 1 Mar.' + '.'.repeat(big) + '5'];
  const t = Date.now();
  for (const s of inputs) { assert.equal(parseDate(s), null); parseDate(s, 'dmy'); }
  assert.ok(Date.now() - t < 500);
});

test('existing item without interval takes the certificate interval AND unit', () => {
  const stored = JSON.stringify([{ id: 'A1', last: '2025-01-01' }]);
  const [r] = addToTrackerList(stored, { id: 'A1', last: '2025-06-01', interval: 90, unit: 'days', history: [] });
  assert.equal(r.interval, 90);
  assert.equal(r.unit, 'days');
});

test('existing interval and unit are kept together; hostile stored values cannot throw', () => {
  const stored = JSON.stringify([{ id: 'A1', last: '2025-01-01', interval: 6, unit: 'months' }]);
  const [r] = addToTrackerList(stored, { id: 'A1', last: '2025-06-01', interval: 90, unit: 'days', history: [] });
  assert.equal(r.interval, 6);
  assert.equal(r.unit, 'months');
  const hostile = JSON.stringify([{ id: 'A1', last: '2025-01-01', interval: { x: 1 }, unit: '<img onerror=x>', history: 5 }]);
  const [h] = addToTrackerList(hostile, { id: 'A1', last: '2025-06-01', interval: 12, unit: 'months', history: [] });
  assert.equal(h.interval, 12);
  assert.ok(['months', 'days'].includes(h.unit));
});
