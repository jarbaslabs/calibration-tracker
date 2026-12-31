// Security regressions: formula injection in CSV exports, escaping of hostile text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formulaSafe, toCSV, toICS } from '../site/calib.js';
import { batchToCSV } from '../site/due-date-calculator/due.js';
import { buildSchedule, scheduleCSV, scheduleICS } from '../site/schedule-template/schedule.js';

const evil = ['=HYPERLINK("http://x","y")', '+1+cmd|calc!A1', '-2+3', '@SUM(A1)', '\t=1', '\r=1'];

test('formulaSafe prefixes cells that start a formula', () => {
  for (const s of evil) assert.equal(formulaSafe(s), `'${s}`.replace(/([\t\r])=/, "$1'=")); // tab/CR then = : both pieces neutralized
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

// Excel in a decimal-comma locale opens .csv split on ';' and treats a quote in the middle of its field as text,
// so the line `ID1,"a;=1+1;b"` gives the cells `ID1,"a`, `=1+1`, `b"`. Same for ',' in a ';' file and line breaks
// in a pasted CSV. Every piece that starts after , ; tab or a line break must be neutralized too.
// 31/12: the file's own separator is read with quotes (Excel honours a quote at the start of the field); the others naively.
const splitOwn = (l, own) => { const out = []; let cur = ''; let q = false;
  for (let i = 0; i < l.length; i++) { const ch = l[i];
    if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"' && cur === '') q = true; else if (ch === own) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out; };
const otherSep = { ',': /[;\t]/, ';': /[,\t]/ };
const foreignCells = (csv, own = ',') => csv.split(/\r\n|\r|\n/).flatMap((l) => [...splitOwn(l, own).flatMap((c) => c.split('\t')), ...l.split(otherSep[own])]).map((c) => c.trimStart());
const noForeignFormula = (csv, own = ',') => { for (const c of foreignCells(csv, own)) assert.ok(!/^[=+\-@]/.test(c) || /^-\d/.test(c) && !/[;,]/.test(c), `formula cell in another locale: ${c}`); };

test('CSV exports stay formula safe when Excel splits on the other separator or on line breaks', async () => {
  const { historyCSV } = await import('../site/calib.js');
  const { certCSV, formulaSafe: certSafe } = await import('../site/certificate-template/cert.js');
  const bad = ['a;=HYPERLINK(CHAR(104));b', 'a;"=1+1', 'a; "" @SUM(A1)', 'a,"-2+3', 'a,=1+1', 'a; @SUM(A1)', 'a\n=cmd|calc!A1', 'x\r\n+1+cmd|calc!A1', 'a;\t-cmd|calc!A1'];
  const list = bad.map((s, k) => ({ id: `ID${k}`, description: s, location: s, owner: s, last: '2026-01-01', interval: 12, unit: 'months',
    history: [{ date: '2026-01-01', asFound: s, asLeft: s, cert: s, by: s }] }));
  noForeignFormula(toCSV(list, '2026-12-30'));
  noForeignFormula(historyCSV(list));
  const s = buildSchedule(list, '2026-12-30', 12);
  for (const sep of [',', ';']) noForeignFormula(scheduleCSV(s, sep), sep);
  noForeignFormula(certCSV({ instrument: bad[0], notes: bad[3], technician: bad[1] }));
  for (const v of bad) assert.equal(certSafe(v), formulaSafe(v));
  // Text that is not a formula is left alone.
  for (const v of ['0-10 mm', 'a=b', 'Pass; in tolerance', 'QA Lab, room 2']) assert.equal(formulaSafe(v), v);
});
