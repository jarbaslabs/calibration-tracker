import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  detectDelimiter, parseCSV, guessMapping, mappingComplete, parseDate, detectDateOrder, parseInterval,
  addInterval, nextDue, statusOf, summarize, importRows, mergeById, recordCalibration, toCSV, toICS, foldLine, icsDate, intervalText, STATUS_TEXT,
} from '../site/calib.js';

test('delimiter detection', () => {
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a\tb\tc'), '\t');
  assert.equal(detectDelimiter('"x;y",b,c'), ',');
});

test('CSV parsing: quotes, doubled quotes, newlines, CRLF, BOM, blank rows', () => {
  const rows = parseCSV('﻿ID,Desc\r\nA1,"Caliper, 150 mm"\r\n\r\nA2,"He said ""hi""\nsecond line"\r\n');
  assert.deepEqual(rows, [['ID', 'Desc'], ['A1', 'Caliper, 150 mm'], ['A2', 'He said "hi"\nsecond line']]);
  assert.deepEqual(parseCSV('a;b\n1;"2;3"'), [['a', 'b'], ['1', '2;3']]);
  assert.deepEqual(parseCSV('a,b\n1,'), [['a', 'b'], ['1', '']]);
});

test('header mapping', () => {
  const m = guessMapping(['Gage ID', 'Description', 'Location', 'Last Calibration Date', 'Frequency', 'Unit', 'Responsible']);
  assert.deepEqual(m, { id: 0, description: 1, location: 2, last: 3, interval: 4, unit: 5, owner: 6, asFound: -1, asLeft: -1, cert: -1, by: -1 });
  assert.ok(mappingComplete(m));
  const bad = guessMapping(['foo', 'bar']);
  assert.equal(mappingComplete(bad), false);
});

test('date parsing in common formats', () => {
  assert.equal(parseDate('2026-03-05'), '2026-03-05');
  assert.equal(parseDate('2026/3/5'), '2026-03-05');
  assert.equal(parseDate('03/05/2026', 'mdy'), '2026-03-05');
  assert.equal(parseDate('03/05/2026', 'dmy'), '2026-05-03');
  assert.equal(parseDate('31.12.2026', 'dmy'), '2026-12-31');
  assert.equal(parseDate('12/31/26', 'mdy'), '2026-12-31');
  assert.equal(parseDate('5 Mar 2026'), '2026-03-05');
  assert.equal(parseDate('March 5, 2026'), '2026-03-05');
  assert.equal(parseDate('46036'), '2026-01-14'); // Excel serial
  assert.equal(parseDate('2026-02-30'), null);
  assert.equal(parseDate('13/13/2026', 'mdy'), null);
  assert.equal(parseDate(''), null);
  assert.equal(parseDate('soon'), null);
});

test('date order detection', () => {
  assert.equal(detectDateOrder(['2026-01-01']), 'iso');
  assert.equal(detectDateOrder(['01/02/2026', '12/25/2026']), 'mdy');
  assert.equal(detectDateOrder(['01/02/2026', '25/12/2026']), 'dmy');
  assert.equal(detectDateOrder(['01/02/2026', '03/04/2026']), 'ambiguous');
});

test('interval parsing', () => {
  assert.deepEqual(parseInterval('12'), { n: 12, unit: 'months' });
  assert.deepEqual(parseInterval('90', 'days'), { n: 90, unit: 'days' });
  assert.deepEqual(parseInterval('6m'), { n: 6, unit: 'months' });
  assert.deepEqual(parseInterval('365 days'), { n: 365, unit: 'days' });
  assert.deepEqual(parseInterval('1 year'), { n: 12, unit: 'months' });
  assert.deepEqual(parseInterval('2 weeks'), { n: 14, unit: 'days' });
  assert.deepEqual(parseInterval('Annual'), { n: 12, unit: 'months' });
  assert.deepEqual(parseInterval('12', 'Months'), { n: 12, unit: 'months' });
  assert.equal(parseInterval('0'), null);
  assert.equal(parseInterval('often'), null);
});

