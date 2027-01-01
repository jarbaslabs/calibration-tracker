import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeDue, endOfMonth, normalizeInterval, describeDays, parseBatch, batchToCSV, dueICS } from '../site/due-date-calculator/due.js';

test('month overflow clamps: Jan 31 + 1 month', () => {
  assert.equal(computeDue({ last: '2027-01-31', n: 1, unit: 'months' }).due, '2027-02-28');
  assert.equal(computeDue({ last: '2028-01-31', n: 1, unit: 'months' }).due, '2028-02-29');
  assert.equal(computeDue({ last: '2026-08-31', n: 1, unit: 'months' }).due, '2026-09-30');
});

test('leap year: Feb 29 + 1 year and + 4 years', () => {
  assert.equal(computeDue({ last: '2024-02-29', n: 1, unit: 'years' }).due, '2025-02-28');
  assert.equal(computeDue({ last: '2024-02-29', n: 4, unit: 'years' }).due, '2028-02-29');
  assert.equal(computeDue({ last: '2024-02-29', n: 365, unit: 'days' }).due, '2025-02-28');
});

test('round to end of month', () => {
  assert.equal(endOfMonth('2026-02-03'), '2026-02-28');
  assert.equal(endOfMonth('2028-02-03'), '2028-02-29');
  assert.equal(computeDue({ last: '2026-03-10', n: 6, unit: 'months', monthEnd: true }).due, '2026-09-30');
  assert.equal(computeDue({ last: '2026-12-15', n: 12, unit: 'months', monthEnd: true }).due, '2027-12-31');
});

test('weeks and days', () => {
  assert.deepEqual(normalizeInterval(2, 'weeks'), { n: 14, unit: 'days' });
  assert.equal(computeDue({ last: '2026-12-25', n: 2, unit: 'weeks' }).due, '2027-01-08');
  assert.equal(computeDue({ last: '2026-12-30', n: 90, unit: 'days' }).due, '2027-03-30');
  assert.equal(normalizeInterval(0, 'days'), null);
  assert.equal(computeDue({ last: '2026-01-01', n: 1, unit: 'decades' }), null);
});

test('days left, overdue, reminder and grace', () => {
  const up = computeDue({ last: '2026-01-15', n: 12, unit: 'months', remindDays: 30, today: '2026-12-30' });
  assert.equal(up.due, '2027-01-15');
  assert.equal(up.daysLeft, 16);
  assert.equal(up.status, 'upcoming');
  assert.equal(up.reminder, '2026-12-16');
  const late = computeDue({ last: '2025-12-01', n: 12, unit: 'months', today: '2026-12-30' });
  assert.equal(late.daysLeft, -29);
  assert.equal(late.status, 'overdue');
  assert.equal(describeDays(late.daysLeft), '29 days overdue');
  assert.equal(describeDays(1), '1 day left');
  assert.equal(describeDays(0), 'Due today');
  const grace = computeDue({ last: '2025-12-20', n: 12, unit: 'months', graceDays: 14, today: '2026-12-30' });
  assert.equal(grace.status, 'grace');
  assert.equal(grace.graceEnd, '2027-01-03');
  assert.equal(computeDue({ last: '2025-12-30', n: 1, unit: 'years', today: '2026-12-30' }).status, 'due-today');
});

