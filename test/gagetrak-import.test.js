// .xlsx import and calibration-history merge for /calibration/gagetrak-alternative/.
// Fixtures are built here: a tiny zip writer (stored or zlib.deflateRawSync) and hand-written SpreadsheetML.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  readXlsx, convertRows, convertExport, excelSerialToISO, zipEntries, unsupportedFileMessage, HOW_TO_SAVE,
  parseSheet, parseSharedStrings, intervalFromHistory, mapHeaders, FileError, LIMITS, trackerCSV, isDateFormat, colIndex,
} from '../site/gagetrak-alternative/gagetrak.js';
import { statusOf, nextDue } from '../site/calib.js';

// ---- tiny zip writer ----
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** files: [{name, data (string|Uint8Array), store?, flags?, usize? (lie)}] */
function zip(files) {
  const parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const raw = typeof f.data === 'string' ? Buffer.from(f.data, 'utf8') : Buffer.from(f.data);
    const comp = f.store ? raw : deflateRawSync(raw);
    const name = Buffer.from(f.name, 'utf8');
    const method = f.store ? 0 : 8, crc = crc32(raw), usize = f.usize ?? raw.length;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(f.flags || 0, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(usize, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(f.flags || 0, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(usize, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, name, comp); central.push(ch, name);
    off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}

const xesc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const L = (i) => String.fromCharCode(65 + i);
/**
 * Build an .xlsx. rows: array (index = Excel row - 1) of arrays of cells or null (blank row, no <row> element).
 * Cell: string -> shared string; {inline: s}; {date: serial} -> number with date style 1; {num: n} -> plain number; null -> gap.
 */
function xlsx(rows, { date1904 = false, sheets = ['Gages'], stored = false } = {}) {
  const sst = [], idx = new Map();
  const si = (s) => { if (!idx.has(s)) { idx.set(s, sst.length); sst.push(s); } return idx.get(s); };
  const body = rows.map((r, ri) => {
    if (!r) return '';
    const cells = r.map((c, ci) => {
      if (c == null) return '';
      const ref = `${L(ci)}${ri + 1}`;
      if (typeof c === 'string') return `<c r="${ref}" t="s"><v>${si(c)}</v></c>`;
      if (c.inline != null) return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xesc(c.inline)}</t></is></c>`;
      if (c.date != null) return `<c r="${ref}" s="1"><v>${c.date}</v></c>`;
      return `<c r="${ref}"><v>${c.num}</v></c>`;
    }).join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join('');
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>', store: stored },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0"?><workbook ${NS}><workbookPr${date1904 ? ' date1904="1"' : ''}/><sheets>${sheets.map((n, i) => `<sheet name="${xesc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`, store: stored },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RT}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId90" Type="${RT}/styles" Target="styles.xml"/><Relationship Id="rId91" Type="${RT}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`, store: stored },
    { name: 'xl/styles.xml', data: `<?xml version="1.0"?><styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="mm/dd/yyyy"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`, store: stored },
    { name: 'xl/sharedStrings.xml', data: `<?xml version="1.0"?><sst ${NS}>${sst.map((s) => `<si><t xml:space="preserve">${xesc(s)}</t></si>`).join('')}</sst>`, store: stored },
    ...sheets.map((_, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: `<?xml version="1.0"?><worksheet ${NS}><sheetData>${i ? '' : body}</sheetData></worksheet>`, store: stored })),
  ]);
}

// Serial numbers computed independently of the code under test (1900 system, valid after 1900-03-01).
const serial = (iso) => { const [y, m, d] = iso.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; };
const us = (iso) => { const [y, m, d] = iso.split('-'); return `${m}/${d}/${y}`; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dmon = (iso) => { const [y, m, d] = iso.split('-'); return `${+d}-${MON[m - 1]}-${y}`; };

// ---- messy realistic history export: 12 gages, 42 dated calibration rows (4+5+5+4+1+2+2+3+4+4+4+4) + 1 undated row,
// 2 blank rows, 1 title row ----
// [id, description, dates..., freq, units, lastAsLeft]
const GAGES = [
  ['G01', '0-6 in caliper', ['2023-03-15', '2024-03-14', '2025-03-17', '2026-03-16'], '12', 'Months'],
  ['G02', '0-1 in micrometer', ['2024-01-10', '2024-07-09', '2025-01-08', '2025-07-10', '2026-01-12'], '6', 'Months'],
  ['G03', 'Torque wrench 20-100 Nm', ['2025-01-05', '2025-04-04', '2025-07-07', '2025-10-06', '2026-01-05'], '', ''],
  ['G04', 'Pressure gauge 0-300 psi', ['2026-06-01', '2026-06-15', '2026-06-29', '2026-07-13'], '', ''],
  ['G05', 'Height gage', ['2026-05-20'], '12', 'Months'],
  ['G06', 'Bore gage', ['2025-08-01', '2026-08-03'], '12', 'Months', 'Out of tolerance'],
  ['G07', 'Thread plug 1/4-20', ['2024-11-11', '2025-11-12'], '1', 'Years'],
  ['G08', 'Dial indicator', ['2025-05-05', '2025-05-05', '2026-05-04'], '12', 'Months'],
  ['G09', 'Scale 300 kg', ['2023-09-01', '2024-09-03', '2025-09-02', '2026-09-01'], '1', 'Years'],
  ['G10', 'Thermometer', ['2026-01-02', '2026-04-01', '2026-06-30', '2026-09-28'], '90', 'Days'],
  ['G11', 'Surface plate', ['2022-10-10', '2023-10-02', '2024-10-15', '2025-10-09'], '', ''],
  ['G12', 'Gage blocks set', ['2018-04-04', '2020-04-06', '2022-04-04', '2024-04-08'], '24', 'Months'],
];
const HEAD = ['Gage ID', 'Description', 'Calibration Date', 'As Found', 'As Left', 'Certificate No', 'Calibrated By', 'Calibration Frequency', 'Frequency Units'];
function historyRows() {
  const flat = [];
  GAGES.forEach(([id, desc, dates, f, u, failLeft], gi) => dates.forEach((d, k) => {
    const newest = k === dates.length - 1;
    // Mixed date cells: Excel dates (serial + date style), US text, ISO text, d-Mon-yyyy text, raw serial without style.
    const kind = (gi + k) % 5;
    const cell = kind === 0 ? { date: serial(d) } : kind === 1 ? us(d) : kind === 2 ? d : kind === 3 ? dmon(d) : { num: serial(d) };
    const cert = id === 'G08' && k === 1 ? 'C-88' : (k % 2 ? `CERT-${id}-${k}` : '');
    flat.push([id, desc, cell, 'In tolerance', newest && failLeft ? failLeft : 'In tolerance', cert, k % 2 ? 'Metrology Lab Inc.' : 'J. Park', f, u]);
  }));
  // G07 also has a row with no date (an open work order), and G08's bare duplicate has no certificate.
  flat.push(['G07', 'Thread plug 1/4-20', '', '', '', '', '', '', '']);
  // Interleave the gages (exports are often sorted by date, not by gage).
  const shuffled = flat.map((r, i) => [((i * 17) % flat.length), r]).sort((a, b) => a[0] - b[0]).map(([, r]) => r);
  // Title row, then header at Excel row 3, then data with blank rows at Excel rows 10 and 30.
  const rows = [['Calibration History Report'], null, HEAD];
  shuffled.forEach((r, i) => { if (i === 6 || i === 25) rows.push(null); rows.push(r); });
  return rows;
}

test('Excel serial dates: 1900 leap bug and 1904 system', () => {
  assert.equal(excelSerialToISO(1), '1900-01-01');
  assert.equal(excelSerialToISO(59), '1900-02-28');
  assert.equal(excelSerialToISO(60), null); // Excel's fake 1900-02-29
  assert.equal(excelSerialToISO(61), '1900-03-01');
  assert.equal(excelSerialToISO(45000), '2023-03-15');
  assert.equal(excelSerialToISO(45000.75), '2023-03-15'); // time of day dropped
  assert.equal(excelSerialToISO(0, true), '1904-01-01');
  assert.equal(excelSerialToISO(45000 - 1462, true), '2023-03-15');
  assert.equal(excelSerialToISO(0), null);
  assert.equal(excelSerialToISO('abc'), null);
  assert.equal(excelSerialToISO(9e9), null);
});

test('number formats, cell references, shared strings with rich and phonetic runs', () => {
  assert.ok(isDateFormat(14) && isDateFormat(164, 'dd-mmm-yy') && isDateFormat(165, '[$-409]mmmm d, yyyy;@'));
  assert.ok(!isDateFormat(0) && !isDateFormat(2, '0.00') && !isDateFormat(165, '"days" 0') && !isDateFormat(166, 'General'));
  assert.deepEqual([colIndex('A1'), colIndex('C5'), colIndex('AA10'), colIndex('bad!')], [0, 2, 26, null]);
  const sst = parseSharedStrings('<sst><si><t>Gage ID</t></si><si><r><t>Cal</t></r><r><rPr/><t xml:space="preserve"> Date</t></r><rPh sb="0" eb="1"><t>XX</t></rPh></si><si><t>A &amp; B &lt;1&gt; &#x41;&#66;</t></si><x:si><x:t>prefixed</x:t></x:si></sst>');
  assert.deepEqual(sst, ['Gage ID', 'Cal Date', 'A & B <1> AB', 'prefixed']);
});

test('sheet cells: gaps by reference, inline strings, booleans, errors, rows out of order', () => {
  const xml = '<sheetData><row r="2"><c r="A2" t="s"><v>0</v></c><c r="C2" t="inlineStr"><is><t>inline</t></is></c><c r="E2" s="1"><v>45000</v></c><c r="F2" t="b"><v>1</v></c><c r="G2" t="e"><v>#N/A</v></c><c r="H2"/></row><row r="5"><c t="str"><v>no ref</v></c><c><v>12</v></c></row></sheetData>';
  const { rows } = parseSheet(xml, { shared: ['ID'], dateStyles: [false, true] });
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], []);
  assert.deepEqual(rows[1], ['ID', '', 'inline', '', '2023-03-15', 'TRUE', '#N/A']);
  assert.deepEqual(rows[4], ['no ref', '12']);
  const { rows: r1904 } = parseSheet('<row r="1"><c r="A1" s="1"><v>43538</v></c></row>', { dateStyles: [false, true], date1904: true });
  assert.equal(r1904[0][0], '2023-03-15');
});

test('messy history .xlsx: 43 rows of 12 gages merge into 12 gages with full history', async () => {
  const bytes = xlsx(historyRows());
  const x = await readXlsx(bytes);
  assert.equal(x.sheet, 'Gages');
  // 1 title + 1 blank + 1 header + 43 data rows (42 dated + 1 G07 row with no date) + 2 blank rows = 48 Excel rows.
  assert.equal(x.rows.length, 48);
  const r = convertRows(x.rows);
  assert.equal(r.history, true);
  assert.equal(r.errors.length, 0, JSON.stringify(r.errors));
  assert.equal(r.items.length, 12);
  assert.equal(r.dateOrder, 'mdy'); // US text dates such as 03/15/2023 have day > 12
  const g = (id) => r.items.find((i) => i.id === id);
  // History lengths: distinct dates per gage (G08 has 2025-05-05 twice -> 2; G07's undated row adds nothing).
  assert.deepEqual(r.items.map((i) => [i.id, i.history.length]).sort(), [['G01', 4], ['G02', 5], ['G03', 5], ['G04', 4], ['G05', 1], ['G06', 2], ['G07', 2], ['G08', 2], ['G09', 4], ['G10', 4], ['G11', 4], ['G12', 4]]);
  // Total history records = 42 dated rows - 1 repeated G08 date = 41.
  assert.equal(r.items.reduce((n, i) => n + i.history.length, 0), 41);
  // Last = newest date, whatever the row order.
  assert.equal(g('G01').last, '2026-03-16');
  assert.equal(g('G02').last, '2026-01-12');
  assert.equal(g('G12').last, '2024-04-08');
  assert.deepEqual(g('G02').history.map((h) => h.date), ['2024-01-10', '2024-07-09', '2025-01-08', '2025-07-10', '2026-01-12']);
  // Frequency column wins: 12 Months, 1 Years -> 12 months, 90 Days, 24 Months.
  assert.deepEqual([g('G01').interval, g('G01').unit], [12, 'months']);
  assert.deepEqual([g('G09').interval, g('G09').unit], [12, 'months']);
  assert.deepEqual([g('G10').interval, g('G10').unit], [90, 'days']);
  assert.equal(nextDue(g('G12')), '2026-04-08');
  // No frequency: median gap. G03 gaps 89, 94, 91, 91 -> median 91 days ~ 2.99 months -> 3 months.
  assert.deepEqual([g('G03').interval, g('G03').unit], [3, 'months']);
  // G04 gaps 14, 14, 14 -> 14 days (not close to a whole month).
  assert.deepEqual([g('G04').interval, g('G04').unit], [14, 'days']);
  // G11 gaps 357, 379 (leap 2024), 359 -> median 359 ~ 11.8 months -> 12 months.
  assert.deepEqual([g('G11').interval, g('G11').unit], [12, 'months']);
  assert.ok(r.notes.some((n) => /3 gage\(s\) had no frequency: it was set to the median/.test(n)));
  // 43 data rows - G05's single row = 42 rows in groups of 2+ were merged.
  assert.ok(r.notes.some((n) => /^Calibration history export: 42 row\(s\)/.test(n)), r.notes.join(' | '));
  // Single calibration gage.
  assert.deepEqual([g('G05').last, g('G05').history.length, g('G05').interval], ['2026-05-20', 1, 12]);
  // Audit fields of the newest record; G06's newest As left failed -> Failed status.
  assert.equal(g('G06').history.at(-1).asLeft, 'Out of tolerance');
  assert.equal(statusOf(g('G06'), '2026-12-31'), 'failed');
  assert.equal(g('G06').history[0].asLeft, 'In tolerance');
  // G08: the repeated 2025-05-05 keeps the record that has a certificate.
  assert.equal(g('G08').history.find((h) => h.date === '2025-05-05').cert, 'C-88');
  // Newest records with index k odd got a certificate and the outside lab: G02 newest k=4 -> J. Park, no cert.
  assert.deepEqual([g('G02').history.at(-1).by, g('G02').history.at(-1).cert], ['J. Park', '']);
  assert.deepEqual([g('G01').history.at(-1).by, g('G01').history.at(-1).cert], ['Metrology Lab Inc.', 'CERT-G01-3']);
  // Description carried; no duplicate warnings in a history export.
  assert.equal(g('G07').description, 'Thread plug 1/4-20');
  assert.ok(!r.errors.some((e) => /duplicate/.test(e.reason)));
  // The tracker CSV has one line per gage plus the header.
  assert.equal(trackerCSV(r.items, '2026-12-31').trim().split(/\r?\n/).length, 13);
});

test('same history as CSV text gives the same gages', () => {
  const rows = historyRows().filter(Boolean).map((r) => r.map((c) => (c == null ? '' : typeof c === 'string' ? c : c.inline ?? String(c.date ?? c.num))));
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const r = convertExport(csv);
  assert.equal(r.items.length, 12);
  assert.equal(r.items.find((i) => i.id === 'G01').last, '2026-03-16');
  assert.equal(r.items.reduce((n, i) => n + i.history.length, 0), 41);
});

test('date1904 workbook, stored entries, inline strings, extra sheets', async () => {
  const s1904 = (iso) => serial(iso) - 1462;
  const bytes = xlsx([
    ['Gage ID', 'Last Calibration Date', 'Calibration Frequency', 'Frequency Units'],
    [{ inline: 'A-1' }, { date: s1904('2026-02-10') }, { num: 6 }, 'Months'],
  ], { date1904: true, stored: true, sheets: ['List', 'Other'] });
  const x = await readXlsx(bytes);
  assert.equal(x.date1904, true);
  assert.ok(x.notes.some((n) => /first sheet only/.test(n)));
  const r = convertRows(x.rows, { date1904: x.date1904 });
  assert.deepEqual([r.items[0].id, r.items[0].last, r.items[0].interval], ['A-1', '2026-02-10', 6]);
  // A raw serial (no date style) in a 1904 workbook is read with the 1904 system too.
  const r2 = convertRows([['Gage ID', 'Cal Date', 'Freq'], ['B', String(s1904('2026-02-10')), '12']], { date1904: true });
  assert.equal(r2.items[0].last, '2026-02-10');
});

test('list exports keep the duplicate warning; history needs a non-"Last" date column', () => {
  const list = convertExport('Gage ID,Last Calibration Date,Calibration Frequency\nA,01/05/2026,12\nA,01/05/2026,12\n');
  assert.equal(list.history, false);
  assert.ok(list.errors.some((e) => /duplicate/.test(e.reason)));
  const hist = convertExport('Gage ID,Cal Date,Calibrated By\nA,01/05/2025,X\nA,01/06/2026,Y\n');
  assert.equal(hist.history, true);
  assert.equal(hist.errors.length, 0);
  assert.equal(hist.items[0].last, '2026-01-06');
  assert.deepEqual([hist.items[0].interval, hist.items[0].unit], [12, 'months']); // 366 days ~ 12 months
});

test('a Result column without As left feeds As left, and says so', () => {
  const r = convertExport('Gage ID,Date Calibrated,Result,Cal Freq\nA,2025-03-01,Pass,12\nA,2026-03-01,Fail,12\nB,2026-03-01,Pass,12\n');
  assert.equal(r.history, true);
  const a = r.items.find((i) => i.id === 'A');
  assert.equal(a.history.at(-1).asLeft, 'Fail');
  assert.equal(statusOf(a, '2026-06-01'), 'failed');
  assert.equal(statusOf(r.items.find((i) => i.id === 'B'), '2026-06-01'), 'ok');
  assert.ok(r.notes.some((n) => /"Result" was copied to As left/.test(n)));
});

test('header row found under a title, audit headers matched', () => {
  const m = mapHeaders(['Gage ID', 'Calibration Date', 'As Found Condition', 'As Left Condition', 'Certificate Number', 'Technician', 'Calibration Result', 'Status']);
  assert.deepEqual([m.id, m.last, m.asFound, m.asLeft, m.cert, m.by, m.result], [0, 1, 2, 3, 4, 5, 6]);
  const r = convertRows([['Report'], [], ['Gage ID', 'Next Due Date'], ['X', '2027-01-01']]);
  assert.equal(r.items.length, 1);
  assert.equal(r.errors.length, 0);
});

test('intervalFromHistory', () => {
  assert.equal(intervalFromHistory(['2026-01-01']), null);
  assert.deepEqual(intervalFromHistory(['2025-01-01', '2026-01-01', '2027-01-01']), { n: 12, unit: 'months' });
  assert.deepEqual(intervalFromHistory(['2026-01-01', '2026-01-08', '2026-01-15']), { n: 7, unit: 'days' });
  assert.deepEqual(intervalFromHistory(['2026-01-01', '2026-02-15']), { n: 45, unit: 'days' }); // 1.48 months: not close
});

test('formula-looking cells from a workbook are neutralized in the tracker CSV', async () => {
  const x = await readXlsx(xlsx([['Gage ID', 'Description', 'Cal Date', 'Freq'], ['=1+1', '=HYPERLINK("http://x","y")', { date: serial('2026-01-01') }, { num: 12 }]]));
  const csv = trackerCSV(convertRows(x.rows).items, '2026-12-31');
  assert.ok(!/(^|,)"?=/m.test(csv), csv);
  assert.match(csv, /'=HYPERLINK/);
});

test('hostile files are refused with a clear message', async () => {
  const small = { ...LIMITS, entryBytes: 1024 * 1024, totalBytes: 2 * 1024 * 1024, rows: 100 };
  // Zip bomb: 5 MB of zeros, and a lying uncompressed size of 10 bytes.
  const bomb = zip([{ name: 'xl/workbook.xml', data: new Uint8Array(5 * 1024 * 1024), usize: 10 }]);
  assert.ok(bomb.length < 20000);
  await assert.rejects(readXlsx(bomb, small), (e) => e instanceof FileError && /size limit/.test(e.message));
  // Declared size over the limit.
  await assert.rejects(readXlsx(zip([{ name: 'xl/workbook.xml', data: 'x', usize: 5 * 1024 * 1024 }]), small), (e) => e instanceof FileError && /too large/.test(e.message));
  // Weird paths.
  for (const name of ['../evil.xml', '/abs.xml', 'xl\\win.xml', 'xl/./a.xml', 'C:x.xml']) {
    assert.throws(() => zipEntries(zip([{ name, data: 'x' }])), (e) => e instanceof FileError && /unusual/.test(e.message), name);
  }
  assert.throws(() => zipEntries(zip([{ name: 'a', data: 'x' }, { name: 'a', data: 'y' }])), /repeated/);
  assert.throws(() => zipEntries(zip([{ name: 'a', data: 'x', flags: 1 }])), /encrypted/);
  // File size, garbage, cut short.
  assert.throws(() => zipEntries(new Uint8Array(LIMITS.fileBytes + 1)), /larger than 15 MB/);
  assert.throws(() => zipEntries(new Uint8Array(100)), /damaged/);
  const ok = xlsx([['Gage ID', 'Cal Date'], ['A', '2026-01-01']]);
  assert.throws(() => zipEntries(ok.subarray(0, ok.length - 30)), FileError);
  // Corrupt deflate data.
  const bad = zip([{ name: 'xl/workbook.xml', data: 'hello world hello world' }]);
  bad[40] ^= 0xff; bad[41] ^= 0xff; bad[42] ^= 0xff;
  await assert.rejects(readXlsx(bad), FileError);
  // Too many rows.
  const many = xlsx(Array.from({ length: 150 }, (_, i) => [`G${i}`, '2026-01-01']));
  await assert.rejects(readXlsx(many, small), /more than 100 rows/);
  // Not a workbook.
  await assert.rejects(readXlsx(zip([{ name: 'readme.txt', data: 'x' }])), (e) => e.message === HOW_TO_SAVE.notXlsx);
  await assert.rejects(readXlsx(zip([{ name: 'xl/workbook.bin', data: 'x' }])), (e) => e.message === HOW_TO_SAVE.xlsb);
});

test('old .xls and Access databases get save-as instructions, not parsing', () => {
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  assert.equal(unsupportedFileMessage('gages.xls', ole), HOW_TO_SAVE.xls);
  assert.equal(unsupportedFileMessage('gages.xlsx', ole), HOW_TO_SAVE.xls); // password-protected .xlsx is OLE too
  const jet = new Uint8Array([0, 1, 0, 0, ...Buffer.from('Standard Jet DB'), 0]);
  assert.equal(unsupportedFileMessage('GAGEtrak.mdb', jet), HOW_TO_SAVE.access);
  assert.equal(unsupportedFileMessage('gt.accdb', new Uint8Array([0, 1, 0, 0, ...Buffer.from('Standard ACE DB')])), HOW_TO_SAVE.access);
  assert.match(HOW_TO_SAVE.access, /External Data > Export > Excel/);
  assert.match(HOW_TO_SAVE.xls, /Save As > Excel Workbook/);
  assert.equal(unsupportedFileMessage('gages.xlsx', xlsx([['a']])), null);
  assert.equal(unsupportedFileMessage('gages.csv', Buffer.from('Gage ID,Cal Date\n')), null);
  assert.equal(unsupportedFileMessage('gages.xlsx', Buffer.from('Gage ID')), HOW_TO_SAVE.notXlsx);
});
