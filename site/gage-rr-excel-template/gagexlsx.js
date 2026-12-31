// Gage R&R Excel template (.xlsx with live formulas), no dependencies.
// Classic AIAG crossed study, Average & Range method: up to 10 parts x 3 operators x 3 trials.
// Every formula cell also carries a cached value computed here in JS, so viewers that do not
// recalculate still show the right numbers; Excel recalculates on open (fullCalcOnLoad).
// Used by scripts/build-gage-rr-template.js (static file) and by node:test.
import { zipStore } from '../log-template/logtemplate.js';
import { parseStudy, EXAMPLE } from '../gage-rr-calculator/gagerr.js';

export const PART_COLS = 'CDEFGHIJKL'.split(''); // parts 1-10
export const K1 = 0.5908, K2 = 0.5231, D4 = 2.574; // 3 trials, 3 operators (AIAG MSA 4th ed.)
export const K3_LIST = [0.7071, 0.5231, 0.4467, 0.4030, 0.3742, 0.3534, 0.3375, 0.3249, 0.3146]; // 2..10 parts
// Operator blocks: first trial row, average row, range row.
export const OPS = [{ row: 8, avg: 11, rng: 12 }, { row: 13, avg: 16, rng: 17 }, { row: 18, avg: 21, rng: 22 }];
export const PART_AVG_ROW = 23;
export const TOL = 'B4', KCELL = 'B5';

const rng = (c, r1, r2) => `${c}${r1}:${c}${r2}`;
const allTrials = (c) => OPS.map((o) => rng(c, o.row, o.row + 2)).join(',');

/** Results block: [ref, label, formula, kind ('num'|'pct'|'int'|'str'), explanation]. */
export const RESULTS = [
  ['B26', 'Parts in the study (n)', 'COUNT(C23:L23)', 'int', 'Counts the part columns that have data.'],
  ['B27', 'Trials (r)', null, 'int', 'Fixed at 3 in this template.'],
  ['B28', 'Operators', null, 'int', 'Fixed at 3 in this template.'],
  ['B29', 'R-bar (average range)', 'AVERAGE(M12,M17,M22)', 'num', 'Average of the three operators\' average ranges.'],
  ['B30', 'X-bar diff (operator averages)', 'MAX(M11,M16,M21)-MIN(M11,M16,M21)', 'num', 'Largest operator average minus the smallest.'],
  ['B31', 'Rp (range of part averages)', 'MAX(C23:L23)-MIN(C23:L23)', 'num', 'Largest part average minus the smallest.'],
  ['B32', 'UCL_R (D4 x R-bar)', 'K29*B29', 'num', 'Upper control limit of the range chart. Ranges above it turn red.'],
  ['B33', 'Ranges above UCL_R', 'COUNTIF(C12:L12,">"&B32)+COUNTIF(C17:L17,">"&B32)+COUNTIF(C22:L22,">"&B32)', 'int', 'Re-measure or check those cells before trusting the result.'],
  ['B34', 'EV, repeatability', 'B29*K26', 'num', 'Equipment variation = R-bar x K1.'],
  ['B35', 'AV, reproducibility', 'SQRT(MAX(0,(B30*K27)^2-B34^2/(B26*B27)))', 'num', 'Appraiser variation = sqrt((X-bar diff x K2)^2 - EV^2/(n x r)), 0 if negative.'],
  ['B36', 'GRR', 'SQRT(B34^2+B35^2)', 'num', 'sqrt(EV^2 + AV^2).'],
  ['B37', 'PV, part variation', 'B31*K28', 'num', 'Rp x K3 (K3 depends on the number of parts).'],
  ['B38', 'TV, total variation', 'SQRT(B36^2+B37^2)', 'num', 'sqrt(GRR^2 + PV^2).'],
  ['B39', '%EV of TV', '100*B34/B38', 'pct', '100 x EV / TV.'],
  ['B40', '%AV of TV', '100*B35/B38', 'pct', '100 x AV / TV.'],
  ['B41', '%GRR of TV', '100*B36/B38', 'pct', '100 x GRR / TV. The main number.'],
  ['B42', '%PV of TV', '100*B37/B38', 'pct', '100 x PV / TV.'],
  ['B43', 'ndc (distinct categories)', 'IF(B36=0,"",INT(1.41*B37/B36))', 'int', '1.41 x PV / GRR, rounded down. 5 or more is the usual target.'],
  ['B44', '%EV of tolerance', 'IF(N(B4)>0,100*B5*B34/B4,"")', 'pct', 'Only with a tolerance in B4: 100 x k x EV / tolerance.'],
  ['B45', '%AV of tolerance', 'IF(N(B4)>0,100*B5*B35/B4,"")', 'pct', '100 x k x AV / tolerance.'],
  ['B46', '%GRR of tolerance', 'IF(N(B4)>0,100*B5*B36/B4,"")', 'pct', '100 x k x GRR / tolerance.'],
  ['B47', 'Verdict based on', 'IF(N(B4)>0,MAX(B41,B46),B41)', 'pct', 'The larger of %GRR of TV and %GRR of tolerance.'],
  ['B48', 'Verdict (AIAG guidance)', 'IF(B47<10,"Acceptable",IF(B47<=30,"Marginal","Unacceptable"))', 'str', 'Under 10% acceptable, 10-30% marginal (may be acceptable), over 30% unacceptable.'],
  ['B49', 'ndc check', 'IF(B43="","",IF(B43>=5,"OK","Below 5"))', 'str', 'AIAG suggests ndc of 5 or more. Below 5 the gage cannot tell enough part groups apart.'],
];

