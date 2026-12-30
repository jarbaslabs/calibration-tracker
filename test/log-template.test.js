import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HEADERS, logCSV, logXLSX, unzipStore, crc32, nextDueFormula, statusFormula, excelSerial, sheetXML } from '../site/log-template/logtemplate.js';
import { parseCSV, guessMapping, importRows, mappingComplete } from '../site/calib.js';

const dir = new URL('../site/log-template/', import.meta.url);
const dec = new TextDecoder();

test('columns are the ISO-style log columns', () => {
  assert.deepEqual(HEADERS, ['ID', 'Description', 'Location', 'Interval', 'Interval unit', 'Last calibration',
    'Next due', 'As found', 'As left', 'Certificate no.', 'Calibrated by', 'Status']);
});

test('formulas: EDATE next due by unit and Overdue / Due in 30 / OK status', () => {
  assert.equal(nextDueFormula(2), 'IF(OR(F2="",D2=""),"",IF(LEFT(E2)="d",F2+D2,IF(LEFT(E2)="w",F2+D2*7,IF(LEFT(E2)="y",EDATE(F2,D2*12),EDATE(F2,D2)))))');
  assert.equal(statusFormula(7), 'IF(G7="","",IF(G7<TODAY(),"Overdue",IF(G7-TODAY()<=30,"Due in 30","OK")))');
  for (const f of [nextDueFormula(2), statusFormula(2)]) {
    assert.equal([...f].filter((c) => c === '(').length, [...f].filter((c) => c === ')').length);
    assert.equal([...f].filter((c) => c === '"').length % 2, 0);
  }
});

test('comma CSV parses, has formulas per row, and imports into the tracker', () => {
  const text = logCSV();
  assert.ok(text.startsWith('﻿'));
  const rows = parseCSV(text);
  assert.deepEqual(rows[0], HEADERS);
  assert.equal(rows.length, 4);
  assert.equal(rows[1][6], '=' + nextDueFormula(2));
  assert.equal(rows[3][11], '=' + statusFormula(4));
  const m = guessMapping(rows[0]);
  assert.ok(mappingComplete(m));
  assert.equal(m.unit, 4); assert.equal(m.last, 5); assert.equal(m.interval, 3);
  const { items, errors } = importRows(rows, m, { dateOrder: 'mdy' });
  assert.deepEqual(errors, []);
  assert.equal(items[2].unit, 'days'); assert.equal(items[2].interval, 90); assert.equal(items[0].last, '2026-01-15');
});

test('semicolon CSV uses ; between fields and inside formulas', () => {
  const text = logCSV({ delimiter: ';' });
  assert.equal(text.split('\r\n')[0], '﻿' + HEADERS.join(';'));
  const rows = parseCSV(text, ';');
  assert.equal(rows[0].length, 12);
  assert.ok(rows.every((r) => r.length === 12));
  assert.equal(rows[1][6], '=' + nextDueFormula(2).replace(/,/g, ';'));
  assert.ok(!rows[1][6].includes(','));
  assert.equal(rows[2][8], 'Adjusted, in tolerance');
  const { items, errors } = importRows(rows, guessMapping(rows[0]));
  assert.deepEqual(errors, []); assert.equal(items.length, 3);
});

test('xlsx is a valid stored zip with the required parts', () => {
  const bytes = logXLSX();
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b);
  const files = unzipStore(bytes);
  const names = files.map((f) => f.name);
  for (const n of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml'])
    assert.ok(names.includes(n), n);
  assert.ok(files.every((f) => f.crcOk && f.method === 0));
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const sheet = dec.decode(files.find((f) => f.name === 'xl/worksheets/sheet1.xml').data);
  assert.ok(sheet.includes('<f>IF(OR(F2=&quot;&quot;,D2=&quot;&quot;)'));
  assert.ok(sheet.includes('EDATE(F200,D200)'));
  assert.ok(sheet.includes('<conditionalFormatting sqref="A2:L200">'));
  assert.ok(sheet.includes('$L2=&quot;Overdue&quot;'));
  assert.ok(sheet.includes('<formula1>"days,weeks,months,years"</formula1>'));
  assert.ok(sheet.includes(`<v>${excelSerial('2026-01-15')}</v>`));
  assert.ok(!/[<]f[>][^<]*[<>][^/]/.test(sheet.replace(/<\/f>/g, '')), 'no raw < or > inside formulas');
  const types = dec.decode(files[0].data);
  assert.ok(types.includes('/xl/worksheets/sheet1.xml'));
  const wb = dec.decode(files.find((f) => f.name === 'xl/workbook.xml').data);
  assert.ok(wb.includes('fullCalcOnLoad="1"'));
});

test('excel serial dates', () => {
  assert.equal(excelSerial('1900-03-01'), 61);
  assert.equal(excelSerial('2026-01-15'), 46037);
  assert.equal((sheetXML({ lastRow: 5 }).match(/<row /g) || []).length, 5);
});

test('static downloads match the generator (run scripts/build-log-template.js after edits)', () => {
  assert.equal(readFileSync(new URL('calibration-log-template.csv', dir), 'utf8'), logCSV());
  assert.equal(readFileSync(new URL('calibration-log-template-semicolon.csv', dir), 'utf8'), logCSV({ delimiter: ';' }));
  assert.deepEqual(new Uint8Array(readFileSync(new URL('calibration-log-template.xlsx', dir))), logXLSX());
});

test('page has keyword title/H1, canonical, FAQ schema, downloads and links', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.match(html, /<title>Free Calibration Log Template \(Excel \+ CSV, no email\)/);
  assert.match(html, /<h1>Free Calibration Log Template \(Excel \+ CSV, no email\)<\/h1>/);
  assert.ok(html.includes('<link rel="canonical" href="https://jarbaslabs.dev/calibration/log-template/">'));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const faq = ld['@graph'].find((x) => x['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 5);
  assert.equal((html.match(/<details>/g) || []).length, faq.mainEntity.length);
  for (const href of ['calibration-log-template.xlsx', 'calibration-log-template.csv', 'calibration-log-template-semicolon.csv', '../', '../due-date-calculator/', '../sticker-generator/', '../excel-due-date-formula/'])
    assert.ok(html.includes(`href="${href}"`), href);
  assert.ok(html.includes('Open this file in the free tracker'));
  assert.ok(html.includes('cloudflareinsights'));
  assert.ok(!/<form/i.test(html), 'no form before download');
  for (const p of ['../site/index.html', '../site/due-date-calculator/index.html', '../site/sticker-generator/index.html', '../site/excel-due-date-formula/index.html'])
    assert.ok(/href="(\.\.\/)?log-template\/"/.test(readFileSync(new URL(p, import.meta.url), 'utf8')), p);
  assert.ok(readFileSync(new URL('../site/sitemap-entry.xml', import.meta.url), 'utf8').includes('https://jarbaslabs.dev/calibration/log-template/'));
});
