// Calibration log template: CSV (comma and semicolon) and a real .xlsx, no dependencies.
// Pure functions, used by scripts/build-log-template.js (static files) and by node:test.

export const HEADERS = ['ID', 'Description', 'Location', 'Interval', 'Interval unit', 'Last calibration',
  'Next due', 'As found', 'As left', 'Certificate no.', 'Calibrated by', 'Status'];
// Columns: A ID, B Description, C Location, D Interval, E Unit, F Last cal, G Next due, H As found,
// I As left, J Certificate, K Calibrated by, L Status.

export const SAMPLE = [
  ['CAL-001', 'Digital caliper 0-150 mm', 'Inspection room', 12, 'months', '2026-01-15', 'In tolerance', 'In tolerance', 'C-2026-0115', 'Acme Metrology'],
  ['CAL-002', 'Outside micrometer 0-25 mm', 'Line 2', 6, 'months', '2026-06-30', 'Out of tolerance', 'Adjusted, in tolerance', 'C-2026-0630', 'Acme Metrology'],
  ['CAL-003', 'Torque wrench 20-100 Nm', 'Assembly', 90, 'days', '2026-11-01', 'In tolerance', 'In tolerance', 'INT-0042', 'In-house'],
];

export const UNITS = ['days', 'weeks', 'months', 'years'];

/** Next due formula for row r (no leading "="). Unit by first letter: d, w, y, anything else = months. */
export function nextDueFormula(r) {
  return `IF(OR(F${r}="",D${r}=""),"",IF(LEFT(E${r})="d",F${r}+D${r},IF(LEFT(E${r})="w",F${r}+D${r}*7,` +
    `IF(LEFT(E${r})="y",EDATE(F${r},D${r}*12),EDATE(F${r},D${r})))))`;
}
/** Status formula: Overdue / Due in 30 / OK, blank when there is no due date. */
export function statusFormula(r, soon = 30) {
  return `IF(G${r}="","",IF(G${r}<TODAY(),"Overdue",IF(G${r}-TODAY()<=${soon},"Due in ${soon}","OK")))`;
}