export function sampleStudy() {
  const s = parseStudy(EXAMPLE);
  if (!s.ok) throw new Error('example did not parse');
  return { data: s.data, operators: s.operators, tolerance: 0.4, k: 6 }; // data[part][op][trial]
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

/** Compute every formula cell the way the sheet does (independent of gagerr.js). Returns {ref: value}. */
export function computeCells({ data, tolerance, k }) {
  const n = data.length, v = {};
  data.forEach((part, i) => {
    const c = PART_COLS[i];
    OPS.forEach((o, j) => {
      const t = part[j];
      v[`${c}${o.avg}`] = mean(t);
      v[`${c}${o.rng}`] = Math.max(...t) - Math.min(...t);
    });
    v[`${c}${PART_AVG_ROW}`] = mean(part.flat());
  });
  OPS.forEach((o, j) => {
    v[`M${o.avg}`] = mean(data.map((p) => p[j]).flat());
    v[`M${o.rng}`] = mean(data.map((_, i) => v[`${PART_COLS[i]}${o.rng}`]));
  });
  const partAvgs = data.map((_, i) => v[`${PART_COLS[i]}${PART_AVG_ROW}`]);
  v.K28 = K3_LIST[n - 2];
  v.B26 = n;
  v.B29 = mean(OPS.map((o) => v[`M${o.rng}`]));
  const opAvgs = OPS.map((o) => v[`M${o.avg}`]);
  v.B30 = Math.max(...opAvgs) - Math.min(...opAvgs);
  v.B31 = Math.max(...partAvgs) - Math.min(...partAvgs);
  v.B32 = D4 * v.B29;
  v.B33 = OPS.reduce((a, o) => a + data.filter((_, i) => v[`${PART_COLS[i]}${o.rng}`] > v.B32).length, 0);
  v.B34 = v.B29 * K1;
  v.B35 = Math.sqrt(Math.max(0, (v.B30 * K2) ** 2 - v.B34 ** 2 / (n * 3)));
  v.B36 = Math.sqrt(v.B34 ** 2 + v.B35 ** 2);
  v.B37 = v.B31 * v.K28;
  v.B38 = Math.sqrt(v.B36 ** 2 + v.B37 ** 2);
  v.B39 = 100 * v.B34 / v.B38; v.B40 = 100 * v.B35 / v.B38; v.B41 = 100 * v.B36 / v.B38; v.B42 = 100 * v.B37 / v.B38;
  v.B43 = v.B36 === 0 ? '' : Math.floor(1.41 * v.B37 / v.B36);
  const tol = Number(tolerance) > 0 ? Number(tolerance) : 0;
  v.B44 = tol ? 100 * k * v.B34 / tol : ''; v.B45 = tol ? 100 * k * v.B35 / tol : ''; v.B46 = tol ? 100 * k * v.B36 / tol : '';
  v.B47 = tol ? Math.max(v.B41, v.B46) : v.B41;
  v.B48 = v.B47 < 10 ? 'Acceptable' : v.B47 <= 30 ? 'Marginal' : 'Unacceptable';
  for (const [c, , src] of SUMMARY) v[`${c}5`] = v[src];
  v.B49 = v.B43 === '' ? '' : v.B43 >= 5 ? 'OK' : 'Below 5';
  return v;
}

/** Formula text (no leading "=") for every formula cell. */
export function formulas() {
  const f = {};
  PART_COLS.forEach((c) => {
    OPS.forEach((o) => {
      f[`${c}${o.avg}`] = `IF(COUNT(${rng(c, o.row, o.row + 2)})=0,"",AVERAGE(${rng(c, o.row, o.row + 2)}))`;
      f[`${c}${o.rng}`] = `IF(COUNT(${rng(c, o.row, o.row + 2)})=0,"",MAX(${rng(c, o.row, o.row + 2)})-MIN(${rng(c, o.row, o.row + 2)}))`;
    });
    f[`${c}${PART_AVG_ROW}`] = `IF(COUNT(${allTrials(c)})=0,"",AVERAGE(${allTrials(c)}))`;
  });
  OPS.forEach((o) => {
    f[`M${o.avg}`] = `AVERAGE(C${o.row}:L${o.row + 2})`;
    f[`M${o.rng}`] = `AVERAGE(C${o.rng}:L${o.rng})`;
  });
  f.K28 = `CHOOSE(B26-1,${K3_LIST.join(',')})`;
  for (const [c, , src] of SUMMARY) f[`${c}5`] = src;
  for (const [ref, , formula] of RESULTS) if (formula) f[ref] = formula;
  return f;
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inl = (ref, v, s = 0) => `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
const num = (ref, v, s = 0) => `<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${v}</v></c>`;
const cached = (v) => (typeof v === 'number' ? Number(v.toPrecision(15)) : v);
// Styles: 1 header, 2 input (yellow), 3 bold label, 4 0.0000, 5 0.0, 6 integer, 7 title, 8 small grey note,
// 9 0.000000 (results in units, readable with micrometre-resolution data).
const KIND_STYLE = { num: 9, pct: 5, int: 6, str: 3 };
export const SUMMARY = [['H', '%GRR TV', 'B41', 5], ['I', '%GRR tol', 'B46', 5], ['J', 'ndc', 'B43', 6], ['K', 'Verdict', 'B48', 3]];
export const CONST_ROWS = { K1: 'K26', K2: 'K27', K3: 'K28', D4: 'K29' };
export const PRINT_AREA = "'Gage R&R'!$A$1:$M$51";

export function sheetXML(study = sampleStudy()) {
  const vals = computeCells(study), fs = formulas();
  const rows = new Map();
  const put = (r, cell) => { if (!rows.has(r)) rows.set(r, []); rows.get(r).push(cell); };
  const fcell = (ref, s) => {
    const v = cached(vals[ref] ?? '');
    const isStr = typeof v === 'string';
    put(Number(ref.replace(/^[A-Z]+/, '')), `<c r="${ref}"${s ? ` s="${s}"` : ''}${isStr ? ' t="str"' : ''}><f>${xml(fs[ref])}</f><v>${xml(v)}</v></c>`);
  };
  put(1, inl('A1', 'Gage R&R Excel template (Average & Range, AIAG crossed study) - Jarbas Labs', 7));
  put(2, inl('A2', 'Type your measurements in the yellow cells: up to 10 parts x 3 operators x 3 trials. Leave unused part columns empty (2-10 parts). Everything else is a formula.', 8));
  put(4, inl('A4', 'Tolerance (USL - LSL), optional', 3)); put(4, num(TOL, study.tolerance ?? '', 2).replace('<v></v>', ''));
  put(5, inl('A5', 'Multiplier k (6 = AIAG 4th ed.)', 3)); put(5, num(KCELL, study.k ?? 6, 2));
  put(7, inl('A7', 'Operator', 1)); put(7, inl('B7', 'Trial', 1));
  PART_COLS.forEach((c, i) => put(7, inl(`${c}7`, `Part ${i + 1}`, 1)));
  put(7, inl('M7', 'Operator average', 1));
  OPS.forEach((o, j) => {
    for (let t = 0; t < 3; t++) {
      const r = o.row + t;
      if (t === 0) put(r, inl(`A${r}`, study.operators?.[j] ?? `Operator ${'ABC'[j]}`, 2));
      put(r, num(`B${r}`, t + 1));
      PART_COLS.forEach((c, i) => {
        const x = study.data[i]?.[j]?.[t];
        put(r, x == null ? `<c r="${c}${r}" s="2"/>` : num(`${c}${r}`, x, 2));
      });
    }
    put(o.avg, inl(`B${o.avg}`, 'Average', 3)); put(o.rng, inl(`B${o.rng}`, 'Range', 3));
    PART_COLS.forEach((c) => { fcell(`${c}${o.avg}`, 4); fcell(`${c}${o.rng}`, 4); });
    fcell(`M${o.avg}`, 4); fcell(`M${o.rng}`, 4);
  });
  put(PART_AVG_ROW, inl(`A${PART_AVG_ROW}`, 'Part average', 3));
  PART_COLS.forEach((c) => fcell(`${c}${PART_AVG_ROW}`, 4));
  put(25, inl('A25', 'Results', 1)); put(25, inl('B25', 'Value', 1)); put(25, inl('C25', 'What the formula does', 1));
  put(25, inl('H25', 'AIAG constant', 1)); put(25, inl('K25', 'Value', 1));
  // Header fill across the empty cells too, so 'What the formula does' and 'AIAG constant' read as one band.
  for (const c of ['D', 'E', 'F', 'G', 'I', 'J']) put(25, `<c r="${c}25" s="1"/>`);
  for (const [ref, label, formula, kind, why] of RESULTS) {
    const r = Number(ref.slice(1));
    put(r, inl(`A${r}`, label, 3));
    if (formula) fcell(ref, KIND_STYLE[kind]); else put(r, num(ref, 3, 6));
    put(r, inl(`C${r}`, why, 8));
  }
  // Constants block: labels in H, values in K (rows 26-29), so the explanations in C26:C29 run free across D-G.
  put(26, inl('H26', 'K1 (3 trials)')); put(26, num('K26', K1));
  put(27, inl('H27', 'K2 (3 operators)')); put(27, num('K27', K2));
  put(28, inl('H28', 'K3 (n parts)')); fcell('K28', 0);
  put(29, inl('H29', 'D4 (3 trials)')); put(29, num('K29', D4));
  // Summary at the top (rows 3-5), so the answer is visible when the file opens.
  put(3, inl('H3', 'Summary (full results in rows 26-49)', 3));
  for (const [c, label, , st] of SUMMARY) { put(4, inl(`${c}4`, label, 1)); fcell(`${c}5`, st); }
  put(51, inl('A51', 'Guidance from the AIAG MSA manual (4th ed.); your customer or quality manual may set other limits. Free from jarbaslabs.dev/calibration/gage-rr-excel-template/. Online calculator with ANOVA: jarbaslabs.dev/calibration/gage-rr-calculator/', 8));
  const colIdx = (ref) => ref.match(/^[A-Z]+/)[0].split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
  const sheetRows = [...rows.keys()].sort((a, b) => a - b).map((r) => {
    const cells = rows.get(r).sort((a, b) => colIdx(a.match(/r="([A-Z]+\d+)"/)[1]) - colIdx(b.match(/r="([A-Z]+\d+)"/)[1]));
    return `<row r="${r}">${cells.join('')}</row>`;
  });
  const widths = [34, 22, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 16];
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    '<sheetViews><sheetView workbookViewId="0"><pane xSplit="2" ySplit="7" topLeftCell="C8" activePane="bottomRight" state="frozen"/>' +
    '<selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight" activeCell="C8" sqref="C8"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${sheetRows.join('')}</sheetData>` +
    '<conditionalFormatting sqref="C12:L12 C17:L17 C22:L22">' +
    `<cfRule type="expression" dxfId="0" priority="1"><formula>${xml('AND(ISNUMBER(C12),C12>$B$32)')}</formula></cfRule></conditionalFormatting>` +
    '<conditionalFormatting sqref="B48 K5">' +
    `<cfRule type="expression" dxfId="2" priority="2"><formula>${xml('$B$48="Acceptable"')}</formula></cfRule>` +
    `<cfRule type="expression" dxfId="1" priority="3"><formula>${xml('LEFT($B$48,8)="Marginal"')}</formula></cfRule>` +
    `<cfRule type="expression" dxfId="0" priority="4"><formula>${xml('$B$48="Unacceptable"')}</formula></cfRule></conditionalFormatting>` +
    '<printOptions gridLines="1"/>' +
    '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
    '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    `<headerFooter><oddHeader>${xml('&LGage R&&R study&RPrinted &D')}</oddHeader><oddFooter>${xml('&L&F&RPage &P of &N')}</oddFooter></headerFooter>` +
    '<rowBreaks count="1" manualBreakCount="1"><brk id="24" max="16383" man="1"/></rowBreaks>' +
    '</worksheet>';
}

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="3"><numFmt numFmtId="164" formatCode="0.0000"/><numFmt numFmtId="165" formatCode="0.0"/><numFmt numFmtId="166" formatCode="0.000000"/></numFmts>' +
  '<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font>' +
  '<font><sz val="10"/><color rgb="FF555555"/><name val="Calibri"/></font></fonts>' +
  '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF0F3D3E"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>' +
  '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '<dxfs count="3">' +
  '<dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf>' +
  '<dxf><font><color rgb="FF9C5700"/></font><fill><patternFill><bgColor rgb="FFFFEB9C"/></patternFill></fill></dxf>' +
  '<dxf><font><color rgb="FF006100"/></font><fill><patternFill><bgColor rgb="FFC6EFCE"/></patternFill></fill></dxf>' +
  '</dxfs></styleSheet>';

/** The .xlsx as bytes. */
export function gageXLSX(study = sampleStudy()) {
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
      '<dc:title>Gage R&amp;R Excel template</dc:title><dc:creator>Jarbas Labs</dc:creator></cp:coreProperties>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="Gage R&amp;R" sheetId="1" r:id="rId1"/></sheets>' +
      `<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">${xml(PRINT_AREA)}</definedName></definedNames>` +
      '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXML(study) },
    { name: 'xl/styles.xml', data: STYLES },
  ];
  return zipStore(files);
}
