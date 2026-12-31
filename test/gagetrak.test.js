import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { mapHeaders, convertExport, intervalBetween, trackerCSV, EXAMPLE } from '../site/gagetrak-alternative/gagetrak.js';
import { parseCSV, guessMapping, importRows } from '../site/calib.js';

const byId = (r, id) => r.items.find((i) => i.id === id);

test('maps typical GAGEtrak headers in any order', () => {
  const m = mapHeaders(['Next Due Date', 'Frequency Units', 'Gage ID', 'Calibration Frequency', 'Last Calibration Date', 'Description', 'Gage SN', 'Current Location', 'Responsible']);
  assert.deepEqual([m.nextDue, m.unit, m.id, m.interval, m.last, m.description, m.serial, m.location, m.owner], [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const v = mapHeaders(['Gage No.', 'Gage Description', 'Last Cal Date', 'Cal Freq', 'Freq Units', 'Next Cal Due']);
  assert.deepEqual([v.id, v.description, v.last, v.interval, v.unit, v.nextDue], [0, 1, 2, 3, 4, 5]);
});

test('example export converts every gage with derived fields', () => {
  const r = convertExport(EXAMPLE);
  assert.equal(r.items.length, 5);
  assert.equal(r.errors.length, 0);
  assert.deepEqual(byId(r, 'CAL-0001'), { id: 'CAL-0001', description: '0-6 in digital caliper', location: 'QC Lab', owner: 'M. Ortiz', last: '2026-03-15', interval: 12, unit: 'months', history: [{ date: '2026-03-15', asFound: '', asLeft: '', cert: '', by: '' }] });
  assert.equal(byId(r, 'PG-0031').interval, 12); // 1 Years -> 12 months
  assert.equal(byId(r, 'TW-0112').last, '2026-10-22'); // next due 2027-01-20 minus 90 days
  assert.deepEqual([byId(r, 'RG-0204').interval, byId(r, 'RG-0204').unit], [6, 'months']); // from last -> next due
  assert.equal(byId(r, 'RG-0204').description, 'Thread ring gage 1/2"-13 UNC GO');
  assert.ok(r.notes.some((n) => /no last calibration/.test(n)));
  assert.ok(r.notes.some((n) => /no frequency/.test(n)));
});

test('interval from dates: month ends and days', () => {
  assert.deepEqual(intervalBetween('2026-01-31', '2026-02-28'), { n: 1, unit: 'months' });
  assert.deepEqual(intervalBetween('2026-01-10', '2026-04-10'), { n: 3, unit: 'months' });
  assert.deepEqual(intervalBetween('2026-01-10', '2026-02-14'), { n: 35, unit: 'days' });
  assert.equal(intervalBetween('2026-02-01', '2026-01-01'), null);
});

test('weeks, day/month dates, semicolons and serial fallback', () => {
  const txt = 'Gage SN;Description;Last Calibration Date;Calibration Frequency;Frequency Units\nS-1;Scale;25/12/2026;2;Weeks\nS-2;Thermo;13/01/2026;1;Years\n';
  const r = convertExport(txt);
  assert.equal(r.dateOrder, 'dmy');
  assert.deepEqual([byId(r, 'S-1').last, byId(r, 'S-1').interval, byId(r, 'S-1').unit], ['2026-12-25', 14, 'days']);
  assert.equal(byId(r, 'S-2').interval, 12);
});

test('ambiguous dates default to US and say so; user can force dmy', () => {
  const txt = 'Gage ID,Last Calibration Date,Calibration Frequency,Frequency Units\nA,03/04/2026,12,Months\n';
  const r = convertExport(txt);
  assert.equal(byId(r, 'A').last, '2026-03-04');
  assert.ok(r.notes.some((n) => /month\/day/.test(n)));
  assert.equal(byId(convertExport(txt, { dateOrder: 'dmy' }), 'A').last, '2026-04-03');
});

test('errors: missing ID, bad date, bad frequency, duplicates, missing columns', () => {
  const r = convertExport('Gage ID,Last Calibration Date,Calibration Frequency,Frequency Units\n,01/01/2026,12,Months\nB,99/99/2026,12,Months\nC,01/01/2026,often,\nD,01/01/2026,6,Months\nD,02/01/2026,6,Months\n');
  const reasons = r.errors.map((e) => `${e.line}:${e.reason}`);
  assert.ok(reasons.some((x) => x.startsWith('2:missing')));
  assert.ok(reasons.some((x) => x.startsWith('3:could not read date')));
  assert.ok(reasons.some((x) => x.startsWith('4:could not read frequency')));
  assert.ok(reasons.some((x) => x.startsWith('6:duplicate')));
  assert.equal(r.items.filter((i) => i.id === 'D').length, 1);
  assert.equal(byId(r, 'D').last, '2026-02-01');
  assert.match(convertExport('Description,Location\nx,y\n').errors[0].reason, /Gage ID/);
  assert.match(convertExport('Gage ID,Description\nA,x\n').errors[0].reason, /Last Calibration Date/);
  assert.equal(convertExport('').items.length, 0);
});

test('mismatch between export next due and last + frequency is reported', () => {
  const r = convertExport('Gage ID,Last Calibration Date,Calibration Frequency,Frequency Units,Next Due Date\nA,01/15/2026,12,Months,02/15/2027\n');
  assert.ok(r.notes.some((n) => /differs/.test(n)));
});

test('tracker CSV round-trips through the tracker importer', () => {
  const r = convertExport(EXAMPLE);
  const csv = trackerCSV(r.items, '2026-12-30');
  const rows = parseCSV(csv);
  assert.equal(rows[0][0], 'ID');
  const back = importRows(rows, guessMapping(rows[0]), { dateOrder: 'mdy' });
  assert.equal(back.errors.length, 0);
  assert.deepEqual(back.items.map((i) => [i.id, i.last, i.interval, i.unit]), r.items.map((i) => [i.id, i.last, i.interval, i.unit]));
  assert.match(csv, /MIC-0007,.*,2026-04-02,(.*,)?overdue\b/i);
});

test('page: keyword in title/H1/URL, schema, analytics, trademark line, tracker link', () => {
  const html = readFileSync(new URL('../site/gagetrak-alternative/index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>Free GAGEtrak Alternative \(no install, no signup\)/);
  assert.match(html, /<h1>Free GAGEtrak alternative/);
  assert.match(html, /rel="canonical" href="https:\/\/jarbaslabs.dev\/calibration\/gagetrak-alternative\/"/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const types = ld['@graph'].map((g) => g['@type']);
  assert.deepEqual(types.sort(), ['FAQPage', 'WebApplication']);
  assert.equal(ld['@graph'].find((g) => g['@type'] === 'WebApplication').offers.price, '0');
  assert.equal(ld['@graph'].find((g) => g['@type'] === 'FAQPage').mainEntity.length, (html.match(/<details>/g) || []).length);
  assert.match(html, /cloudflareinsights/);
  assert.match(html, /GAGEtrak is a trademark of its owner; not affiliated/);
  assert.match(html, /href="\.\.\/"/);
  for (const n of ['US$49/month flat', 'Free up to 30 instruments', 'Free up to 25 instruments', 'US$99/month']) assert.ok(html.includes(n), n);
});

test('every other calibration page links here in its footer; sitemap has the URL', () => {
  const site = new URL('../site/', import.meta.url);
  const pages = ['index.html', ...readdirSync(site, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'gagetrak-alternative' && existsSync(new URL(`${d.name}/index.html`, site))).map((d) => `${d.name}/index.html`)];
  assert.ok(pages.length >= 7);
  for (const p of pages) {
    const footer = readFileSync(new URL(p, site), 'utf8').match(/<footer[\s\S]*<\/footer>/)[0];
    assert.match(footer, /gagetrak-alternative\/">GAGEtrak alternative/, p);
  }
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/gagetrak-alternative\//);
});
