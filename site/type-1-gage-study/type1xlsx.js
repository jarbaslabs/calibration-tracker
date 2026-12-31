// Type 1 Gage Study Excel template (.xlsx with live formulas), no dependencies.
// Up to 50 measurements of one reference part. Every formula cell also carries a cached value computed by
// type1.js compute(), so viewers that do not recalculate still show the right numbers; Excel recalculates
// on open (fullCalcOnLoad). T.DIST.2T is stored as _xlfn.T.DIST.2T, as Excel itself writes it.
// Used by scripts/build-type1-template.js (static file) and by node:test.
import { zipStore } from '../log-template/logtemplate.js';
import { compute, parseValues, EXAMPLE, EXAMPLE_SETTINGS, DEFAULTS } from './type1.js';

export const ROWS = 50, FIRST = 11, LAST = FIRST + ROWS - 1; // measurements in B11:B60
export const IN = { ref: 'B4', tol: 'B5', K: 'B6', L: 'B7', res: 'B8' };
const M = `B${FIRST}:B${LAST}`;

/** Results block (columns D label, E value, F explanation): [ref, label, formula, kind, explanation]. */
export const RESULTS = [
  ['E4', 'n (measurements)', `COUNT(${M})`, 'int', 'Counts the filled measurement cells.'],
  ['E5', 'Mean', `IF(E4=0,"",AVERAGE(${M}))`, 'num', 'Average of the measurements.'],
  ['E6', 'Standard deviation (s)', `IF(E4<2,"",STDEV(${M}))`, 'num', 'Sample standard deviation (n - 1).'],
  ['E7', 'Bias', 'IF(E4=0,"",E5-B4)', 'num', 'Mean minus the reference value.'],
  ['E8', 'Study variation (L x s)', 'IF(N(E6)>0,B7*E6,"")', 'num', 'L x s; L = 6 by default.'],
  ['E9', 't (bias test)', 'IF(N(E6)>0,SQRT(E4)*ABS(E7)/E6,"")', 'num', 'sqrt(n) x |bias| / s, n - 1 degrees of freedom.'],
  ['E10', 'p-value (two-sided)', 'IF(E9="","",_xlfn.T.DIST.2T(E9,E4-1))', 'p', 'Below 0.05: the bias is statistically significant.'],
  ['E11', 'Cg', 'IF(AND(N(E8)>0,N(B5)>0),(B6/100*B5)/E8,"")', 'cap', '(K/100 x tolerance) / (L x s).'],
  ['E12', 'Cgk', 'IF(AND(N(E8)>0,N(B5)>0),(B6/200*B5-ABS(E7))/(E8/2),"")', 'cap', '(K/200 x tolerance - |bias|) / (L x s / 2).'],
  ['E13', '%Var (repeatability)', 'IF(AND(N(E8)>0,N(B5)>0),100*E8/B5,"")', 'pct', '100 x L x s / tolerance = K / Cg.'],
  ['E14', '%Var (repeatability and bias)', 'IF(N(E12)>0,B6/E12,"")', 'pct', 'K / Cgk. Empty when |bias| >= K/200 x tolerance.'],
  ['E15', 'Resolution, % of tolerance', 'IF(AND(N(B8)>0,N(B5)>0),100*B8/B5,"")', 'pct', '100 x resolution / tolerance. Common guideline: 5% or less.'],
  ['E16', 'Verdict', 'IF(E11="","",IF(AND(E11>=1.33,E12>=1.33),"Capable","Not capable"))', 'str', 'Common guideline: Cg and Cgk both at least 1.33.'],
  ['E17', 'Bias test (p < 0.05)', 'IF(E10="","",IF(E10<0.05,"Significant","Not significant"))', 'str', 't-test of bias = 0 at 0.05.'],
  ['E18', 'Resolution check', 'IF(E15="","",IF(E15<=5,"OK","Over 5%"))', 'str', 'Over 5%: the gage may be too coarse for this tolerance.'],
  ['E20', 'Lower line (ref - K/200 x tol)', 'IF(N(B5)>0,B4-B6/200*B5,"")', 'num', 'Measurements outside the two lines are colored orange.'],
  ['E21', 'Upper line (ref + K/200 x tol)', 'IF(N(B5)>0,B4+B6/200*B5,"")', 'num', ''],
];

