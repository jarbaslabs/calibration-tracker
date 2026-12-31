// Fixes from the new-customer test of 2026-12-30 23:40 (rodadas/20261230-2340-calibracao-cliente.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, importRows, parseCSV } from '../site/calib.js';
import { addToTrackerList, trackerItem } from '../site/certificate-template/cert.js';

test('month-name dates in the formats Excel shows', () => {
  for (const s of ['14-Mar-2025', '14 Mar 2025', '14-Mar-25', '14-March-2025', '14.Mar.2025', '14Mar2025', 'Mar 14, 2025', 'March 14 2025', 'Mar-14-2025', 'Mar 14th, 2025', '14-mar-2025'])
    assert.equal(parseDate(s), '2025-03-14', s);
  assert.equal(parseDate('31-Feb-2025'), null);
  assert.equal(parseDate('14-Foo-2025'), null);
  assert.equal(parseDate('2025-03-14'), '2025-03-14');
  assert.equal(parseDate('03/14/2025'), '2025-03-14');
});

test('month-name parsing stays fast on long junk', () => {
  const t = Date.now();
  parseDate('1' + 'a'.repeat(50000) + '2025');
  parseDate('Mar' + ' '.repeat(50000) + '1');
  assert.ok(Date.now() - t < 200);
});

test('duplicate IDs inside one paste are reported', () => {
  const rows = parseCSV('ID,Last,Interval\nG-1,2025-01-01,12\nG-2,2025-01-01,12\nG-1,2025-06-01,6');
  const { items, errors } = importRows(rows, { id: 0, last: 1, interval: 2 });
  assert.equal(items.length, 3);
  const d = errors.filter((e) => e.duplicate);
  assert.equal(d.length, 1);
  assert.equal(d[0].line, 4);
  assert.match(d[0].reason, /G-1.*row 2/);
});

test('certificate keeps the tracker interval, description and location of an existing instrument', () => {
  const stored = JSON.stringify([{ id: 'G-010', description: 'Scale 30 kg', location: 'Tool crib', last: '2026-10-01', interval: 90, unit: 'days', history: [] }]);
  const { item } = trackerItem({ instrumentId: 'G-010', instrument: 'Digital caliper', location: 'QC lab', date: '2026-12-30', interval: '12' });
  const g = addToTrackerList(stored, item).find((i) => i.id === 'G-010');
  assert.equal(g.interval, 90); assert.equal(g.unit, 'days');
  assert.equal(g.description, 'Scale 30 kg'); assert.equal(g.location, 'Tool crib');
  assert.equal(g.last, '2026-12-30');
  assert.ok(g.history.some((h) => h.date === '2026-12-30'));
  // A new instrument still takes the certificate's fields.
  const n = addToTrackerList(stored, trackerItem({ instrumentId: 'G-061', instrument: 'Caliper', date: '2026-12-30', interval: '6' }).item).find((i) => i.id === 'G-061');
  assert.equal(n.interval, 6); assert.equal(n.description, 'Caliper');
});

test('two-digit years follow Excel: 00-29 are 20xx, 30-99 are 19xx', () => {
  assert.equal(parseDate('1-Mar-99'), '1999-03-01');
  assert.equal(parseDate('03/14/25'), '2025-03-14');
  assert.equal(parseDate('03/14/95'), '1995-03-14');
  assert.equal(parseDate('12-25'), null);
});
