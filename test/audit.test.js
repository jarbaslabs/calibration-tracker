import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseCSV, guessMapping, importRows, mergeById, recordCalibration, normalizeItem, latestRecord, toCSV, historyCSV,
  stickerCSV, nextDue, addInterval, unitKey,
} from '../site/calib.js';
import { parseBatch } from '../site/sticker-generator/sticker.js';
import { scheduleCSV, buildSchedule } from '../site/schedule-template/schedule.js';

const at = (h, name) => h.indexOf(name);

test('audit header variants are recognised', () => {
  const cases = [
    [['ID', 'Last cal', 'Interval', 'As found', 'As left', 'Certificate no.', 'Calibrated by'], [3, 4, 5, 6]],
    [['ID', 'Last cal', 'Interval', 'As-found', 'As-left', 'Cert no', 'Technician'], [3, 4, 5, 6]],
    [['ID', 'Last cal', 'Interval', 'Found', 'Left', 'Certificate', 'Performed by'], [3, 4, 5, 6]],
    [['ID', 'Last cal', 'Interval', 'As Found Condition', 'As Left Condition', 'Certificate number', 'Calibrated By']],
  ];
  for (const [h, want = [3, 4, 5, 6]] of cases) {
    const m = guessMapping(h);
    assert.deepEqual([m.asFound, m.asLeft, m.cert, m.by], want, h.join('|'));
    assert.equal(m.id, 0);
  }
});

test('"Days left" and "Next due" are not taken as audit fields; Certificate number is not the ID', () => {
  const m = guessMapping(['Next due', 'Days left', 'Last calibration', 'Interval', 'Certificate number', 'Tag']);
  assert.equal(m.asLeft, -1);
  assert.equal(m.cert, 4);
  assert.equal(m.id, 5);
});

for (const [file, sep] of [['calibration-log-template.csv', ','], ['calibration-log-template-semicolon.csv', ';']]) {
  test(`our own log template (${sep}) imports with all four audit fields`, () => {
    const rows = parseCSV(readFileSync(new URL(`../site/log-template/${file}`, import.meta.url), 'utf8'));
    const m = guessMapping(rows[0]);
    assert.equal(m.asFound, at(rows[0], 'As found'));
    assert.equal(m.asLeft, at(rows[0], 'As left'));
    assert.equal(m.cert, at(rows[0], 'Certificate no.'));
    assert.equal(m.by, at(rows[0], 'Calibrated by'));
    const { items, errors } = importRows(rows, m);
    assert.deepEqual(errors, []);
    const r = latestRecord(items[1]);
    assert.deepEqual(r, { date: '2026-06-30', asFound: 'Out of tolerance', asLeft: 'Adjusted, in tolerance', cert: 'C-2026-0630', by: 'Acme Metrology' });
    assert.equal(nextDue(items[1]), '2026-12-30');
  });
}

test('record calibration appends records with details and replaces a bare one on the same date', () => {
  let i = { id: 'A', last: '2026-01-01', interval: 12, unit: 'months', history: ['2026-01-01'] };
  i = recordCalibration(i, '2026-12-30', { asFound: ' Out ', asLeft: 'In', cert: 'C-9', by: 'Lab' });
  assert.equal(i.last, '2026-12-30');
  assert.deepEqual(i.history, [
    { date: '2026-01-01', asFound: '', asLeft: '', cert: '', by: '' },
    { date: '2026-12-30', asFound: 'Out', asLeft: 'In', cert: 'C-9', by: 'Lab' },
  ]);
  const again = recordCalibration({ ...i, history: [...i.history, { date: '2027-01-02' }] }, '2027-01-02', { cert: 'C-10' });
  assert.equal(again.history.filter((h) => h.date === '2027-01-02').length, 1);
  assert.equal(latestRecord(again).cert, 'C-10');
  const none = recordCalibration({ id: 'B', interval: 6 }, '2026-12-30');
  assert.equal(none.history.length, 1);
});

test('old saved data migrates: string history, text interval, capital units, missing fields', () => {
  const old = { id: ' CAL-1 ', last: '2026-01-15', interval: '12', unit: 'months', history: ['2025-01-15', '2026-01-15'] };
  const n = normalizeItem(old);
  assert.equal(n.id, 'CAL-1');
  assert.equal(n.interval, 12);
  assert.equal(n.history.length, 2);
  assert.equal(n.history[1].date, '2026-01-15');
  assert.equal(nextDue(n), '2027-01-15');
  assert.equal(normalizeItem({ id: 'X', last: '2026-01-01', interval: '90 days' }).unit, 'days');
  const d = normalizeItem({ id: 'D', last: '2026-01-01', interval: 90, unit: 'Days' });
  assert.equal(d.unit, 'days');
  assert.equal(nextDue(d), '2026-04-01');
  const bare = normalizeItem({ id: 'E' });
  assert.deepEqual([bare.last, bare.interval, bare.history], [null, null, []]);
  assert.equal(normalizeItem({ id: 'F', last: '2026-02-01' }).history.length, 1); // last date gets a record
  assert.equal(normalizeItem(null), null);
  assert.equal(normalizeItem({ description: 'no id' }), null);
  assert.equal(normalizeItem({ id: 'G', history: [null, 5, { date: 'garbage' }] }).history.length, 0);
});