export function sampleStudy() {
  const pv = parseValues(EXAMPLE);
  if (!pv.ok) throw new Error('example did not parse');
  const s = EXAMPLE_SETTINGS;
  return { values: pv.values, reference: Number(s.reference), tolerance: Number(s.tolerance), K: Number(s.K), L: Number(s.L), resolution: Number(s.resolution) };
}

/** Cached value of every formula cell, from type1.js compute() (the same code as the online calculator). */
export function computeCells(st) {
  const v = {};
  const n = st.values.length;
  v.E4 = n;
  if (n === 0) { for (const [ref] of RESULTS.slice(1)) v[ref] = ''; return v; }
  const r = compute(st.values, st);
  v.E5 = r.mean; v.E7 = r.bias;
  const ok = n >= 2 && r.s > 0;
  v.E6 = n >= 2 ? r.s : '';
  v.E8 = ok ? r.sv : ''; v.E9 = ok ? r.t : ''; v.E10 = ok ? r.p : '';
  const tol = st.tolerance > 0;
  v.E11 = ok && tol ? r.cg : ''; v.E12 = ok && tol ? r.cgk : ''; v.E13 = ok && tol ? r.pctRep : '';
  v.E14 = ok && tol && r.cgk > 0 ? r.pctRepBias : '';
  v.E15 = st.resolution > 0 && tol ? r.resPct : '';
  v.E16 = v.E11 === '' ? '' : r.cg >= 1.33 && r.cgk >= 1.33 ? 'Capable' : 'Not capable';
  v.E17 = v.E10 === '' ? '' : r.p < 0.05 ? 'Significant' : 'Not significant';
  v.E18 = v.E15 === '' ? '' : v.E15 <= 5 ? 'OK' : 'Over 5%';
  v.E20 = tol ? r.lower : ''; v.E21 = tol ? r.upper : '';
  return v;
}

