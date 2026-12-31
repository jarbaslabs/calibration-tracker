import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeImportHash, encodeImport, importLink, importParam, stripImport, MAX_IMPORT_BYTES } from '../site/agent.js';
import { parseCSV, guessMapping, mappingComplete, importRows, mergeById, toCSV } from '../site/calib.js';

const llms = readFileSync(new URL('../site/llms.txt', import.meta.url), 'utf8');
const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');

test('no import= in the hash -> null (normal visit untouched)', () => {
  assert.equal(decodeImportHash(''), null);
  assert.equal(decodeImportHash('#'), null);
  assert.equal(decodeImportHash('#faq-h'), null);
  assert.equal(importParam('#a=1&import=QQ'), 'QQ');
});

test('base64url decodes, with and without padding', () => {
  const csv = 'ID,Last,Interval\nA,2026-01-01,12\n';
  const enc = encodeImport(csv);
  assert.match(enc, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeImportHash(`#import=${enc}`), { csv });
  const padded = Buffer.from(csv).toString('base64url') + '='.repeat((4 - (enc.length % 4)) % 4);
  assert.deepEqual(decodeImportHash(`#import=${padded}`), { csv });
});

test('unicode (accents, CJK, emoji) round-trips as UTF-8; BOM removed', () => {
  const csv = 'ID,Description\nµ-01,Micrómetro 25 µm 測定 🔧\n';
  assert.equal(decodeImportHash(`#import=${encodeImport(csv)}`).csv, csv);
  assert.equal(decodeImportHash(`#import=${encodeImport('﻿' + csv)}`).csv, csv);
  // Same as what Python/shell recipes in llms.txt produce.
  assert.equal(decodeImportHash(`#import=${Buffer.from(csv, 'utf8').toString('base64url')}`).csv, csv);
});

test('percent-encoded plain CSV is accepted too', () => {
  const csv = 'ID,Last calibration,Interval\nCAL-1,2026-01-15,12 months\n';
  assert.deepEqual(decodeImportHash(`#import=${encodeURIComponent(csv)}`), { csv });
});

test('invalid data -> clear error, never throws', () => {
  for (const bad of ['#import=', '#import=A', '#import=%E0%A4%A', '#import=%FF%FE', '#import=' + Buffer.from([0xff, 0xfe, 0xfd]).toString('base64url'), '#import=ICAg']) {
    const r = decodeImportHash(bad);
    assert.ok(r && typeof r.error === 'string' && r.error.length > 10, bad);
    assert.equal(r.csv, undefined);
  }
  assert.match(decodeImportHash('#import=A').error, /base64url/);
});

test('too big -> error, checked before and after decoding', () => {
  const big = 'ID,Last,Interval\n' + 'X,2026-01-01,12\n'.repeat(Math.ceil(MAX_IMPORT_BYTES / 16) + 10);
  assert.match(decodeImportHash(`#import=${encodeImport(big)}`).error, /too big/);
  assert.match(decodeImportHash(`#import=${encodeURIComponent(big)}`).error, /too big/);
  assert.match(decodeImportHash('#import=' + 'A'.repeat(5_000_000)).error, /too big/);
  const ok = 'ID,Last,Interval\n' + 'X,2026-01-01,12\n'.repeat(Math.floor((MAX_IMPORT_BYTES - 20) / 16));
  assert.ok(decodeImportHash(`#import=${encodeImport(ok)}`).csv);
});

test('stripImport removes only import= from the fragment', () => {
  assert.equal(stripImport('https://jarbaslabs.dev/calibration/#import=QUJD'), 'https://jarbaslabs.dev/calibration/');
  assert.equal(stripImport('https://x.dev/c/?a=1#faq&import=QUJD'), 'https://x.dev/c/?a=1#faq');
  assert.equal(stripImport('https://x.dev/c/'), 'https://x.dev/c/');
});

test('llms.txt example link decodes and imports 3 rows through the real importRows', () => {
  const link = llms.match(/https:\/\/jarbaslabs\.dev\/calibration\/#import=[A-Za-z0-9_-]+/)[0];
  const block = llms.match(/```\n([\s\S]*?)```/)[1];
  const { csv } = decodeImportHash(link.slice(link.indexOf('#')));
  assert.equal(csv, block);
  assert.equal(importLink(block), link);
  const rows = parseCSV(csv);
  const map = guessMapping(rows[0]);
  assert.ok(mappingComplete(map));
  const { items, errors } = importRows(rows, map, { dateOrder: 'mdy', unitHint: 'months' });
  assert.equal(items.length, 3);
  assert.deepEqual(errors, []);
  assert.deepEqual(items.map((i) => [i.id, i.last, i.interval, i.unit]),
    [['CAL-001', '2026-01-15', 12, 'months'], ['TW-07', '2025-11-02', 6, 'months'], ['PG-12', '2026-06-30', 90, 'days']]);
  // Merge keeps what was already there.
  const merged = mergeById([{ id: 'OLD-1', last: '2026-01-01', interval: 12, unit: 'months', history: [] }], items);
  assert.equal(merged.length, 4);
  assert.ok(merged.some((i) => i.id === 'OLD-1'));
});

test('every column name listed in llms.txt really maps to that field (no invented synonyms)', () => {
  const FIELD = { 'ID (required)': 'id', Description: 'description', Location: 'location', 'Last calibration date (required)': 'last',
    'Interval (required)': 'interval', 'Interval unit': 'unit', Owner: 'owner', 'As found': 'asFound', 'As left': 'asLeft',
    'Certificate no.': 'cert', 'Calibrated by': 'by' };
  const lines = llms.split('## Columns')[1].split('\n## ')[0].split('\n').filter((l) => l.startsWith('- '));
  assert.equal(lines.length, 11);
  for (const l of lines) {
    const [label, names] = l.slice(2).split(': ');
    const f = FIELD[label];
    assert.ok(f, label);
    for (const n of names.split(', ')) assert.equal(guessMapping([n])[f], 0, `${n} -> ${f}`);
  }
});

test('hostile link content stays data: formula guarded on export, HTML not interpreted by the import', () => {
  const csv = 'ID,Description,Last calibration,Interval\n"=HYPERLINK(""http://x"")",<img src=x onerror=alert(1)>,2026-01-01,12\n';
  const { csv: back } = decodeImportHash(`#import=${encodeImport(csv)}`);
  const rows = parseCSV(back);
  const { items } = importRows(rows, guessMapping(rows[0]));
  assert.equal(items[0].description, '<img src=x onerror=alert(1)>'); // plain text; the page escapes it (esc) when drawing
  assert.match(toCSV(items, '2026-06-01'), /'=HYPERLINK/);
});

test('app.js: link goes through startImport (preview), never saves or merges by itself; hash cleared', () => {
  const fn = app.slice(app.indexOf('function openFromLink'), app.indexOf("window.addEventListener('hashchange'"));
  assert.match(fn, /decodeImportHash\(location\.hash\)/);
  assert.match(fn, /history\.replaceState\(null, '', stripImport\(location\.href\)\)/);
  assert.match(fn, /startImport\(r\.csv\)/);
  assert.doesNotMatch(fn, /mergeById|save\(|finishImport|innerHTML|localStorage/);
  assert.match(fn, /say\(r\.error\)/); // say() uses textContent
  assert.match(app, /function say\(msg\) \{ \$\('#status-msg'\)\.textContent = msg; \}/);
});

test('index.html points agents to llms.txt', () => {
  assert.match(html, /<link rel="alternate" type="text\/plain" href="llms\.txt"/);
  assert.match(html, /For AI agents/);
});
