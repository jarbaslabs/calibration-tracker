import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestInterval } from '../site/interval-calculator/interval.js';

const addMonths = (iso, m, extraDays = 0) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + m); d.setUTCDate(d.getUTCDate() + extraDays);
  return d.toISOString().slice(0, 10);
};
// Three in-tolerance results spaced `gap` months (+ late days) apart, judged at interval `cur`.
function run(cur, gap, increase, lateDays = 0) {
  const dates = ['2020-01-01'];
  for (let i = 1; i < 4; i++) dates.push(addMonths(dates[i - 1], gap, lateDays));
  return suggestInterval({ n: cur, unit: 'months' }, ['in', 'in', 'in', 'in'], { increase }, dates);
}

test('applying a suggestion and running again never lengthens twice (rounding cases from review)', () => {
  // [from, to, increase%, late days]: results taken at `from`, interval already moved to `to`.
  for (const [from, to, inc, late] of [[7, 8, 25, 3], [7, 8, 25, 0], [6, 7, 30, 0], [9, 10, 20, 0], [3, 4, 50, 0], [19, 20, 10, 0], [12, 15, 25, 0]]) {
    const first = run(from, from, inc, late);
    assert.equal(first.change, 'increase', `${from} at ${inc}% should lengthen first`);
    assert.equal(first.suggested.n, to, `${from} at ${inc}% -> ${to}`);
    const second = run(to, from, inc, late);
    assert.equal(second.change, 'keep', `${from}->${to} at ${inc}% (+${late}d) must not lengthen again`);
  }
});

test('results taken at the current interval, or a bit late, still lengthen', () => {
  for (const [cur, inc, late] of [[8, 25, 0], [8, 25, 5], [15, 25, 0], [10, 20, 0], [20, 10, 0]]) {
    assert.equal(run(cur, cur, inc, late).change, 'increase', `${cur} months at ${inc}% +${late}d`);
  }
});
