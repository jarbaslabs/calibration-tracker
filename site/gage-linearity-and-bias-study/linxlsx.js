// Gage Linearity and Bias Study Excel template (.xlsx with live formulas), no dependencies.
// One measurement per row (reference, measurement) in A9:B158; per-reference table for up to 10 references.
// Every formula cell carries a cached value from linearity.js compute(); Excel recalculates on open (fullCalcOnLoad).
// Functions: COUNT, AVERAGE, DEVSQ, SLOPE, INTERCEPT, STEYX, RSQ, AVERAGEIF, SUMIF, COUNTIF (Excel 2007+),
// _xlfn.T.DIST.2T (Excel 2010+, stored with the prefix Excel itself writes).
import { zipStore } from '../log-template/logtemplate.js';
import { compute, parseStudy, EXAMPLE, EXAMPLE_SETTINGS } from './linearity.js';

export const ROWS = 150, FIRST = 9, LAST = FIRST + ROWS - 1; // data rows 9..158
export const REF_FIRST = 27, REF_ROWS = 10, REF_LAST = REF_FIRST + REF_ROWS - 1; // per-reference table rows 27..36
const rg = (c) => `$${c}$${FIRST}:$${c}$${LAST}`;
const C = rg('C'), D = rg('D'), E = rg('E');

/** Results block (G label, H value, I explanation): [ref, label, formula, kind, explanation]. */
export const RESULTS = [
  ['H4', 'n (measurements)', `COUNT(${C})`, 'int', 'Rows with both a reference and a measurement.'],
  ['H5', 'Reference values (g)', `COUNTIF(H${REF_FIRST}:H${REF_LAST},">0")`, 'int', 'References listed in the table below that have data.'],
  ['H6', 'Mean reference', `IF(H4=0,"",AVERAGE(${D}))`, 'num', 'Average reference value over all measurements.'],
  ['H7', 'Sxx', `IF(H4=0,"",DEVSQ(${D}))`, 'num', 'Sum of squared deviations of the references.'],
  ['H8', 'Slope', `IF(AND(H4>=3,N(H7)>0),SLOPE(${C},${D}),"")`, 'num', 'Least squares of every bias on its reference.'],
  ['H9', 'Constant', `IF(H8="","",INTERCEPT(${C},${D}))`, 'num', 'Intercept of the bias line.'],
  ['H10', 'S', `IF(H8="","",STEYX(${C},${D}))`, 'num', 'Standard deviation around the line, n - 2 df.'],
  ['H11', 'R-sq', `IF(OR(H8="",N(DEVSQ(${C}))=0),"",RSQ(${C},${D}))`, 'p', 'Share of the bias variation explained by the line.'],
  ['H12', 'SE slope', 'IF(N(H10)>0,H10/SQRT(H7),"")', 'num', 'S / sqrt(Sxx).'],
  ['H13', 'SE constant', 'IF(N(H10)>0,H10*SQRT(1/H4+H6^2/H7),"")', 'num', 'S x sqrt(1/n + mean reference^2 / Sxx).'],
  ['H14', 'p slope', 'IF(H12="","",_xlfn.T.DIST.2T(ABS(H8/H12),H4-2))', 'p', 'Below 0.05: linearity is present.'],
  ['H15', 'p constant', 'IF(H13="","",_xlfn.T.DIST.2T(ABS(H9/H13),H4-2))', 'p', 'Below 0.05: the constant differs from 0.'],
  ['H16', 'Linearity', 'IF(AND(H8<>"",N(B4)>0),ABS(H8)*B4,"")', 'num', '|slope| x process variation.'],
  ['H17', '%Linearity', 'IF(H8="","",100*ABS(H8))', 'pct', '100 x |slope|.'],
  ['H18', 'Average bias', `IF(H4=0,"",AVERAGE(${C}))`, 'num', 'Mean of all biases.'],
  ['H19', '%Bias', 'IF(AND(H4>0,N(B4)>0),100*ABS(H18)/B4,"")', 'pct', '100 x |average bias| / process variation.'],
  ['H20', 'Pooled std dev of bias', `IF(AND(H4-H5>0,H4=SUM(H${REF_FIRST}:H${REF_LAST})),SQRT(SUM(${E})/(H4-H5)),"")`, 'num', 'Within-reference spread, n - g df.'],
  ['H21', 'p average bias', 'IF(N(H20)>0,_xlfn.T.DIST.2T(ABS(H18)/(H20/SQRT(H4)),H4-H5),"")', 'p', 'Below 0.05: the average bias differs from 0.'],
  ['H22', 'Linearity verdict', 'IF(H14="","",IF(H14<0.05,"Linearity present","No significant linearity"))', 'str', 'Slope t-test at 0.05.'],
  ['H23', 'Data check', `IF(H4=0,"",IF(H4=SUM(H${REF_FIRST}:H${REF_LAST}),"All measurements in the table","Add every reference to the table"))`, 'str', 'The pooled std dev needs every reference listed in G27:G36.'],
];