export const formulas = () => Object.fromEntries(RESULTS.map(([ref, , f]) => [ref, f]));

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inl = (ref, v, s = 0) => `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
const num = (ref, v, s = 0) => `<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${v}</v></c>`;
const cached = (v) => (typeof v === 'number' ? Number(v.toPrecision(15)) : v);
// Styles: 1 header, 2 input (yellow), 3 bold label, 4 0.000 (p), 5 0.0"%" (value already in percent), 6 integer, 7 title, 8 grey note,
// 9 0.000000 (units), 10 bold 0.00 (Cg/Cgk).
const KIND_STYLE = { num: 9, pct: 5, int: 6, str: 3, p: 4, cap: 10 };
export const PRINT_AREA = "'Type 1 Gage Study'!$A$1:$F$62";

export function sheetXML(study = sampleStudy()) {
  const vals = computeCells(study), fs = formulas();
  const rows = new Map();
  const put = (r, cell) => { if (!rows.has(r)) rows.set(r, []); rows.get(r).push(cell); };
  const fcell = (ref, s) => {
    const v = cached(vals[ref] ?? '');
    const isStr = typeof v === 'string';
    put(Number(ref.replace(/^[A-Z]+/, '')), `<c r="${ref}"${s ? ` s="${s}"` : ''}${isStr ? ' t="str"' : ''}><f>${xml(fs[ref])}</f><v>${xml(v)}</v></c>`);
  };
  put(1, inl('A1', 'Type 1 Gage Study template (Cg, Cgk, bias t-test) - Jarbas Labs', 7));
  put(2, inl('A2', 'Measure one reference part 25 to 50 times with the same gage and operator. Type the settings and the measurements in the yellow cells; everything else is a formula.', 8));
  put(3, inl('A3', 'Settings', 1)); put(3, inl('B3', 'Value', 1));
  put(3, inl('D3', 'Results', 1)); put(3, inl('E3', 'Value', 1)); put(3, inl('F3', 'What the formula does', 1));
  put(4, inl('A4', 'Reference value (certified)', 3)); put(4, num(IN.ref, study.reference, 2));
  put(5, inl('A5', 'Tolerance (USL - LSL)', 3)); put(5, num(IN.tol, study.tolerance, 2));
  put(6, inl('A6', 'K, % of tolerance (common: 20)', 3)); put(6, num(IN.K, study.K ?? DEFAULTS.K, 2));
  put(7, inl('A7', 'L, spread multiplier (common: 6)', 3)); put(7, num(IN.L, study.L ?? DEFAULTS.L, 2));
  put(8, inl('A8', 'Gage resolution, optional', 3));
  put(8, study.resolution ? num(IN.res, study.resolution, 2) : `<c r="${IN.res}" s="2"/>`);
  put(10, inl('A10', 'No.', 1)); put(10, inl('B10', 'Measurement', 1));
  for (let i = 0; i < ROWS; i++) {
    const r = FIRST + i, x = study.values[i];
    put(r, num(`A${r}`, i + 1, 6));
    put(r, x == null ? `<c r="B${r}" s="2"/>` : num(`B${r}`, x, 2));
  }
  for (const [ref, label, , kind, why] of RESULTS) {
    const r = Number(ref.slice(1));
    put(r, inl(`D${r}`, label, 3)); fcell(ref, KIND_STYLE[kind]); if (why) put(r, inl(`F${r}`, why, 8));
  }
  put(62, inl('A62', 'Formulas as in Minitab\'s Type 1 Gage Study help (K = 20, L = 6 are common defaults; your customer or procedure may set others). Free from jarbaslabs.dev/calibration/type-1-gage-study/', 8));
  const colIdx = (ref) => ref.match(/^[A-Z]+/)[0].split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
  const sheetRows = [...rows.keys()].sort((a, b) => a - b).map((r) => {
    const cells = rows.get(r).sort((a, b) => colIdx(a.match(/r="([A-Z]+\d+)"/)[1]) - colIdx(b.match(/r="([A-Z]+\d+)"/)[1]));
    return `<row r="${r}">${cells.join('')}</row>`;
  });
  const widths = [32, 14, 3, 30, 14, 58];
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${FIRST - 1}" topLeftCell="A${FIRST}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="B${FIRST}" sqref="B${FIRST}"/></sheetView></sheetViews>` + '<sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${sheetRows.join('')}</sheetData>` +
    `<conditionalFormatting sqref="${M}">` +
    `<cfRule type="expression" dxfId="1" priority="1"><formula>${xml(`AND(ISNUMBER(B${FIRST}),ISNUMBER($E$20),OR(B${FIRST}<$E$20,B${FIRST}>$E$21))`)}</formula></cfRule></conditionalFormatting>` +
    '<conditionalFormatting sqref="E16">' +
    `<cfRule type="expression" dxfId="2" priority="2"><formula>${xml('$E$16="Capable"')}</formula></cfRule>` +
    `<cfRule type="expression" dxfId="0" priority="3"><formula>${xml('$E$16="Not capable"')}</formula></cfRule></conditionalFormatting>` +
    '<printOptions gridLines="1"/>' +
    '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
    '<pageSetup orientation="portrait" fitToWidth="1" fitToHeight="0"/>' +
    `<headerFooter><oddHeader>${xml('&LType 1 gage study&RPrinted &D')}</oddHeader><oddFooter>${xml('&L&F&RPage &P of &N')}</oddFooter></headerFooter>` +
    '</worksheet>';
}

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="4"><numFmt numFmtId="164" formatCode="0.000"/><numFmt numFmtId="165" formatCode="0.0&quot;%&quot;"/><numFmt numFmtId="166" formatCode="0.000000"/><numFmt numFmtId="167" formatCode="0.00"/></numFmts>' +
  '<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font>' +
  '<font><sz val="10"/><color rgb="FF555555"/><name val="Calibri"/></font></fonts>' +
  '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF0F3D3E"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="11"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>' +
  '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="167" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '<dxfs count="3">' +
  '<dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf>' +
  '<dxf><font><b/><color rgb="FF000000"/></font><fill><patternFill patternType="solid"><bgColor rgb="FFF4B183"/></patternFill></fill></dxf>' +
  '<dxf><font><color rgb="FF006100"/></font><fill><patternFill><bgColor rgb="FFC6EFCE"/></patternFill></fill></dxf>' +
  '</dxfs></styleSheet>';

/** The .xlsx as bytes. */
export function type1XLSX(study = sampleStudy()) {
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
      '<dc:title>Type 1 Gage Study template</dc:title><dc:creator>Jarbas Labs</dc:creator></cp:coreProperties>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="Type 1 Gage Study" sheetId="1" r:id="rId1"/></sheets>' +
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
