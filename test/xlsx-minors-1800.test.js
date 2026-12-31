// Design minors 31/12 (type 1, linearity, gage R&R .xlsx): number formats, highlight, frozen pane, helper grey.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type1XLSX, sheetXML as t1Sheet } from '../site/type-1-gage-study/type1xlsx.js';
import { linearityXLSX, sheetXML as linSheet } from '../site/gage-linearity-and-bias-study/linxlsx.js';
import { gageXLSX } from '../site/gage-rr-excel-template/gagexlsx.js';

const text = (bytes) => Buffer.from(bytes).toString('latin1'); // zipStore: stored, not deflated
const styleOf = (xml, ref) => (xml.match(new RegExp(`<c r="${ref}"[^>]*? s="(\\d+)"`)) || [])[1];

test('type 1 .xlsx: literal % format (value already in percent), orange bold highlight, frozen at row 10, D17 label', () => {
  const x = text(type1XLSX());
  assert.ok(x.includes('<numFmt numFmtId="165" formatCode="0.0&quot;%&quot;"/>'), '0.0"%" literal suffix, not 0.0%');
  assert.ok(!x.includes('formatCode="0.0%"'));
  assert.ok(x.includes('<dxf><font><b/><color rgb="FF000000"/></font><fill><patternFill patternType="solid"><bgColor rgb="FFF4B183"/>'));
  assert.ok(!x.includes('FFFFEB9C'));
  assert.ok(x.includes('FFFFF2CC'), 'yellow input stays');
  const s = t1Sheet();
  assert.ok(s.includes('<pane ySplit="10" topLeftCell="A11" activePane="bottomLeft" state="frozen"/>'));
  assert.ok(s.includes('Bias test (p &lt; 0.05)'));
  for (const ref of ['E13', 'E14', 'E15']) assert.equal(styleOf(s, ref), '5', ref + ' uses the % style');
  // Cached %Var stays in percent units (e.g. 13.4, not 0.134).
  const v = Number((s.match(/<c r="E13"[^>]*><f>[^<]*<\/f><v>([^<]*)<\/v>/) || [])[1]);
  assert.ok(v > 1 && v < 100, 'E13 cached in percent units: ' + v);
});

test('linearity .xlsx: p 0.000, %Linearity/%Bias 0.00"%", helper columns C:E grey', () => {
  const x = text(linearityXLSX());
  assert.ok(x.includes('<numFmt numFmtId="164" formatCode="0.000"/>'));
  assert.ok(x.includes('<numFmt numFmtId="165" formatCode="0.00&quot;%&quot;"/>'));
  const s = linSheet();
  for (const ref of ['H14', 'H15', 'H21', 'L27']) assert.equal(styleOf(s, ref), '4', ref + ' p 0.000');
  for (const ref of ['H17', 'H19', 'M27']) assert.equal(styleOf(s, ref), '5', ref + ' %');
  for (const ref of ['C9', 'D9', 'E9', 'C158', 'E158']) assert.equal(styleOf(s, ref), '11', ref + ' grey helper');
  assert.ok(x.includes('<xf numFmtId="166" fontId="4"'), 'style 11 uses the grey font');
});

test('gage R&R .xlsx: header band filled across row 25', () => {
  const x = text(gageXLSX());
  for (const c of ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']) assert.equal(styleOf(x, c + '25'), '1', c + '25 header style');
});

test('static downloads regenerated from the builders', () => {
  const same = (file, bytes) => assert.ok(Buffer.from(readFileSync(new URL(file, import.meta.url))).equals(Buffer.from(bytes)), file);
  same('../site/type-1-gage-study/type-1-gage-study-template.xlsx', type1XLSX());
  same('../site/gage-linearity-and-bias-study/gage-linearity-and-bias-study-template.xlsx', linearityXLSX());
  same('../site/gage-rr-excel-template/gage-rr-excel-template.xlsx', gageXLSX());
});
