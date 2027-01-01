import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseList, monthWindow, buildSchedule, gridRows, scheduleCSV, scheduleICS, exampleText, listToText } from '../site/schedule-template/schedule.js';

const inst = (id, last, interval, unit = 'months', extra = {}) => ({ id, description: '', last, interval, unit, ...extra });
const dues = (s, id) => s.occurrences.filter((o) => o.item.id === id).map((o) => o.due);

test('window: 12 calendar months from the current month, across the year end', () => {
  const w = monthWindow('2026-12-30');
  assert.equal(w.length, 12);
  assert.equal(w[0].key, '2026-12');
  assert.equal(w[1].key, '2027-01');
  assert.equal(w[11].key, '2027-11');
  assert.equal(w[11].end, '2027-11-30');
  assert.equal(w[0].label, 'Dec 2026');
  assert.equal(monthWindow('2027-03-01')[11].end, '2028-02-29');
});

test('months: repeat dates land in the right months', () => {
  const s = buildSchedule([inst('A', '2026-10-15', 3)], '2026-12-30');
  assert.deepEqual(dues(s, 'A'), ['2027-01-15', '2027-04-15', '2027-07-15', '2027-10-15']);
  const jan = s.months.find((m) => m.key === '2027-01');
  assert.equal(jan.items.length, 1);
  assert.equal(s.months.find((m) => m.key === '2027-02').items.length, 0);
});

