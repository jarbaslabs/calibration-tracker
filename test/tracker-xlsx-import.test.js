// /calibration/ tracker opens .xlsx directly (01/01): the page promised "import your Excel" but refused .xlsx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPickedFile, tableRows } from '../site/xlsx-import.js';
import { guessMapping, mappingComplete, importRows, detectDateOrder } from '../site/calib.js';

const tpl = new Uint8Array(readFileSync(new URL('../site/log-template/calibration-log-template.xlsx', import.meta.url)));

test('our own .xlsx template imports into the tracker', async () => {
  const r = await readPickedFile('calibration-log-template.xlsx', tpl);
  assert.ok(r.rows, r.stop);
  assert.equal(r.rows[0][0], 'ID');
  const map = guessMapping(r.rows[0]);
  assert.ok(mappingComplete(map));
  assert.equal(detectDateOrder(r.rows.slice(1).map((x) => x[map.last])), 'iso');
  const { items } = importRows(r.rows, map, { dateOrder: 'mdy' });
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((i) => i.id), ['CAL-001', 'CAL-002', 'CAL-003']);
  assert.equal(items[0].last, '2026-01-15');
});

test('tableRows skips title and blank rows above the header and drops empty rows', () => {
  const rows = tableRows([['Calibration list 2026'], [], ['ID', 'Last', 'Interval'], ['A', '2026-01-01', '12'], [], ['B', '2026-02-01', '6'], ['']]);
  assert.deepEqual(rows, [['ID', 'Last', 'Interval'], ['A', '2026-01-01', '12'], ['B', '2026-02-01', '6']]);
  assert.deepEqual(tableRows([[], ['only one']]), []);
});

test('old .xls, damaged zip and oversized files get a how-to message, CSV passes as text', async () => {
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
  assert.match((await readPickedFile('old.xls', ole)).stop, /\.xls/);
  assert.ok((await readPickedFile('bad.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0]))).stop);
  const big = { length: 16 * 1024 * 1024, 0: 0x50, 1: 0x4b };
  assert.match((await readPickedFile('big.xlsx', big)).stop, /larger than/);
  const csv = new TextEncoder().encode('ID,Last,Interval\nA,2026-01-01,12\n');
  assert.equal((await readPickedFile('list.csv', csv)).text, 'ID,Last,Interval\nA,2026-01-01,12\n');
});

// seguranca 01/01 00:34: the mapping panel repeats every column in 12 <select>s; a hostile file must not freeze the tab.
import { clipForMapping, HEADER_CHARS, LIMITS as XL } from '../site/xlsx-import.js';
import { parseCSV } from '../site/calib.js';
test('mapping panel is bounded: columns capped at LIMITS.cols, header cells clipped', () => {
  const rows = parseCSV('ID,' + ','.repeat(100000) + '\nA,2026-01-01,12\n');
  assert.ok(rows[0].length > 100000);
  const { rows: out, clipped } = clipForMapping([['x'.repeat(1e6), ...rows[0].slice(1)], rows[1]]);
  assert.ok(clipped);
  assert.equal(out[0].length, XL.cols);
  assert.equal(out[0][0].length, HEADER_CHARS);
  assert.equal(clipForMapping([['ID', 'Last'], ['A', 'b']]).clipped, false);
  assert.deepEqual(clipForMapping([['ID', 'Last'], ['A', 'b']]).rows, [['ID', 'Last'], ['A', 'b']]);
});

test('tracker page offers the .xlsx template next to the file input', () => {
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('href="log-template/calibration-log-template.xlsx" download'));
  assert.ok(html.includes('href="calibration-log-template.csv" download'));
});