test('"Days" with a capital letter is days, not months', () => {
  assert.equal(unitKey('Days'), 'days');
  assert.equal(unitKey('DAYS'), 'days');
  assert.equal(unitKey('Months'), 'months');
  assert.equal(addInterval('2026-01-01', 90, 'Days'), '2026-04-01');
  const rows = parseCSV('ID,Last cal,Interval,Unit\nA,2026-01-01,90,Days');
  assert.equal(nextDue(importRows(rows, guessMapping(rows[0])).items[0]), '2026-04-01');
  const rows2 = parseCSV('ID,Last cal,Interval\nA,2026-01-01,90');
  assert.equal(importRows(rows2, guessMapping(rows2[0]), { unitHint: 'Days' }).items[0].unit, 'days');
});

test('re-import keeps recorded history and does not duplicate the same date', () => {
  const rec = recordCalibration({ id: 'A', last: '2026-01-01', interval: 12, unit: 'months', history: [] }, '2026-06-01', { cert: 'C-1' });
  const rows = parseCSV('ID,Last cal,Interval\nA,2026-06-01,12');
  const merged = mergeById([rec], importRows(rows, guessMapping(rows[0])).items);
  assert.equal(merged[0].history.filter((h) => h.date === '2026-06-01').length, 1);
  assert.equal(latestRecord(merged[0]).cert, 'C-1');
});

test('CSV export carries the latest record; history CSV has one row per record; formulas neutralised', () => {
  let i = { id: 'A;1', description: '=HYPERLINK("x")', location: 'Lab', owner: 'Q', last: '2026-01-01', interval: 12, unit: 'months', history: [] };
  i = recordCalibration(i, '2026-01-01', { asFound: 'In', asLeft: 'In', cert: 'C-1', by: 'Lab A' });
  i = recordCalibration(i, '2026-12-01', { asFound: 'Out, adjusted', asLeft: '+0.01 mm', cert: '@C-2', by: 'Line "2"\nnight' });
  const rows = parseCSV(toCSV([i], '2026-12-30'));
  assert.deepEqual(rows[1].slice(-4), ['Out, adjusted', "'+0.01 mm", "'@C-2", 'Line "2"\nnight']);
  assert.equal(rows[1][0], 'A;1');
  assert.equal(rows[1][1], `'=HYPERLINK("x")`);
  const h = parseCSV(historyCSV([i, { id: 'B', history: [] }]));
  assert.deepEqual(h[0], ['ID', 'Description', 'Location', 'Calibration date', 'As found', 'As left', 'Certificate no.', 'Calibrated by']);
  assert.equal(h.length, 3);
  assert.deepEqual(h.slice(1).map((r) => r[3]), ['2026-01-01', '2026-12-01']);
  // The tracker export imports back with the audit fields.
  const back = importRows(rows, guessMapping(rows[0])).items[0];
  assert.equal(latestRecord(back).cert, '@C-2'); // export apostrophe undone on import
  assert.equal(latestRecord(back).by, 'Line "2"\nnight');
});

test('sticker handoff CSV is read by the sticker generator', () => {
  const list = [
    recordCalibration({ id: 'CAL-1', last: null, interval: 12, unit: 'months', owner: 'QA' }, '2026-06-30', { by: 'Acme Metrology' }),
    { id: 'TW-7', last: '2026-11-02', interval: 90, unit: 'days', owner: 'Maint', history: [] },
  ];
  const r = parseBatch(stickerCSV(list));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.labels.map((l) => [l.id, l.last, l.due, l.by]), [
    ['CAL-1', '2026-06-30', '2027-06-30', 'Acme Metrology'],
    ['TW-7', '2026-11-02', '2027-01-31', 'Maint'],
  ]);
});

test('schedule CSV quotes fields that contain the ; separator', () => {
  const s = buildSchedule([{ id: 'A;1', description: 'Caliper; 150', last: '2026-06-01', interval: 12, unit: 'months' }], '2026-12-30');
  const csv = scheduleCSV(s, ';');
  assert.match(csv, /"A;1"/);
  assert.match(csv, /"Caliper; 150"/);
  assert.equal(parseCSV(csv, ';')[1][2], 'A;1');
});
