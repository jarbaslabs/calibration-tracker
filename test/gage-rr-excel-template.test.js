import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gageXLSX, sheetXML, sampleStudy, computeCells, formulas, RESULTS, PART_COLS, OPS, SUMMARY } from '../site/gage-rr-excel-template/gagexlsx.js';
import { unzipStore } from '../site/log-template/logtemplate.js';
import { averageRange, verdict } from '../site/gage-rr-calculator/gagerr.js';

const dir = new URL('../site/gage-rr-excel-template/', import.meta.url);
const dec = new TextDecoder();
const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Parse sheet1.xml into {ref: {f, v, t}}. */
function parseSheet(xml) {
  const cells = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const [, ref, attrs, body = ''] = m;
    const f = body.match(/<f>([\s\S]*?)<\/f>/), v = body.match(/<v>([\s\S]*?)<\/v>/), t = body.match(/<t[^>]*>([\s\S]*?)<\/t>/);
    const type = (attrs.match(/t="(\w+)"/) || [])[1];
    cells[ref] = { f: f ? unxml(f[1]) : null, type,
      v: t ? unxml(t[1]) : v ? (type === 'str' ? unxml(v[1]) : Number(v[1])) : null };
  }
  return cells;
}

/** Tiny spreadsheet evaluator for the functions this template uses (an independent check of the formulas). */
function evaluate(cells) {
  const memo = {};
  const col = (r) => r.match(/^[A-Z]+/)[0], row = (r) => Number(r.replace(/^[A-Z]+/, ''));
  const V = (ref) => {
    if (ref in memo) return memo[ref];
    const c = cells[ref];
    let out;
    if (!c) out = null;
    else if (c.f) out = run(c.f);
    else out = c.v === '' ? null : c.v;
    memo[ref] = out;
    return out;
  };
  const R = (a, b) => {
    const out = [];
    for (let ci = col(a).charCodeAt(0); ci <= col(b).charCodeAt(0); ci++)
      for (let ri = row(a); ri <= row(b); ri++) out.push(V(String.fromCharCode(ci) + ri));
    return out;
  };
  const nums = (args) => args.flat().filter((x) => typeof x === 'number');
  const fn = {
    IF: (c, a, b = false) => (c ? a : b), COUNT: (...a) => nums(a).length,
    AVERAGE: (...a) => { const n = nums(a); return n.reduce((x, y) => x + y, 0) / n.length; },
    MAX: (...a) => Math.max(...nums(a)), MIN: (...a) => Math.min(...nums(a)), SQRT: Math.sqrt, INT: Math.floor,
    N: (x) => (typeof x === 'number' ? x : 0), CHOOSE: (i, ...a) => a[i - 1],
    COUNTIF: (arr, crit) => { const lim = Number(crit.slice(1)); return nums([arr]).filter((x) => x > lim).length; },
  };
  const run = (f) => {
    const js = f
      .replace(/"[^"]*"|([A-Z]+\d+):([A-Z]+\d+)|\b([A-Z]+)\(|\b([A-Z]+\d+)\b|\^|&|<=|>=|=/g, (m, a, b, name, ref) => {
        if (m.startsWith('"')) return JSON.stringify(m.slice(1, -1));
        if (a) return `R("${a}","${b}")`;
        if (name) { assert.ok(fn[name], 'unknown function ' + name); return `fn.${name}(`; }
        if (ref) return `V("${ref}")`;
        return { '^': '**', '&': '+', '<=': '<=', '>=': '>=', '=': '===' }[m];
      });
    return new Function('fn', 'R', 'V', `return (${js});`)(fn, R, V);
  };
  return V;
}

const sheetOf = (bytes) => dec.decode(unzipStore(bytes).find((f) => f.name === 'xl/worksheets/sheet1.xml').data);
const close = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

