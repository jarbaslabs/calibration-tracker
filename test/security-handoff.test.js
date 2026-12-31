// Security review 2026-12-30: hostile stored data must not crash the page; sticker handoff keeps text as typed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeItem, stickerCSV, historyCSV } from '../site/calib.js';
import { parseBatch } from '../site/sticker-generator/sticker.js';

test('normalizeItem survives objects with non-callable toString', () => {
  const bad = { toString: 1 };
  assert.equal(normalizeItem({ id: bad }), null);
  for (const raw of [{ id: 'a', history: [{ date: bad }] }, { id: 'a', description: bad, last: bad, interval: bad, unit: bad }]) {
    const r = normalizeItem(raw);
    assert.equal(r.id, 'a');
    assert.doesNotThrow(() => historyCSV([r]));
  }
});

test('JSON __proto__ key does not pollute Object.prototype', () => {
  normalizeItem(JSON.parse('{"id":"a","__proto__":{"polluted":1}}'));
  assert.equal(({}).polluted, undefined);
});

test('stickerCSV keeps "-REF" and "=x" as typed for the sticker parser', () => {
  const csv = stickerCSV([{ id: '-REF', last: '2026-01-15', interval: 12, unit: 'months', history: [{ date: '2026-01-15', by: '=Lab, "A"' }] }]);
  const { labels } = parseBatch(csv, { dateOrder: 'auto' });
  assert.equal(labels[0].id, '-REF');
  assert.equal(labels[0].by, '=Lab, "A"');
});