/** Per-reference table columns (row r): H n, I average bias, J std dev, K t, L p, M %bias, N significant. */
export const refRow = (r) => ({
  [`H${r}`]: `IF(ISNUMBER(G${r}),COUNTIF(${D},G${r}),"")`,
  [`I${r}`]: `IF(N(H${r})>0,AVERAGEIF(${D},G${r},${C}),"")`,
  [`J${r}`]: `IF(N(H${r})>1,SQRT(SUMIF(${D},G${r},${E})/(H${r}-1)),"")`,
  [`K${r}`]: `IF(N(J${r})>0,ABS(I${r})/(J${r}/SQRT(H${r})),"")`,
  [`L${r}`]: `IF(K${r}="","",_xlfn.T.DIST.2T(K${r},H${r}-1))`,
  [`M${r}`]: `IF(AND(N(H${r})>0,N($B$4)>0),100*ABS(I${r})/$B$4,"")`,
  [`N${r}`]: `IF(L${r}="","",IF(L${r}<0.05,"Significant","Not significant"))`,
});
const REF_KIND = { H: 'int', I: 'num', J: 'num', K: 'num', L: 'p', M: 'pct', N: 'str' };

export function sampleStudy() {
  const ps = parseStudy(EXAMPLE);
  if (!ps.ok) throw new Error('example did not parse');
  return { groups: ps.groups, processVariation: Number(EXAMPLE_SETTINGS.processVariation) };
}
const rowsOf = (st) => st.groups.flatMap((g) => g.values.map((z) => [g.reference, z]));

/** Cached value of every formula cell, from linearity.js compute() (the same code as the online calculator). */
export function computeCells(st) {
  const v = {}, data = rowsOf(st), pv = st.processVariation > 0 ? st.processVariation : null;
  const r = data.length ? compute(st.groups, { processVariation: pv, method: 'sd' }) : null;
  const listed = st.groups.slice(0, REF_ROWS);
  data.forEach(([x, z], i) => {
    const row = FIRST + i, g = r.refs.find((q) => q.reference === x);
    v[`C${row}`] = z - x; v[`D${row}`] = x; v[`E${row}`] = (z - x - g.avgBias) ** 2;
  });
  for (let i = data.length; i < ROWS; i++) { const row = FIRST + i; v[`C${row}`] = ''; v[`D${row}`] = ''; v[`E${row}`] = ''; }
  for (let i = 0; i < REF_ROWS; i++) {
    const row = REF_FIRST + i, q = r && listed[i] ? r.refs[i] : null;
    v[`H${row}`] = q ? q.m : ''; v[`I${row}`] = q ? q.avgBias : ''; v[`J${row}`] = q && q.m > 1 ? q.sd : '';
    v[`K${row}`] = q && q.sd > 0 ? q.t : ''; v[`L${row}`] = q && q.sd > 0 ? q.p : '';
    v[`M${row}`] = q && pv ? q.pctBias : ''; v[`N${row}`] = v[`L${row}`] === '' ? '' : q.p < 0.05 ? 'Significant' : 'Not significant';
  }
  const n = data.length;
  v.H4 = n; v.H5 = r ? listed.length : 0;
  if (!n) { for (const [ref] of RESULTS.slice(2)) v[ref] = ''; return v; }
  v.H6 = r.xbar; v.H7 = r.sxx;
  const fit = n >= 3 && r.sxx > 0;
  v.H8 = fit ? r.slope : ''; v.H9 = fit ? r.constant : ''; v.H10 = fit ? r.s : ''; v.H11 = fit && r.rsq != null ? r.rsq : '';
  const ok = fit && r.s > 0;
  v.H12 = ok ? r.seSlope : ''; v.H13 = ok ? r.seConst : ''; v.H14 = ok ? r.pSlope : ''; v.H15 = ok ? r.pConst : '';
  v.H16 = fit && pv ? r.linearity : ''; v.H17 = fit ? r.pctLinearity : '';
  v.H18 = r.avgBias; v.H19 = pv ? r.pctBias : '';
  const allListed = st.groups.length <= REF_ROWS;
  v.H20 = r.dfBias > 0 && allListed ? r.sPooled : ''; v.H21 = v.H20 > 0 ? r.pBias : '';
  v.H22 = v.H14 === '' ? '' : r.pSlope < 0.05 ? 'Linearity present' : 'No significant linearity';
  v.H23 = allListed ? 'All measurements in the table' : 'Add every reference to the table';
  return v;
}