test('month intervals clamp at month ends, days are exact', () => {
  assert.equal(addInterval('2026-01-31', 1, 'months'), '2026-02-28');
  assert.equal(addInterval('2027-01-31', 1, 'months'), '2027-02-28');
  assert.equal(addInterval('2028-01-31', 1, 'months'), '2028-02-29');
  assert.equal(addInterval('2026-08-31', 6, 'months'), '2027-02-28');
  assert.equal(addInterval('2026-05-15', 12, 'months'), '2027-05-15');
  assert.equal(addInterval('2026-11-30', 3, 'months'), '2027-02-28');
  assert.equal(addInterval('2026-12-15', 1, 'months'), '2027-01-15');
  assert.equal(addInterval('2026-12-01', 90, 'days'), '2027-03-01');
  assert.equal(addInterval('2028-02-28', 1, 'days'), '2028-02-29');
});

test('status buckets', () => {
  const today = '2026-12-30';
  const mk = (last, interval, unit = 'days') => ({ id: 'x', last, interval, unit });
  assert.equal(statusOf(mk('2026-12-01', 28), today), 'overdue'); // due 12-29
  assert.equal(statusOf(mk('2026-12-01', 29), today), 'due30');   // due today
  assert.equal(statusOf(mk('2026-12-30', 30), today), 'due30');
  assert.equal(statusOf(mk('2026-12-30', 31), today), 'due60');
  assert.equal(statusOf(mk('2026-12-30', 90), today), 'due90');
  assert.equal(statusOf(mk('2026-12-30', 91), today), 'ok');
  assert.equal(statusOf({ id: 'y', last: null, interval: 12 }, today), 'unknown');
  const s = summarize([mk('2026-12-01', 28), mk('2026-12-30', 91)], today);
  assert.equal(s.overdue, 1); assert.equal(s.ok, 1); assert.equal(s.total, 2);
});

test('import rows from the template file', () => {
  const text = readFileSync(new URL('../site/calibration-log-template.csv', import.meta.url), 'utf8');
  const rows = parseCSV(text);
  const { items, errors } = importRows(rows, guessMapping(rows[0]));
  assert.deepEqual(errors, []);
  assert.equal(items.length, 3);
  assert.deepEqual(items[2], { id: 'CAL-003', description: 'Torque wrench 20-100 Nm', location: 'Assembly', owner: 'Maintenance',
    last: '2026-11-01', interval: 90, unit: 'days', history: [{ date: '2026-11-01', asFound: '', asLeft: '', cert: '', by: '' }] });
  assert.equal(nextDue(items[0]), '2027-01-15');
});

test('import reports bad rows and honours DD/MM order', () => {
  const rows = parseCSV('Tag;Last cal;Interval\nA;31/01/2026;1\n;01/01/2026;12\nB;later;12\nC;01/02/2026;sometimes');
  const { items, errors } = importRows(rows, guessMapping(rows[0]), { dateOrder: 'dmy' });
  assert.equal(items[0].last, '2026-01-31');
  assert.equal(nextDue(items[0]), '2026-02-28');
  assert.equal(items.length, 3);
  assert.deepEqual(errors.map((e) => e.line), [3, 4, 5]);
});

test('merge and record calibration', () => {
  const merged = mergeById([{ id: 'A', owner: 'Q', last: '2026-01-01' }], [{ id: 'A', last: '2026-06-01' }, { id: 'B' }]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].owner, 'Q');
  assert.equal(merged[0].last, '2026-06-01');
  const r = recordCalibration({ id: 'A', last: '2026-01-01', interval: 12, unit: 'months', history: ['2026-01-01'] }, '2026-12-30');
  assert.equal(r.last, '2026-12-30');
  assert.deepEqual(r.history.map((h) => h.date), ['2026-01-01', '2026-12-30']);
  assert.equal(nextDue(r), '2027-12-30');
});