function csvCell(v, d) {
  const s = String(v ?? '');
  return s.includes(d) || s.includes('"') || /[\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
/** Swap argument commas for semicolons (our formulas have no commas inside strings). */
export const semicolonFormula = (f) => f.replace(/,/g, ';');

function rowValues(s, r, soon, semi) {
  const [id, desc, loc, n, unit, last, found, left, cert, by] = s;
  let nd = `=${nextDueFormula(r)}`, st = `=${statusFormula(r, soon)}`;
  if (semi) { nd = semicolonFormula(nd); st = semicolonFormula(st); }
  return [id, desc, loc, n, unit, last, nd, found, left, cert, by, st];
}

/** CSV with formulas. delimiter ',' (US/UK Excel, Google Sheets) or ';' (European Excel). CRLF, UTF-8 BOM. */
export function logCSV({ delimiter = ',', rows = SAMPLE, soon = 30 } = {}) {
  const semi = delimiter === ';';
  const lines = [HEADERS, ...rows.map((s, i) => rowValues(s, i + 2, soon, semi))]
    .map((r) => r.map((c) => csvCell(c, delimiter)).join(delimiter));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

// ---------- XLSX (Office Open XML, zip "stored", no compression) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Minimal zip writer (method 0 = stored). files: [{name, data: string|Uint8Array}]. Returns Uint8Array. */
export function zipStore(files, date = new Date(Date.UTC(2026, 11, 30))) {
  const enc = new TextEncoder();
  const dosTime = 0, dosDate = ((date.getUTCFullYear() - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  const locals = [], centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
    ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
    ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
    locals.push(new Uint8Array(lh.buffer), name, data);
    centrals.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = centrals.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const part of parts) { out.set(part, p); p += part.length; }
  return out;
}

/** Read back a stored zip: [{name, data}] (for tests and sanity checks). */
export function unzipStore(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let e = bytes.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('no end of central directory');
  const count = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const dec = new TextDecoder(), files = [];
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('bad central header');
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true);
    const el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
    if (v.getUint32(off, true) !== 0x04034b50) throw new Error('bad local header');
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    const data = bytes.subarray(start, start + size);
    files.push({ name, data, crcOk: crc32(data) === crc, method: v.getUint16(off + 8, true) });
    p += 46 + nl + el + cl;
  }
  return files;
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const COLS = 'ABCDEFGHIJKL';

/** Excel serial for YYYY-MM-DD (1900 system). */
export function excelSerial(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}

/** sheet1.xml: header, sample rows, formulas filled down to row `lastRow`, unit list, colors. */
export function sheetXML({ rows = SAMPLE, lastRow = 200, soon = 30 } = {}) {
  const inl = (ref, v, s = 0) => `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t>${xml(v)}</t></is></c>`;
  const out = [];
  out.push(`<row r="1">${HEADERS.map((h, i) => inl(`${COLS[i]}1`, h, 1)).join('')}</row>`);
  for (let r = 2; r <= lastRow; r++) {
    const s = rows[r - 2];
    const cells = [];
    if (s) {
      const [id, desc, loc, n, unit, last, found, left, cert, by] = s;
      cells.push(inl(`A${r}`, id), inl(`B${r}`, desc), inl(`C${r}`, loc), `<c r="D${r}"><v>${Number(n)}</v></c>`,
        inl(`E${r}`, unit), `<c r="F${r}" s="2"><v>${excelSerial(last)}</v></c>`);
      cells.push(`<c r="G${r}" s="2"><f>${xml(nextDueFormula(r))}</f></c>`);
      cells.push(inl(`H${r}`, found), inl(`I${r}`, left), inl(`J${r}`, cert), inl(`K${r}`, by));
    } else {
      cells.push(`<c r="F${r}" s="2"/>`, `<c r="G${r}" s="2"><f>${xml(nextDueFormula(r))}</f></c>`);
    }
    cells.push(`<c r="L${r}" t="str"><f>${xml(statusFormula(r, soon))}</f></c>`);
    out.push(`<row r="${r}">${cells.join('')}</row>`);
  }
  const widths = [10, 30, 18, 9, 12, 15, 13, 18, 22, 16, 18, 12];
  const range = `A2:L${lastRow}`;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${out.join('')}</sheetData>` +
    `<autoFilter ref="A1:L${lastRow}"/>` +
    `<conditionalFormatting sqref="${range}">` +
    `<cfRule type="expression" dxfId="0" priority="1"><formula>${xml('$L2="Overdue"')}</formula></cfRule>` +
    `<cfRule type="expression" dxfId="1" priority="2"><formula>${xml(`$L2="Due in ${soon}"`)}</formula></cfRule>` +
    '</conditionalFormatting>' +
    `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="E2:E${lastRow}"><formula1>"${UNITS.join(',')}"</formula1></dataValidation></dataValidations>` +
    '<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
    '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    '</worksheet>';
}

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF0F3D3E"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '<dxfs count="2">' +
  '<dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf>' +
  '<dxf><font><color rgb="FF9C5700"/></font><fill><patternFill><bgColor rgb="FFFFEB9C"/></patternFill></fill></dxf>' +
  '</dxfs></styleSheet>';

/** The .xlsx as bytes. */
export function logXLSX(opts = {}) {
  const lastRow = opts.lastRow ?? 200;
  const files = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' },
    { name: 'docProps/core.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      '<dc:title>Calibration log template</dc:title><dc:creator>Jarbas Labs</dc:creator></cp:coreProperties>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="Calibration log" sheetId="1" r:id="rId1"/></sheets>' +
      `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Calibration log'!$A$1:$L$${lastRow}</definedName></definedNames>` +
      '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXML({ ...opts, lastRow }) },
    { name: 'xl/styles.xml', data: STYLES },
  ];
  return zipStore(files);
}