export function formulas() {
  const f = Object.fromEntries(RESULTS.map(([ref, , fx]) => [ref, fx]));
  for (let i = 0; i < ROWS; i++) {
    const r = FIRST + i;
    f[`C${r}`] = `IF(AND(ISNUMBER(A${r}),ISNUMBER(B${r})),B${r}-A${r},"")`;
    f[`D${r}`] = `IF(C${r}="","",A${r})`;
    f[`E${r}`] = `IF(C${r}="","",(C${r}-AVERAGEIF(${D},D${r},${C}))^2)`;
  }
  for (let i = 0; i < REF_ROWS; i++) Object.assign(f, refRow(REF_FIRST + i));
  return f;
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inl = (ref, v, s = 0) => `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
const num = (ref, v, s = 0) => `<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${v}</v></c>`;
const cached = (v) => (typeof v === 'number' ? Number(v.toPrecision(15)) : v);
// Styles: 1 header, 2 input (yellow), 3 bold label, 4 0.000 (p), 5 0.00"%" (value already in percent), 6 integer, 7 title, 8 grey note,
// 9 0.000000, 10 bold 0.000000 (slope), 11 grey 0.000000 (helper columns C:E, formulas only).
const KIND_STYLE = { num: 9, pct: 5, int: 6, str: 3, p: 4 };
export const SHEET = 'Gage Linearity and Bias';
export const PRINT_AREA = `'${SHEET}'!$A$1:$N$${LAST + 2}`;

export function sheetXML(study = sampleStudy()) {
  const vals = computeCells(study), fs = formulas(), data = rowsOf(study);
  const rows = new Map();
  const put = (r, cell) => { if (!rows.has(r)) rows.set(r, []); rows.get(r).push(cell); };
  const fcell = (ref, s) => {
    const v = cached(vals[ref] ?? '');
    const isStr = typeof v === 'string';
    put(Number(ref.replace(/^[A-Z]+/, '')), `<c r="${ref}"${s ? ` s="${s}"` : ''}${isStr ? ' t="str"' : ''}><f>${xml(fs[ref])}</f><v>${xml(v)}</v></c>`);
  };
  put(1, inl('A1', 'Gage Linearity and Bias Study template (AIAG MSA / Minitab method) - Jarbas Labs', 7));
  put(2, inl('A2', 'Measure 5 or more reference parts across the gage range, 10+ times each. One measurement per row: type the reference and the measurement in the yellow cells, and list each reference once in G27:G36.', 8));
  put(3, inl('A3', 'Setting', 1)); put(3, inl('B3', 'Value', 1));
  put(3, inl('G3', 'Results', 1)); put(3, inl('H3', 'Value', 1)); put(3, inl('I3', 'What the formula does', 1));
  put(4, inl('A4', 'Process variation', 3));
  put(4, study.processVariation > 0 ? num('B4', study.processVariation, 2) : '<c r="B4" s="2"/>');
  put(5, inl('A5', '6 x process std dev, or the study variation of a gage R&R. Optional: needed for Linearity and %Bias.', 8));
  put(8, inl('A8', 'Reference', 1)); put(8, inl('B8', 'Measurement', 1)); put(8, inl('C8', 'Bias', 1)); put(8, inl('D8', 'x used', 1)); put(8, inl('E8', 'Sq. dev. (helper)', 1));
  for (let i = 0; i < ROWS; i++) {
    const r = FIRST + i, d = data[i];
    put(r, d ? num(`A${r}`, d[0], 2) : `<c r="A${r}" s="2"/>`);
    put(r, d ? num(`B${r}`, d[1], 2) : `<c r="B${r}" s="2"/>`);
    fcell(`C${r}`, 11); fcell(`D${r}`, 11); fcell(`E${r}`, 11);
  }
  for (const [ref, label, , kind, why] of RESULTS) {
    const r = Number(ref.slice(1));
    put(r, inl(`G${r}`, label, 3)); fcell(ref, ref === 'H8' ? 10 : KIND_STYLE[kind]); if (why) put(r, inl(`I${r}`, why, 8));
  }
  const heads = ['Reference', 'n', 'Average bias', 'Std dev', 't', 'p', '%Bias', 'Bias test'];
  heads.forEach((h, i) => put(REF_FIRST - 1, inl(`${String.fromCharCode(71 + i)}${REF_FIRST - 1}`, h, 1)));
  put(REF_FIRST - 2, inl(`G${REF_FIRST - 2}`, 'Bias per reference (sample standard deviation method)', 3));
  for (let i = 0; i < REF_ROWS; i++) {
    const r = REF_FIRST + i, g = study.groups[i];
    put(r, g ? num(`G${r}`, g.reference, 2) : `<c r="G${r}" s="2"/>`);
    for (const ref of Object.keys(refRow(r))) fcell(ref, KIND_STYLE[REF_KIND[ref[0]]]);
  }
  put(LAST + 2, inl(`A${LAST + 2}`, 'Formulas as in Minitab\'s Gage Linearity and Bias Study help (bias tests: sample standard deviation method, an option in Minitab. Minitab\'s default range method, also the default of the online calculator, can give other p-values and conclusions: on the AIAG example the average bias is p 0.089 here and 0.040 with the range method). Free from jarbaslabs.dev/calibration/gage-linearity-and-bias-study/', 8));
  const colIdx = (ref) => ref.match(/^[A-Z]+/)[0].split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
  const sheetRows = [...rows.keys()].sort((a, b) => a - b).map((r) => {
    const cells = rows.get(r).sort((a, b) => colIdx(a.match(/r="([A-Z]+\d+)"/)[1]) - colIdx(b.match(/r="([A-Z]+\d+)"/)[1]));
    return `<row r="${r}">${cells.join('')}</row>`;
  });
  const widths = [18, 14, 12, 10, 14, 3, 26, 14, 14, 12, 10, 10, 10, 16];
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${FIRST - 1}" topLeftCell="A${FIRST}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${FIRST}" sqref="A${FIRST}"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>` +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${sheetRows.join('')}</sheetData>` +
    '<conditionalFormatting sqref="H22">' +
    `<cfRule type="expression" dxfId="2" priority="1"><formula>${xml('$H$22="No significant linearity"')}</formula></cfRule>` +
    `<cfRule type="expression" dxfId="0" priority="2"><formula>${xml('$H$22="Linearity present"')}</formula></cfRule></conditionalFormatting>` +
    `<conditionalFormatting sqref="N${REF_FIRST}:N${REF_LAST}"><cfRule type="expression" dxfId="0" priority="3"><formula>${xml(`$N${REF_FIRST}="Significant"`)}</formula></cfRule></conditionalFormatting>` +
    '<printOptions gridLines="1"/>' +
    '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
    '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    `<headerFooter><oddHeader>${xml('&LGage linearity and bias study&RPrinted &D')}</oddHeader><oddFooter>${xml('&L&F&RPage &P of &N')}</oddFooter></headerFooter>` +
    '</worksheet>';
}

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="3"><numFmt numFmtId="164" formatCode="0.000"/><numFmt numFmtId="165" formatCode="0.00&quot;%&quot;"/><numFmt numFmtId="166" formatCode="0.000000"/></numFmts>' +
  '<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font>' +
  '<font><sz val="10"/><color rgb="FF555555"/><name val="Calibri"/></font></fonts>' +
  '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF0F3D3E"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="12"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>' +
  '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="166" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>' +
  '<xf numFmtId="166" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '<dxfs count="3">' +
  '<dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf>' +
  '<dxf><font><color rgb="FF9C5700"/></font><fill><patternFill><bgColor rgb="FFFFEB9C"/></patternFill></fill></dxf>' +
  '<dxf><font><color rgb="FF006100"/></font><fill><patternFill><bgColor rgb="FFC6EFCE"/></patternFill></fill></dxf>' +
  '</dxfs></styleSheet>';

/** The .xlsx as bytes. */
export function linearityXLSX(study = sampleStudy()) {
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
      '<dc:title>Gage Linearity and Bias Study template</dc:title><dc:creator>Jarbas Labs</dc:creator></cp:coreProperties>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets><sheet name="${SHEET}" sheetId="1" r:id="rId1"/></sheets>` +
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
