// Security regressions: formula injection in CSV exports, escaping of hostile text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formulaSafe, toCSV, toICS } from '../site/calib.js';
import { batchToCSV } from '../site/due-date-calculator/due.js';
import { buildSchedule, scheduleCSV, scheduleICS } from '../site/schedule-template/schedule.js';

const evil = ['=HYPERLINK("http://x","y")', '+1+cmd|calc!A1', '-2+3', '@SUM(A1)', '\t=1', '\r=1'];

test('formulaSafe prefixes cells that start a formula', () => {
  for (const s of evil) assert.equal(formulaSafe(s), `'${s}`);
  for (const s of ['CAL-001', '2026-01-01', '12', '', 'a=b']) assert.equal(formulaSafe(s), s);
});

const cells = (csv) => csv.split(/\r\n/).slice(1).flatMap((l) => l.split(/[,;]/)).map((c) => c.replace(/^"/, ''));
const noFormula = (csv) => { for (const c of cells(csv)) assert.ok(!/^[=+@\t]/.test(c) && !/^-[^0-9]/.test(c), `formula cell: ${c}`); };

test('tracker CSV export never starts a cell with a formula', () => {
  const list = evil.map((s, k) => ({ id: s + k, description: s, location: s, owner: s, last: '2026-01-01', interval: 12, unit: 'months' }));
  const csv = toCSV(list, '2026-12-30');
  noFormula(csv);
  assert.match(csv, /'=HYPERLINK/);
});

test('due date batch CSV and schedule CSV are formula safe', () => {
  noFormula(batchToCSV([{ id: '=1+1', last: '2026-01-01', interval: 12, unit: 'months', due: '2027-01-01', daysLeft: 2 }]));
  const s = buildSchedule([{ id: '@x', description: '=cmd|calc!A1', location: '+1', owner: '-1+1', last: '2026-06-01', interval: 12, unit: 'months' }], '2026-12-30', 12);
  for (const sep of [',', ';']) noFormula(scheduleCSV(s, sep));
});

test('.ics exports cannot inject properties through CR/LF in user text', () => {
  const it = { id: 'A\r\nATTENDEE:x', description: 'B\nEND:VEVENT\rBEGIN:VEVENT', location: 'L', owner: 'O', last: '2026-06-01', interval: 12, unit: 'months' };
  for (const ics of [toICS([it], new Date('2026-12-30T12:00:00Z'), '2026-12-30'), scheduleICS(buildSchedule([it], '2026-12-30', 12))]) {
    const lines = ics.split('\r\n');
    assert.ok(!lines.some((l) => /^(ATTENDEE|END:VEVENT\S)/.test(l) || /\r|\n/.test(l)), ics);
    assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, lines.filter((l) => l === 'END:VEVENT').length);
  }
});

test('pages escape file names and stored values before innerHTML', () => {
  assert.match(readFileSync(new URL('../site/schedule-template/page.js', import.meta.url), 'utf8'), /esc\(f\.name\)/);
  assert.match(readFileSync(new URL('../site/app.js', import.meta.url), 'utf8'), /esc\(intervalText\(/);
});
