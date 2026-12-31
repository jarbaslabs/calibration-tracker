import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importRows, fractionToDays } from '../site/calib.js';

const m = { id: 0, last: 1, interval: 2 };

test('note never echoes markup: a cell with HTML gets no note', () => {
  const { errors } = importRows([['id','last','interval'], ['A', '2026-01-01', '1.5<img src=x onerror=alert(1)>']], m);
  assert.equal(errors.filter((e) => e.note).length, 0);
  const { errors: e2, items } = importRows([['id','last','interval'], ['X', '2026-01-01', '&lt;b&gt;']], m);
  assert.ok(items.length === 1 && e2.every((e) => !e.note));
});

test('fractionToDays is linear on 200k-char hostile cells', () => {
  const iv = { n: 45, unit: 'days' };
  const t = performance.now();
  for (const s of ['1'.repeat(200000) + '!', '1.' + '1'.repeat(200000) + ' !', '1' + ' '.repeat(200000) + '!', '1.5' + 'a'.repeat(200000) + '..']) {
    assert.equal(fractionToDays(s, '', iv), false);
  }
  assert.ok(performance.now() - t < 500);
});

test('__proto__ ID with fractional interval only yields a plain note', () => {
  const { errors } = importRows([['id','last','interval'], ['__proto__', '2026-01-01', '2.5']], m);
  assert.equal(errors.filter((e) => e.note).length, 1);
  assert.equal(({}).note, undefined);
});
