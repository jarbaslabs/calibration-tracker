import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFailResult, statusOf, stickerCSV } from '../site/calib.js';

test('isFailResult stays fast on hostile 100k-char input (no ReDoS)', () => {
  const inputs = ['1.'.repeat(50000) + 'zzzzz', '1 , . '.repeat(17000) + 'a%%%%%', 'not '.repeat(25000), '1'.repeat(100000) + ' fail'];
  const t = performance.now();
  for (const s of inputs) isFailResult(s);
  assert.ok(performance.now() - t < 500, `took ${performance.now() - t}ms`);
  assert.equal(isFailResult('10.002 mm'), false);
  assert.equal(isFailResult('1, 2, 3'), false);
});

test('malformed saved data never throws and never marks failed', () => {
  for (const v of [{}, [], ['fail'], 5, null, undefined, Object.create(null), 10n]) assert.equal(isFailResult(v), false);
  for (const h of [{}, 'abc', 5, null, { length: 2 }, [null], [{ date: '2026-01-01', asLeft: Object.create(null) }], [{ date: {}, asLeft: 'fail' }]]) {
    const inst = { id: 'A', last: '2026-01-01', interval: 12, unit: 'months', history: h };
    assert.notEqual(statusOf(inst, '2026-12-30'), 'failed');
    assert.match(stickerCSV([inst]), /,\r\n$/);
  }
});
