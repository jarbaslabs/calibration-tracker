// Security review 2026-12-31 of the .xlsx import: hostile XML must parse in linear time, no prototype pollution,
// no entity expansion, huge cell refs do not build huge arrays, CSV stays formula-safe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  xmlAttrs, eachElement, richText, parseSheet, isDateFormat, readXlsx, convertRows, trackerCSV, FileError, LIMITS,
} from '../site/gagetrak-alternative/gagetrak.js';

const fast = (fn, ms = 500) => { const t = performance.now(); fn(); const d = performance.now() - t; assert.ok(d < ms, `took ${d.toFixed(0)} ms`); };

// Stored-only zip writer (CRC not checked by the reader).
function zip(files) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, data] of files) {
    const raw = Buffer.from(data, 'utf8'), nm = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4);
    lh.writeUInt32LE(raw.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(raw.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nm, raw); central.push(ch, nm); off += 30 + nm.length + raw.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, e]));
}
const book = (sheet) => zip([
  ['xl/workbook.xml', '<workbook><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
  ['xl/worksheets/sheet1.xml', sheet],
]);
const row = (n, cells) => `<row r="${n}">${cells.map((v, i) => `<c r="${String.fromCharCode(65 + i)}${n}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`;

test('xmlAttrs is linear on hostile tag bodies and keeps its behavior', () => {
  fast(() => xmlAttrs('a'.repeat(300000)));
  fast(() => xmlAttrs('a="'.repeat(100000)));
  fast(() => xmlAttrs('a = '.repeat(100000)));
  assert.deepEqual(xmlAttrs(` r="A1" t='s' s = "3" r:id="rId1" v="a &amp; b&#x41;"`), { r: 'A1', t: 's', s: '3', 'r:id': 'rId1', v: 'a & bA' });
  const a = xmlAttrs('__proto__="x" constructor="y" polluted="1"');
  assert.equal(Object.getPrototypeOf(a), Object.prototype);
  assert.equal(({}).polluted, undefined);
});

test('eachElement and richText are linear on unclosed tags', () => {
  fast(() => eachElement('<c '.repeat(200000), 'c', () => {}));
  fast(() => eachElement('<c>'.repeat(200000), 'c', () => {}));
  fast(() => richText('<rPh>'.repeat(100000)));
  assert.equal(richText('<r><t>Ab</t></r><rPh sb="0"><t>x</t></rPh><r><t>c</t></r>'), 'Abc');
  fast(() => isDateFormat(200, '['.repeat(200000) + 'yyyy'));
});

test('huge cell refs do not build huge arrays; row past the limit is refused', () => {
  const { rows, clippedCols } = parseSheet('<row r="1"><c r="ZZZ1"><v>1</v></c><c r="A1"><v>2</v></c></row>');
  assert.equal(clippedCols, true);
  assert.ok(rows[0].length <= LIMITS.cols);
  assert.throws(() => parseSheet('<row r="1048576"><c r="XFD1048576"><v>1</v></c></row>'), FileError);
});

test('DTD entities are not expanded (no billion laughs)', async () => {
  const lol = '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]>';
  const x = await readXlsx(book(`${lol}<worksheet><sheetData>${row(1, ['Gage ID', 'Calibration Date'])}${row(2, ['&b;', '2026-01-02'])}</sheetData></worksheet>`));
  assert.equal(x.rows[1][0], '&b;');
});

test('IDs like __proto__ and constructor do not pollute, and CSV stays formula-safe', async () => {
  const x = await readXlsx(book(`<worksheet><sheetData>${[
    row(1, ['Gage ID', 'Description', 'Calibration Date', 'Calibrated By']),
    row(2, ['__proto__', '=HYPERLINK("http://evil","x")', '2026-01-02', '@SUM(1)']),
    row(3, ['__proto__', '+cmd|calc', '2026-04-02', '-1']),
    row(4, ['constructor', '&lt;img src=x onerror=alert(1)&gt;', '2026-02-02', '']),
  ].join('')}</sheetData></worksheet>`));
  const r = convertRows(x.rows);
  assert.equal(r.history, true);
  assert.deepEqual(r.items.map((i) => i.id).sort(), ['__proto__', 'constructor']);
  assert.equal(({}).polluted, undefined);
  assert.equal(r.items.find((i) => i.id === 'constructor').description, '<img src=x onerror=alert(1)>');
  const csv = trackerCSV(r.items, '2026-06-01');
  assert.ok(!/(^|[,\n])[=+@-]/.test(csv.replace(/"/g, '')), csv);
});