test('CSV export round-trips', () => {
  const list = [{ id: 'A,1', description: 'Says "hi"', location: '', owner: 'Q', last: '2026-01-31', interval: 1, unit: 'months' }];
  const csv = toCSV(list, '2026-12-30');
  assert.match(csv, /^ID,Description/);
  const rows = parseCSV(csv);
  assert.deepEqual(rows[0].slice(8, 10), ['Status', 'Status code']);
  assert.deepEqual(rows[0].slice(-4), ['As found', 'As left', 'Certificate no.', 'Calibrated by']);
  assert.deepEqual(rows[1], ['A,1', 'Says "hi"', '', '2026-01-31', '1', 'months', 'Q', '2026-02-28', 'Overdue', 'overdue', '', '', '', '']);
  const back = importRows(rows, guessMapping(rows[0])).items[0];
  assert.equal(back.id, 'A,1');
  assert.equal(nextDue(back), '2026-02-28');
});

test('ICS: valid structure, all-day events, escaping, folding', () => {
  const list = [
    { id: 'CAL-1', description: 'Caliper; 150, mm', location: 'Lab', owner: 'Q', last: '2026-01-31', interval: 1, unit: 'months' },
    { id: 'CAL-2', last: null, interval: 12, unit: 'months' },
  ];
  const ics = toICS(list, new Date('2026-12-30T12:00:00Z'), '2026-01-01');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(ics, /DTSTART;VALUE=DATE:20260228/);
  assert.match(ics, /DTEND;VALUE=DATE:20260301/);
  assert.match(ics, /DTSTAMP:20261230T120000Z/);
  assert.match(ics, /Caliper\\; 150\\, mm/);
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  const long = 'DESCRIPTION:' + 'é'.repeat(100);
  const folded = foldLine(long);
  assert.equal(folded.split('\r\n ').join(''), long);
});

test('ICS: overdue items go on today, flagged OVERDUE, with a same-day reminder', () => {
  const list = [
    { id: 'OLD', last: '2025-01-15', interval: 12, unit: 'months' },
    { id: 'NEW', last: '2026-12-01', interval: 1, unit: 'months' },
  ];
  const ics = toICS(list, new Date('2026-12-30T12:00:00Z'), '2026-12-30');
  const [, old, neu] = ics.split('BEGIN:VEVENT');
  const unfold = (t) => t.replace(/\r\n /g, '');
  assert.match(old, /DTSTART;VALUE=DATE:20261230/);
  assert.match(unfold(old), /SUMMARY:OVERDUE calibration \(was due 2026-01-15\): OLD/);
  assert.match(old, /TRIGGER:PT9H/);
  assert.doesNotMatch(old, /TRIGGER:-P7D/);
  assert.match(neu, /DTSTART;VALUE=DATE:20270101/);
  assert.match(neu, /SUMMARY:Calibration due: NEW/);
  assert.match(unfold(neu), /Interval: 1 month\\n|Interval: 1 month\r/);
  assert.equal(icsDate('2026-01-01', '2026-12-30').overdue, true);
  assert.deepEqual(icsDate('2027-01-01', '2026-12-30'), { date: '2027-01-01', overdue: false });
});

test('intervalText is singular for 1', () => {
  assert.equal(intervalText(1, 'months'), '1 month');
  assert.equal(intervalText(12, 'months'), '12 months');
  assert.equal(intervalText(1, 'days'), '1 day');
  assert.equal(intervalText(90, 'days'), '90 days');
  assert.equal(intervalText(null, 'months'), '');
  assert.equal(STATUS_TEXT.due30, 'Due within 30 days');
});

test('lists saved by older versions with the interval as text still compute due dates', () => {
  assert.equal(nextDue({ last: '2026-01-15', interval: '12', unit: 'months' }), '2027-01-15');
  assert.equal(nextDue({ last: '2026-01-31', interval: '1' }), '2026-02-28');
  assert.equal(statusOf({ last: '2025-06-01', interval: '12', unit: 'months' }, '2026-12-30'), 'overdue');
});

test('.ics escapes semicolons in text', () => {
  const ics = toICS([{ id: 'M1', description: 'Mic; 0-25', last: '2026-11-01', interval: 12, unit: 'months' }], new Date('2026-12-30T12:00:00Z'), '2026-12-30');
  assert.match(ics, /SUMMARY:Calibration due: M1 Mic\\; 0-25/);
});
