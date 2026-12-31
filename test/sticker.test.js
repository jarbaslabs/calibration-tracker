import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { escapeHTML, formatDate, dueFrom, autoColor, resolveColor, parseBatch, labelHTML, SIZES, resolveLabel, VARIANTS } from '../site/sticker-generator/sticker.js';

test('escapeHTML escapes markup and quotes', () => {
  assert.equal(escapeHTML('<img src=x onerror="a()">&\''), '&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
  assert.equal(escapeHTML(null), '');
  assert.equal(escapeHTML(42), '42');
});

test('due date from last calibration and interval', () => {
  assert.equal(dueFrom('2026-01-15', '12'), '2027-01-15');
  assert.equal(dueFrom('2026-01-31', '1 month'), '2026-02-28');
  assert.equal(dueFrom('2026-01-01', '90 days'), '2026-04-01');
  assert.equal(dueFrom('2026-03-10', '1 year'), '2027-03-10');
  assert.equal(dueFrom('2026-03-10', '6', 'days'), '2026-03-16');
  assert.equal(dueFrom('2026-03-10', 'soon'), null);
  assert.equal(dueFrom('', '12'), null);
});

test('auto color by status', () => {
  const today = '2026-12-30';
  assert.equal(autoColor('2026-12-29', today), 'red');
  assert.equal(autoColor('2026-12-30', today), 'yellow');
  assert.equal(autoColor('2027-01-29', today), 'yellow');
  assert.equal(autoColor('2027-01-30', today), 'green');
  assert.equal(autoColor('2028-01-01', today, 'donotuse'), 'red');
  assert.equal(autoColor(null, today, 'oos'), 'red');
  assert.equal(autoColor('2028-01-01', today, 'due'), 'yellow');
  assert.equal(autoColor(null, today), 'green');
  assert.equal(resolveColor('red', '2028-01-01', today, 'calibrated'), 'red');
  assert.equal(resolveColor('auto', '2020-01-01', today, 'calibrated'), 'red');
});

test('formatDate', () => {
  assert.equal(formatDate('2026-03-07', 'iso'), '2026-03-07');
  assert.equal(formatDate('2026-03-07', 'mdy'), '03/07/2026');
  assert.equal(formatDate('2026-03-07', 'dmy'), '07/03/2026');
  assert.equal(formatDate('2026-03-07', 'dmonY'), '07-MAR-2026');
  assert.equal(formatDate(null), '');
});

test('batch CSV: header skipped, delimiters, errors per line', () => {
  const r = parseBatch('ID,Last calibration,Interval,By\nCAL-001,2026-01-15,12,QA Lab\nCAL-002,2026-06-30,6 months,\n,2026-01-01,12,x\nCAL-004,32/13/2026,12,x\nCAL-005,2026-01-01,often,x');
  assert.equal(r.labels.length, 2);
  assert.deepEqual(r.labels[0], { id: 'CAL-001', last: '2026-01-15', interval: '12', due: '2027-01-15', by: 'QA Lab', line: 2 });
  assert.equal(r.labels[1].due, '2026-12-30');
  assert.equal(r.errors.length, 3);
  assert.match(r.errors[0], /Line 4: missing/);
  assert.match(r.errors[1], /Line 5: cannot read the date/);
  assert.match(r.errors[2], /Line 6: cannot read the interval/);
});

test('batch CSV: no header, tabs, day-first dates detected', () => {
  const r = parseBatch('G1\t25/01/2026\t12\tAna\nG2\t03/02/2026\t90 days\tAna');
  assert.equal(r.dateOrder, 'dmy');
  assert.equal(r.labels[0].last, '2026-01-25');
  assert.equal(r.labels[1].last, '2026-02-03');
  assert.equal(r.labels[1].due, '2026-05-04');
  const us = parseBatch('G1;01/25/2026;12');
  assert.equal(us.labels[0].last, '2026-01-25');
  assert.deepEqual(parseBatch('  '), { labels: [], errors: [], dateOrder: 'mdy' });
});

test('labelHTML escapes every user field', () => {
  const html = labelHTML({ id: '<b>x</b>', last: '2026-01-15', due: '2027-01-15', by: '"Q&A"', note: '<script>' }, { color: 'red', size: '70x38', fmt: 'mdy' });
  assert.ok(!html.includes('<b>') && !html.includes('<script>'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && html.includes('&quot;Q&amp;A&quot;'));
  assert.ok(html.includes('c-red') && html.includes('sz-70x38') && html.includes('01/15/2027'));
  const dot = labelHTML({ id: 'G1', due: '2027-01-15' }, { size: 'dot', variant: 'donotuse', color: 'evil"' });
  assert.ok(dot.includes('DO NOT USE') && dot.includes('c-green') && dot.includes('DUE 2027-01-15'));
  assert.ok(SIZES['2x1'] && SIZES['70x38'] && SIZES.dot.round);
});

test('page: title, H1, canonical, JSON-LD parses, no external scripts', () => {
  const html = readFileSync(new URL('../site/sticker-generator/index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>Free Calibration Sticker &amp; Label Generator \(printable\) \| Jarbas Labs<\/title>/);
  assert.match(html, /<h1>Calibration sticker generator<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/sticker-generator\/">/);
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  const live = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!/<script[^>]+src="https?:/.test(live));
});

test('auto by status: overdue prints OVERDUE - DO NOT USE, no date is skipped, never green CALIBRATED', () => {
  const today = '2026-12-30';
  const over = resolveLabel({ id: 'GA-011', last: '2026-10-31', due: '2026-11-30' }, { colorChoice: 'auto', variant: 'calibrated', today });
  assert.deepEqual(over, { variant: 'overdue', color: 'red' });
  const html = labelHTML({ id: 'GA-011', last: '2026-10-31', due: '2026-11-30' }, { variant: over.variant, color: over.color });
  assert.ok(html.includes('OVERDUE \u2013 DO NOT USE') && html.includes('c-red') && !html.includes('CALIBRATED'));
  assert.equal(VARIANTS.overdue, 'OVERDUE \u2013 DO NOT USE');
  const none = resolveLabel({ id: 'BL-001', last: null, due: null }, { colorChoice: 'auto', variant: 'calibrated', today });
  assert.deepEqual(none, { skip: 'BL-001 skipped: no calibration date' });
  assert.ok(resolveLabel({ id: 'X', last: null, due: null }, { colorChoice: 'green', variant: 'due', today }).skip);
  assert.deepEqual(resolveLabel({ id: 'X', last: null, due: null }, { colorChoice: 'auto', variant: 'oos', today }), { variant: 'oos', color: 'red' });
  assert.deepEqual(resolveLabel({ id: 'OK', last: '2026-12-01', due: '2027-12-01' }, { colorChoice: 'auto', variant: 'calibrated', today }), { variant: 'calibrated', color: 'green' });
  // A fixed color keeps the chosen label type.
  assert.deepEqual(resolveLabel({ id: 'GA-011', last: '2026-10-31', due: '2026-11-30' }, { colorChoice: 'yellow', variant: 'calibrated', today }), { variant: 'calibrated', color: 'yellow' });
});

test('batch CSV: the tracker export is matched by header name', () => {
  const csv = 'ID,Description,Location,Last calibration,Interval,Unit,Owner,Next due,Status,Status code\r\n'
    + 'GA-010,Caliper,Cell 1,2026-12-30,12,months,Ana,2027-12-30,OK,ok\r\n'
    + 'GA-020,Probe,,2026-12-01,90,days,,2027-03-01,Due in 61-90 days,due90\r\n'
    + 'BL-001,Blocks,,,,months,,,No date or interval,unknown\r\n';
  const r = parseBatch(csv);
  assert.deepEqual(r.errors, []);
  assert.equal(r.labels.length, 3);
  assert.deepEqual(r.labels[0], { id: 'GA-010', last: '2026-12-30', interval: '12 months', due: '2027-12-30', by: 'Ana', line: 2 });
  assert.equal(r.labels[1].due, '2027-03-01');
  assert.equal(r.labels[2].last, null);
  const byCol = parseBatch('Instrument,Owner,Calibrated by,Cal date,Frequency\nM-1,Bob,Acme Lab,2026-06-30,6 months');
  assert.equal(byCol.labels[0].by, 'Acme Lab');
  assert.equal(byCol.labels[0].due, '2026-12-30');
});

test('batch CSV: an error is shown when nothing parses', () => {
  const r = parseBatch('ID,Last calibration,Interval\n,2026-01-01,12\nX,someday,12');
  assert.equal(r.labels.length, 0);
  assert.ok(r.errors.some((e) => /No labels/.test(e)));
});