test('batch parsing: header skipped, units, DD/MM detection, errors, sorting', () => {
  const text = 'ID,Last,Interval\nCAL-002,2026-06-30,6 months\nCAL-001,2026-01-15,12\nTW-9,2026-12-01,2 weeks\nBAD,soon,12\nX,2026-01-01,often\n';
  const { rows, errors } = parseBatch(text, { today: '2026-12-30' });
  assert.deepEqual(rows.map((r) => [r.id, r.due]), [['CAL-002', '2026-12-30'], ['TW-9', '2026-12-15'], ['CAL-001', '2027-01-15']].sort((a, b) => a[1].localeCompare(b[1])));
  assert.equal(rows.find((r) => r.id === 'TW-9').daysLeft, -15);
  assert.equal(errors.length, 2);
  assert.match(errors[0].reason, /date "soon"/);
  assert.match(errors[1].reason, /interval "often"/);
  const dmy = parseBatch('A;25/01/2026;1 year\nB;03/02/2026;6', {});
  assert.equal(dmy.dateOrder, 'dmy');
  assert.equal(dmy.rows.find((r) => r.id === 'B').due, '2026-08-03');
  const tabs = parseBatch('G1\t2026-01-31\t1\tmonths', { monthEnd: true });
  assert.equal(tabs.rows[0].due, '2026-02-28');
  const csv = batchToCSV(rows);
  assert.ok(csv.startsWith('ID,Last calibration,Interval,Unit,Due date,Days left\r\n'));
  assert.equal(csv.trim().split('\r\n').length, 4);
});

test('ICS for one due date has an all-day event and the reminder', () => {
  const ics = dueICS({ due: '2027-01-15', title: 'Calibration due: CAL-001', remindDays: 14, now: new Date('2026-12-30T12:00:00Z') });
  assert.match(ics, /DTSTART;VALUE=DATE:20270115\r\n/);
  assert.match(ics, /DTEND;VALUE=DATE:20270116\r\n/);
  assert.match(ics, /TRIGGER:-P14D/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.doesNotMatch(dueICS({ due: '2027-01-15' }), /VALARM/);
});

test('ICS for a past due date goes on today, flagged OVERDUE', () => {
  const ics = dueICS({ due: '2026-11-30', title: 'Calibration due: GA-011', remindDays: 7, now: new Date('2026-12-30T12:00:00Z'), today: '2026-12-30' });
  const un = ics.replace(/\r\n /g, '');
  assert.match(un, /DTSTART;VALUE=DATE:20261230\r\n/);
  assert.match(un, /SUMMARY:OVERDUE \(was due 2026-11-30\): Calibration due: GA-011/);
  assert.match(un, /TRIGGER:PT9H/);
  assert.doesNotMatch(un, /20261130/);
  const future = dueICS({ due: '2027-01-15', title: 'X', today: '2026-12-30' });
  assert.match(future, /DTSTART;VALUE=DATE:20270115/);
  assert.doesNotMatch(future, /OVERDUE/);
});

test('page: keyword in title and H1, canonical, JSON-LD parses, no external scripts', () => {
  const html = readFileSync(new URL('../site/due-date-calculator/index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>Calibration Due Date Calculator \(interval, month-end, grace\) \| Jarbas Labs<\/title>/);
  assert.match(html, /<h1>Calibration due date calculator<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/jarbaslabs.dev\/calibration\/due-date-calculator\/"/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const types = ld.flatMap((x) => x['@graph'] || [x]).map((x) => x['@type']);
  assert.ok(types.includes('WebApplication') && types.includes('FAQPage'));
  const live = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(live, /<script[^>]+src="https?:/);
});

test('hostile huge numbers: interval capped at 100 years, reminder/grace capped, .ics never has NaN or 1e+21', () => {
  for (const [n, unit] of [['1e12', 'days'], ['999999999', 'days'], ['1e20', 'months'], ['101', 'years'], ['36526', 'days'], ['1e308', 'weeks']]) {
    assert.equal(computeDue({ last: '2026-01-31', n, unit, today: '2027-01-01' }), null, `${n} ${unit}`);
  }
  assert.equal(computeDue({ last: '2026-01-31', n: 100, unit: 'years' }).due, '2126-01-31');
  const r = computeDue({ last: '2026-01-31', n: 12, unit: 'months', remindDays: '1e21', graceDays: '1e300', today: '2026-06-01' });
  assert.doesNotMatch(JSON.stringify(r), /NaN/);
  const ics = dueICS({ due: r.due, title: 'x', remindDays: '1e21', today: '2026-06-01' });
  assert.doesNotMatch(ics, /NaN|e\+/);
});