test('month end: Jan 31 monthly stays on month ends, no drift', () => {
  const s = buildSchedule([inst('M', '2027-01-31', 1)], '2027-01-31');
  assert.deepEqual(dues(s, 'M').slice(0, 4), ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
});

test('leap year: Feb 29 + 1 year, and monthly through a leap February', () => {
  assert.deepEqual(dues(buildSchedule([inst('L', '2024-02-29', 1, 'months', { interval: 12 })], '2024-12-01'), 'L'), ['2025-02-28']);
  const s = buildSchedule([inst('B', '2027-12-31', 2)], '2028-01-01');
  assert.equal(dues(s, 'B')[0], '2028-02-29');
});

test('intervals in days, months and years (years are read as months)', () => {
  const days = buildSchedule([inst('D', '2026-12-01', 90, 'days')], '2026-12-30');
  assert.deepEqual(dues(days, 'D'), ['2027-03-01', '2027-05-30', '2027-08-28', '2027-11-26']);
  const { items } = parseList('ID,Description,Last calibration,Interval\nY1,Scale,2026-06-10,1 year\nW2,Wrench,2026-12-20,2 weeks');
  assert.equal(items[0].interval, 12);
  assert.equal(items[1].unit, 'days');
  const s = buildSchedule(items, '2026-12-30');
  assert.deepEqual(dues(s, 'Y1'), ['2027-06-10']);
  assert.equal(dues(s, 'W2')[0], '2027-01-03');
  assert.equal(dues(s, 'W2').length, 24);
});

test('overdue: listed apart, later dates projected from today', () => {
  const s = buildSchedule([inst('O', '2025-11-01', 6), inst('T', '2026-06-30', 6)], '2026-12-30');
  assert.equal(s.overdue.length, 1);
  assert.equal(s.overdue[0].due, '2026-05-01');
  assert.equal(s.overdue[0].daysOverdue, 243);
  assert.deepEqual(dues(s, 'O'), ['2027-06-30']);
  assert.ok(s.occurrences.find((o) => o.item.id === 'O').projected);
  // Due exactly today is not overdue.
  assert.deepEqual(dues(s, 'T'), ['2026-12-30', '2027-06-30']);
  assert.equal(s.occurrences[0].daysLeft, 0);
  const g = gridRows(s);
  assert.equal(g[0].item.id, 'O');
  assert.equal(g[0].overdue, '2026-05-01');
  assert.equal(g[1].cells[0][0].due, '2026-12-30');
});

test('unscheduled items and the 1-day cap', () => {
  const s = buildSchedule([inst('N', null, 12), inst('Z', '2026-12-29', null), inst('E', '2026-12-30', 1, 'days')], '2026-12-30');
  assert.equal(s.unscheduled.length, 2);
  assert.equal(dues(s, 'E').length, 335); // 2026-12-31 .. 2027-11-30
});

test('parseList: header by name, headerless by position, DD/MM detection, errors', () => {
  const h = parseList('Gage ID;Name;Cal date;Frequency;Unit\nG1;Caliper;31/01/2026;6;months\nG2;Mic;15/03/2026;180;days');
  assert.equal(h.dateOrder, 'dmy');
  assert.equal(h.items[0].last, '2026-01-31');
  assert.equal(h.items[1].unit, 'days');
  const p = parseList('CAL-1\tCaliper\t2026-05-04\t12\nCAL-2\tScale\tbad date\t6');
  assert.equal(p.items.length, 2);
  assert.equal(p.items[0].description, 'Caliper');
  assert.equal(p.items[0].last, '2026-05-04');
  assert.ok(p.errors.some((e) => /date/.test(e.reason)));
  const three = parseList('X1,2026-01-10,12');
  assert.equal(three.items[0].interval, 12);
  assert.deepEqual(parseList('').items, []);
});

test('example list always shows overdue and due-soon items', () => {
  const { items, errors } = parseList(exampleText('2026-12-30'));
  assert.equal(errors.length, 0);
  const s = buildSchedule(items, '2026-12-30');
  assert.ok(s.overdue.length >= 1);
  assert.ok(s.occurrences.some((o) => o.daysLeft <= 30));
  assert.equal(s.unscheduled.length, 0);
});

test('CSV: header, overdue first, quoting, semicolon option', () => {
  const s = buildSchedule([inst('O', '2025-11-01', 6, 'months', { description: 'Caliper, digital' }), inst('A', '2026-10-15', 3)], '2026-12-30');
  const csv = scheduleCSV(s);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Month,Due date,ID,Description,Location,Owner,Last calibration,Interval,Status');
  assert.match(lines[1], /^2026-05,2026-05-01,O,"Caliper, digital",,,2025-11-01,6 months,Overdue 243 days$/);
  assert.equal(lines.length, 1 + 1 + 1 + 4);
  assert.ok(csv.endsWith('\r\n'));
  assert.match(scheduleCSV(s, ';').split('\r\n')[0], /^Month;Due date;ID/);
});

test('.ics: CRLF, all-day DTSTART, unique stable UIDs, folded lines, escaping', () => {
  const items = [inst('CAL-1', '2026-10-15', 3, 'months', { description: 'Caliper; 150 mm, digital' }), inst('CAL-1', '2026-10-15', 3), inst('OLD', '2025-01-01', 6)];
  const ics = scheduleICS(buildSchedule(items, '2026-12-30'), { remindDays: 10, now: new Date('2026-12-30T12:00:00Z') });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.doesNotMatch(ics.replace(/\r\n/g, ''), /\n/, 'only CRLF line breaks');
  const unfolded = ics.replace(/\r\n /g, '');
  const events = unfolded.split('BEGIN:VEVENT').length - 1;
  assert.equal(events, 4 + 4 + 1 + 1); // two CAL-1 rows, OLD overdue + 1 projected
  assert.equal((unfolded.match(/END:VEVENT/g) || []).length, events);
  const starts = [...unfolded.matchAll(/^DTSTART;VALUE=DATE:(\d{8})$/gm)];
  assert.equal(starts.length, events);
  assert.match(unfolded, /^DTSTART;VALUE=DATE:20270115\r\nDTEND;VALUE=DATE:20270116$/m);
  const uids = [...unfolded.matchAll(/^UID:(.+)$/gm)].map((m) => m[1]);
  assert.equal(new Set(uids).size, uids.length);
  assert.ok(uids.includes('CAL-1-20270115@calibration.jarbaslabs.dev'));
  assert.match(unfolded, /SUMMARY:Calibration due: CAL-1 Caliper\\; 150 mm\\, digital/);
  assert.match(unfolded, /SUMMARY:OVERDUE calibration \(was due 2025-07-01\): OLD/);
  // Overdue goes on today (2026-12-30), not on its past due date, and reminds that day.
  const old = unfolded.split('BEGIN:VEVENT').find((e) => /SUMMARY:OVERDUE/.test(e));
  assert.match(old, /DTSTART;VALUE=DATE:20261230/);
  assert.match(old, /TRIGGER:PT9H/);
  assert.doesNotMatch(unfolded, /DTSTART;VALUE=DATE:20250701/);
  assert.match(unfolded, /TRIGGER:-P10D/);
  assert.match(unfolded, /DTSTAMP:20261230T120000Z/);
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  const same = scheduleICS(buildSchedule(items, '2026-12-30'), { now: new Date('2027-01-05T00:00:00Z') });
  assert.deepEqual([...same.replace(/\r\n /g, '').matchAll(/^UID:(.+)$/gm)].map((m) => m[1]), uids, 'UIDs stable across exports');
  assert.doesNotMatch(scheduleICS(buildSchedule(items, '2026-12-30'), { remindDays: 0 }), /TRIGGER:-P/);
});

const html = readFileSync(new URL('../site/schedule-template/index.html', import.meta.url), 'utf8');

test('page: title, H1, canonical, JSON-LD (WebApplication price 0 + FAQPage matching the visible FAQ)', () => {
  assert.match(html, /<title>Calibration Schedule Template for Instruments \(Excel, free\) \| Jarbas Labs<\/title>/);
  assert.match(html, /<h1>Calibration schedule template<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/jarbaslabs.dev\/calibration\/schedule-template\/"/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const nodes = ld.flatMap((x) => x['@graph'] || [x]);
  const app = nodes.find((x) => x['@type'] === 'WebApplication');
  assert.equal(app.offers.price, '0');
  const faq = nodes.find((x) => x['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 5 && faq.mainEntity.length <= 6);
  const visible = [...html.matchAll(/<summary>([^<]+)<\/summary>/g)].map((m) => m[1]);
  assert.deepEqual(faq.mainEntity.map((q) => q.name), visible);
  assert.match(html, /cloudflareinsights\.com\/beacon\.min\.js/);
  assert.match(html, /href="\.\.\/"/, 'CTA to the tracker');
  assert.match(html, /@media print[\s\S]*size: landscape/);
  const live = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(live, /<script[^>]+src="https?:/);
  for (const id of ['list', 'file', 'order', 'go', 'example', 'tracker', 'summary', 'msg', 'ics', 'remind', 'csv', 'sep', 'print', 'grid']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
});

test('no leaks: no local paths, no e-mail addresses, no domains other than ours', () => {
  const files = ['index.html', 'page.js', 'schedule.js'].map((f) => readFileSync(new URL(`../site/schedule-template/${f}`, import.meta.url), 'utf8'));
  for (const text of files) {
    assert.doesNotMatch(text, /\/Users\/|\/home\/|[A-Z]:\\\\/);
    assert.doesNotMatch(text, /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/);
    const hosts = [...text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase());
    for (const h of hosts) assert.ok(h === 'jarbaslabs.dev' || h === 'schema.org' || h === 'static.cloudflareinsights.com' || h === 'www.w3.org', h); // w3.org: SVG favicon namespace only
  }
});

test('sitemap entry and footer links', () => {
  const sitemap = readFileSync(new URL('../site/sitemap-entry.xml', import.meta.url), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/jarbaslabs.dev\/calibration\/schedule-template\/<\/loc>/);
  for (const p of ['index.html', 'due-date-calculator/index.html', 'sticker-generator/index.html', 'excel-due-date-formula/index.html', 'log-template/index.html']) {
    const page = readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');
    assert.match(page, /schedule-template\//, p);
  }
});

test('tracker list goes into the box as text that parses back to the same instruments', () => {
  const list = [
    { id: 'GA-001', description: 'Caliper, 150 mm', location: 'Cell 2', owner: 'Ana', last: '2026-10-31', interval: 1, unit: 'months' },
    { id: 'TH-2', description: 'Probe "A"', location: '', owner: '', last: '2026-12-01', interval: 90, unit: 'days' },
    { id: 'BL-001', description: 'Gauge block set', location: '', owner: '', last: null, interval: null, unit: 'months' },
  ];
  const text = listToText(list);
  assert.match(text, /^ID,Description,Location,Last calibration,Interval,Unit,Owner\n/);
  const { items, errors } = parseList(text);
  assert.equal(errors.length, 0);
  assert.deepEqual(items.map((i) => [i.id, i.description, i.location, i.owner, i.last, i.interval, i.unit]), [
    ['GA-001', 'Caliper, 150 mm', 'Cell 2', 'Ana', '2026-10-31', 1, 'months'],
    ['TH-2', 'Probe "A"', '', '', '2026-12-01', 90, 'days'],
    ['BL-001', 'Gauge block set', '', '', null, null, 'months'],
  ]);
  const s = buildSchedule(items, '2026-12-30');
  assert.equal(s.unscheduled.length, 1);
});

test('schedule page: example is a placeholder, tracker load writes the box, grid scrolls', () => {
  const html = readFileSync(new URL('../site/schedule-template/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../site/schedule-template/page.js', import.meta.url), 'utf8');
  assert.match(html, /<textarea id="list"[^>]*><\/textarea>/);
  assert.match(html, />Load example<\/button>/);
  assert.match(html, /<div id="grid" class="table-wrap"/);
  assert.match(html, /#grid \{ overflow-x: auto/);
  assert.match(js, /\$\('list'\)\.placeholder = exampleText/);
  assert.match(js, /\$\('list'\)\.value = listToText\(list\)/);
  assert.doesNotMatch(js, /^\$\('list'\)\.value = exampleText\(today\);$/m);
});

test('hostile reminder days (1e21) are capped: .ics has no 1e+21 trigger', async () => {
  const m = await import('../site/schedule-template/schedule.js');
  const { items } = m.parseList('CAL-1,Caliper,2026-01-15,12 months', { order: 'auto' });
  const ics = m.scheduleICS(m.buildSchedule(items, '2026-06-02', 12), { remindDays: '1e21' });
  assert.doesNotMatch(ics, /e\+|NaN/);
  assert.match(ics, /TRIGGER:-P36525D/);
});
