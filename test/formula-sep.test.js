// 31/12 cliente: no ' in the middle of a cell after the file's own separator ("Out of tolerance, '+4.2%").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formulaSafe, formulaUnsafe, toCSV, historyCSV, parseCSV } from '../site/calib.js';
import { formulaSafe as certSafe, certCSV } from '../site/certificate-template/cert.js';
import { scheduleCSV } from '../site/schedule-template/schedule.js';
import { rowsToCSV } from '../site/interval-calculator/interval.js';
import { batchToCSV } from '../site/due-date-calculator/due.js';

const both = [formulaSafe, certSafe];
const OOT = 'Out of tolerance, +4.2%';

test("',' export: no ' after the comma", () => {
  for (const f of both) {
    assert.equal(f(OOT, ','), OOT);
    assert.equal(f('a, -0.3', ','), 'a, -0.3');
    // seguranca 31/12 09:45: only a plain signed number skips the ' (naive split of pasted text ignores quotes)
    assert.equal(f('a, -0.3 mm', ','), "a, '-0.3 mm");
    assert.equal(f('a,"=1', ','), 'a,"\'=1');
  }
});

test("';' export: still protects after ',' but not after ';'", () => {
  for (const f of both) {
    assert.equal(f(OOT, ';'), "Out of tolerance, '+4.2%");
    assert.equal(f('Pass; +0.1%', ';'), 'Pass; +0.1%');
  }
});

test('other separators stay protected', () => {
  for (const f of both) {
    assert.equal(f('x;=HYPERLINK("http://x")', ','), 'x;\'=HYPERLINK("http://x")');
    assert.equal(f('x\n@SUM(1)', ','), "x\n'@SUM(1)");
    assert.equal(f('x\t+1', ';'), "x\t'+1");
    assert.equal(f('x\r-1', ','), "x\r'-1");
    assert.equal(f('x,\t=1', ','), "x,\t'=1"); // tab in the run: still protected
  }
});

test('start of the cell is always protected', () => {
  for (const f of both) for (const sep of [',', ';', undefined]) {
    for (const v of ['=1', '+1', '-1', '@A', ' =1', ' =1', '　+1', '"=1', '＝1', '\tx', "'=1"]) assert.equal(f(v, sep)[0], "'", JSON.stringify([v, sep]));
  }
});

test('no sep = old behavior (protect after every separator)', () => {
  for (const f of both) { assert.equal(f(OOT), "Out of tolerance, '+4.2%"); assert.equal(f('Pass; +1'), "Pass; '+1"); }
});

test('round trip for both formats', () => {
  const vals = [OOT, 'Pass; +0.1%', 'x;=HYPERLINK("x")', 'a,=1;=2\n@3', '=1, +2', ' ,"-1', "it's, +1", 'x,\t=1', '＝1；＋2'];
  for (const sep of [',', ';']) for (const v of vals) assert.equal(formulaUnsafe(formulaSafe(v, sep)), v, JSON.stringify([v, sep]));
});

test('every exporter passes its separator', () => {
  const item = { id: 'G1', description: OOT, location: 'x;=1', last: '2026-01-01', interval: 12, unit: 'months', owner: '',
    history: [{ date: '2026-01-01', asFound: OOT, asLeft: 'In, -0.1', cert: '', by: '' }] };
  for (const csv of [toCSV([item], '2026-12-31'), historyCSV([item])]) {
    assert.ok(csv.includes(`"${OOT}"`), csv); assert.ok(csv.includes('"x;\'=1"'), csv);
    assert.ok(!csv.includes(", '+4.2%"), csv);
    assert.equal(parseCSV(csv).rows?.[1]?.[1] ?? parseCSV(csv)[1]?.[1], OOT);
  }
  const sched = { months: [{ key: '2027-01' }], overdue: [], occurrences: [{ item, due: '2027-01-01' }] };
  const c = scheduleCSV(sched, ','); assert.ok(c.includes(`"${OOT}"`) && c.includes('"x;\'=1"'), c);
  const s = scheduleCSV(sched, ';'); assert.ok(s.includes("\"Out of tolerance, '+4.2%\"") && s.includes('"x;\'=1"'), s);
  const r = rowsToCSV([{ id: 'G1', description: OOT, current: null, suggested: null, change: 'keep', results: [], reasons: [] }]);
  assert.ok(r.includes(`"${OOT}"`), r);
  assert.ok(batchToCSV([{ id: OOT, last: '', interval: 1, unit: 'months', due: '', daysLeft: '' }]).includes(`"${OOT}"`));
  assert.ok(certCSV({ instrumentId: OOT }).includes(`"${OOT}"`));
});

test('a cell with a line break keeps the old rule (pasted CSV splits lines first)', () => {
  for (const f of both) assert.equal(f('Out\nof tolerance, +4.2%', ','), "Out\nof tolerance, '+4.2%");
});

test('still linear with a separator', () => {
  for (const s of [','.repeat(200000) + '=1', (',\t"').repeat(70000) + '=', ';'.repeat(200000)]) for (const sep of [',', ';']) {
    const t = Date.now(); formulaUnsafe(formulaSafe(s, sep)); certSafe(s, sep);
    assert.ok(Date.now() - t < 1000, `took ${Date.now() - t}ms`);
  }
});
