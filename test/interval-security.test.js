import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHistory, trackerRows, rowsToCSV } from '../site/interval-calculator/interval.js';

test('CSV: formulas, ; and tab from a hostile tracker are neutralized or quoted', () => {
  const raw = JSON.stringify([
    { id: '=1+1', description: '@SUM(1)', interval: 12 },
    { id: 'A2', description: 'a\t=b', interval: 12 },
    { id: 'A3', description: 'x;=cmd', interval: 12 },
    { id: '-2+3', description: '+1', interval: 12 },
  ]);
  const csv = rowsToCSV(trackerRows(raw).rows);
  const lines = csv.trim().split('\r\n');
  assert.ok(lines[1].startsWith("'=1+1,'@SUM(1),"));
  assert.ok(lines[2].includes('"a\t\'=b"')); // a pasted or ;-locale split must not start a live cell
  assert.ok(lines[3].includes('"x;\'=cmd"'));
  assert.ok(lines[4].startsWith("'-2+3,'+1,"));
});

test('tracker: __proto__ and junk entries never throw or pollute', () => {
  const r = trackerRows('[{"id":"__proto__","interval":"12","__proto__":{"polluted":1}},null,1,"a",[],{"id":{}}]');
  assert.equal(({}).polluted, undefined);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(trackerRows('{"__proto__":1}').rows, []);
});

test('paste: hostile big pastes stay fast', () => {
  const pastes = [('as '.repeat(100) + '\n').repeat(1000), ('it '.repeat(100) + '\n').repeat(1000),
    ('out of '.repeat(42) + '\n').repeat(1000), ('2024-01-01 '.repeat(27) + '\n').repeat(1000), 'x'.repeat(10_000_000)];
  for (const p of pastes) {
    const t = performance.now();
    parseHistory(p);
    assert.ok(performance.now() - t < 500);
  }
});