test('committed .xlsx is the current build and a valid stored zip', () => {
  const built = gageXLSX();
  const file = new Uint8Array(readFileSync(new URL('gage-rr-excel-template.xlsx', dir)));
  assert.deepEqual(file, built, 'run node scripts/build-gage-rr-template.js');
  const files = unzipStore(file);
  for (const n of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml'])
    assert.ok(files.some((f) => f.name === n), n);
  assert.ok(files.every((f) => f.crcOk && f.method === 0));
  assert.match(dec.decode(files.find((f) => f.name === 'xl/workbook.xml').data), /fullCalcOnLoad="1"/);
});

test('cached values match gagerr.js Average & Range on the sample study', () => {
  const s = sampleStudy();
  assert.equal(s.data.length, 10); assert.equal(s.data[0].length, 3); assert.equal(s.data[0][0].length, 3);
  const cells = parseSheet(sheetOf(gageXLSX()));
  const ar = averageRange(s.data, { k: 6, tolerance: s.tolerance });
  assert.equal(ar.available, true);
  const pct = (src) => ar.rows.find((r) => r.source.startsWith(src));
  const expect = { B29: ar.rbar, B30: ar.xdiff, B31: ar.rp, B32: ar.ucl, B34: ar.EV, B35: ar.AV, B36: ar.GRR, B37: ar.PV, B38: ar.TV,
    B39: pct('Repeatability').pctStudy, B40: pct('Reproducibility').pctStudy, B41: pct('Total Gage').pctStudy, B42: pct('Part-to-part').pctStudy,
    B44: pct('Repeatability').pctTol, B45: pct('Reproducibility').pctTol, B46: pct('Total Gage').pctTol, B43: ar.ndc, B33: ar.outOfControl.length };
  for (const [ref, want] of Object.entries(expect)) { assert.ok(cells[ref].f, ref + ' has a formula'); close(cells[ref].v, want, ref); }
  ar.xbarOp.forEach((x, j) => close(cells[`M${OPS[j].avg}`].v, x, 'xbar op ' + j));
  ar.rbarOp.forEach((x, j) => close(cells[`M${OPS[j].rng}`].v, x, 'rbar op ' + j));
  ar.partMeans.forEach((x, i) => close(cells[`${PART_COLS[i]}23`].v, x, 'part ' + i));
  const basis = Math.max(pct('Total Gage').pctStudy, pct('Total Gage').pctTol);
  assert.equal(cells.B48.v, verdict(basis, ar.ndc).label.split(' ')[0]);
  assert.equal(cells.K5.v, cells.B48.v); close(cells.H5.v, cells.B41.v, 'summary %GRR'); assert.equal(cells.J5.v, ar.ndc);
  assert.equal(cells.B48.type, 'str');
  // inputs are plain numbers, typed where the sheet expects them
  assert.equal(cells.C8.v, s.data[0][0][0]); assert.equal(cells.L20.v, s.data[9][2][2]); assert.equal(cells.A13.v, 'Ben');
  assert.equal(cells.B4.v, 0.4); assert.equal(cells.B5.v, 6);
});

test('formulas reference the right cells and recompute to the cached values', () => {
  const xml = sheetOf(gageXLSX());
  const cells = parseSheet(xml);
  assert.equal(cells.C11.f, 'IF(COUNT(C8:C10)=0,"",AVERAGE(C8:C10))');
  assert.equal(cells.L22.f, 'IF(COUNT(L18:L20)=0,"",MAX(L18:L20)-MIN(L18:L20))');
  assert.equal(cells.E23.f, 'IF(COUNT(E8:E10,E13:E15,E18:E20)=0,"",AVERAGE(E8:E10,E13:E15,E18:E20))');
  assert.equal(cells.M16.f, 'AVERAGE(C13:L15)');
  assert.equal(cells.M22.f, 'AVERAGE(C22:L22)');
  assert.equal(cells.B34.f, 'B29*K26'); assert.equal(cells.K26.v, 0.5908); assert.equal(cells.K27.v, 0.5231); assert.equal(cells.K29.v, 2.574);
  assert.equal(cells.B32.f, 'K29*B29'); assert.equal(cells.B37.f, 'B31*K28');
  assert.equal(cells.B35.f, 'SQRT(MAX(0,(B30*K27)^2-B34^2/(B26*B27)))');
  assert.equal(cells.B41.f, '100*B36/B38');
  assert.equal(cells.B46.f, 'IF(N(B4)>0,100*B5*B36/B4,"")');
  assert.match(cells.B48.f, /^IF\(B47<10,"Acceptable",IF\(B47<=30,/);
  for (const m of xml.matchAll(/<f>([\s\S]*?)<\/f>/g)) assert.ok(!/[<>"]/.test(m[1]), 'escaped formula ' + m[1]);
  for (const f of Object.values(formulas())) {
    assert.equal([...f].filter((c) => c === '(').length, [...f].filter((c) => c === ')').length, f);
    assert.equal([...f].filter((c) => c === '"').length % 2, 0, f);
  }
  const V = evaluate(cells);
  for (const [ref, c] of Object.entries(cells)) if (c.f) {
    if (typeof c.v === 'number') close(V(ref), c.v, 'eval ' + ref); else assert.equal(V(ref), c.v, 'eval ' + ref);
  }
  for (const [ref] of RESULTS) assert.ok(cells[ref], ref);
  assert.match(xml, /<conditionalFormatting sqref="C12:L12 C17:L17 C22:L22">/);
});

test('fewer parts and no tolerance: formulas still agree with gagerr.js', () => {
  const s = sampleStudy();
  const small = { ...s, data: s.data.slice(0, 5), tolerance: undefined };
  const cells = parseSheet(sheetXML(small));
  assert.equal(cells.H8.v ?? null, null, 'unused part column is empty');
  const V = evaluate(cells);
  const ar = averageRange(small.data, { k: 6 });
  close(V('K28'), 0.4030, 'K3 for 5 parts');
  close(V('B36'), ar.GRR, 'GRR'); close(V('B37'), ar.PV, 'PV'); close(V('B41'), ar.grr.pctStudy, '%GRR');
  assert.equal(V('B46'), ''); assert.equal(cells.B46.v, '');
  assert.equal(V('B43'), ar.ndc);
  assert.equal(V('H23'), '');
  const v = computeCells(small);
  close(v.B41, ar.grr.pctStudy, 'computeCells %GRR');
});

test('page: keyword in title/H1/URL, download link, JSON-LD, analytics, links, sitemap, llms.txt', () => {
  const site = new URL('../site/', import.meta.url);
  const html = readFileSync(new URL('gage-rr-excel-template/index.html', site), 'utf8');
  assert.match(html, /<title>Gage R&amp;R Excel Template/);
  assert.match(html, /<h1>Gage R&amp;R Excel Template/);
  assert.match(html, /https:\/\/jarbaslabs\.dev\/calibration\/gage-rr-excel-template\//);
  assert.match(html, /href="gage-rr-excel-template\.xlsx" download/);
  assert.match(html, /href="\.\.\/gage-rr-calculator\/"/);
  assert.match(html, /href="\.\.\/"/);
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline handlers');
  assert.ok(!/<script(?![^>]*application\/ld\+json)(?![^>]*\bsrc=)[^>]*>/.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'no inline scripts');
  assert.match(html, /cloudflareinsights/);
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  const v = computeCells(sampleStudy());
  assert.ok(html.includes(`%GRR ${v.B41.toFixed(1)}% of TV, ${v.B46.toFixed(1)}% of tolerance, ndc ${v.B43}, verdict ${v.B48.split(' ')[0]}`), 'sample numbers on the page match the file');
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/gage-rr-excel-template\//);
  assert.match(readFileSync(new URL('llms.txt', site), 'utf8'), /calibration\/gage-rr-excel-template\//);
  for (const p of ['index.html', 'gage-rr-calculator/index.html', 'log-template/index.html']) assert.match(readFileSync(new URL(p, site), 'utf8'), /gage-rr-excel-template\//, p);
});

const colN = (ref) => ref.match(/^[A-Z]+/)[0].split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
const colL = (n) => String.fromCharCode(64 + n);

test('layout: print setup, element order, widths, free space next to explanations, summary, frozen header', () => {
  const bytes = gageXLSX();
  const xml = sheetXML();
  const cells = parseSheet(xml);
  // CT_Worksheet order: sheetPr first, then sheetViews ... printOptions, pageMargins, pageSetup, headerFooter, rowBreaks
  const order = ['<sheetPr>', '<sheetViews>', '<sheetFormatPr', '<cols>', '<sheetData>', '<conditionalFormatting', '<printOptions', '<pageMargins', '<pageSetup', '<headerFooter>', '<rowBreaks'];
  const pos = order.map((t) => xml.indexOf(t));
  pos.forEach((p, i) => assert.ok(p > 0, order[i] + ' present'));
  for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `${order[i]} after ${order[i - 1]}`);
  assert.ok(xml.indexOf('<sheetPr>') === xml.indexOf('<worksheet') + xml.slice(xml.indexOf('<worksheet')).indexOf('>') + 1, 'sheetPr is the first child');
  assert.match(xml, /<sheetPr><pageSetUpPr fitToPage="1"\/><\/sheetPr>/);
  assert.match(xml, /<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"\/>/);
  assert.match(xml, /<printOptions gridLines="1"\/>/);
  assert.match(xml, /<brk id="24" max="16383" man="1"\/>/);
  assert.match(xml, /<oddFooter>&amp;L&amp;F&amp;RPage &amp;P of &amp;N<\/oddFooter>/);
  assert.match(xml, /<pane xSplit="2" ySplit="7" topLeftCell="C8" activePane="bottomRight" state="frozen"\/>/);
  const wb = dec.decode(unzipStore(bytes).find((f) => f.name === 'xl/workbook.xml').data);
  assert.match(wb, /<\/sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'Gage R&amp;R'!\$A\$1:\$M\$51<\/definedName><\/definedNames><calcPr/);
  const widths = Object.fromEntries([...xml.matchAll(/<col min="(\d+)" max="\d+" width="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]));
  assert.ok(widths[2] >= 20, 'column B >= 20');
  for (let c = 3; c <= 12; c++) assert.equal(widths[c], 10, 'part column ' + colL(c) + ' width 10');
  // verdict texts fit in column B
  for (const r of ['B48', 'B49']) assert.ok(String(cells[r].v).length <= widths[2] - 2, r + ' fits');
  for (const v of ['Acceptable', 'Marginal', 'Unacceptable', 'Below 5']) assert.ok(v.length <= widths[2] - 2);
  // explanations in column C run free: nothing filled in D..G on any results row, so the text is not cut
  for (const [ref] of RESULTS) {
    const r = ref.slice(1);
    for (let c = 4; c <= 7; c++) assert.ok(!cells[colL(c) + r], `${colL(c)}${r} empty next to C${r}`);
    const t = String(cells['C' + r].v); assert.ok(t.length <= 5 * 10 + 4 || [4, 5, 6, 7, 8, 9, 10, 11, 12, 13].every((c) => !cells[colL(c) + r]), 'C' + r + ' room');
  }
  // labels of the constants block are not cut by the value cell (H label spans H..J)
  const blank = (c) => !c || (c.v == null && c.f == null); // row 25: header fill only, no content
  for (let r = 25; r <= 29; r++) { assert.ok(r === 25 ? blank(cells['I' + r]) && blank(cells['J' + r]) : !cells['I' + r] && !cells['J' + r]); assert.ok(String(cells['H' + r].v).length <= 30); }
  // summary at the top points at the results
  for (const [c, , src] of SUMMARY) { assert.equal(cells[c + '5'].f, src); assert.ok(cells[c + '4'].v); }
  assert.match(xml, /<conditionalFormatting sqref="B48 K5">/);
  // results in units use 0.000000 (style 9), so micrometre-resolution data is not shown as 0.0000
  for (const ref of ['B34', 'B35', 'B36', 'B37', 'B38']) assert.match(xml, new RegExp(`<c r="${ref}" s="9">`));
  // every cell reference in every formula points at a cell that exists or an input cell
  const inputs = new Set(); OPS.forEach((o) => PART_COLS.forEach((c) => { for (let t = 0; t < 3; t++) inputs.add(`${c}${o.row + t}`); }));
  for (const f of Object.values(formulas())) for (const m of f.replace(/"[^"]*"/g, '').matchAll(/\b([A-Z]+)(\d+)\b/g)) {
    const ref = m[0];
    if (/^[A-Z]+\d+$/.test(ref) && colN(ref) <= 13) assert.ok(cells[ref] || inputs.has(ref), 'formula ref resolves: ' + ref + ' in ' + f);
  }
});

test('micrometre-resolution data: results stay non-zero and the evaluator still matches gagerr.js', () => {
  const s = sampleStudy();
  const tiny = { ...s, data: s.data.map((p) => p.map((o) => o.map((x) => Math.round(x * 1e3) / 1e7))), tolerance: 0.004 };
  const cells = parseSheet(sheetXML(tiny));
  const V = evaluate(cells);
  const ar = averageRange(tiny.data, { k: 6, tolerance: tiny.tolerance });
  close(V('B34'), ar.EV, 'EV'); close(V('B36'), ar.GRR, 'GRR'); close(V('B41'), ar.grr.pctStudy, '%GRR');
  assert.ok(Number(V('B36').toFixed(6)) > 0, 'GRR visible at 0.000000');
});
