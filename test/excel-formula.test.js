import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFormulas, exampleCSV, normalizeCol, colNum } from '../site/excel-due-date-formula/formula.js';

test('default layout gives the canonical formulas', () => {
  const f = buildFormulas({});
  assert.deepEqual(f.errors, []);
  assert.equal(f.due, '=EDATE(C2,D2)');
  assert.equal(f.status, '=IF(E2<TODAY(),"OVERDUE",IF(E2-TODAY()<=30,"DUE SOON","OK"))');
  assert.equal(f.left, '=E2-TODAY()');
  assert.equal(f.cf.range, '$A$2:$G$500');
  assert.equal(f.cf.overdue, '=AND($E2<>"",$E2<TODAY())');
  assert.equal(f.cf.soon, '=AND($E2<>"",$E2>=TODAY(),$E2-TODAY()<=30)');
});

test('custom columns, row and units', () => {
  const d = buildFormulas({ last: 'b', interval: 'k', due: 'L', status: 'M', left: 'N', row: 5, unit: 'days', soon: 14 });
  assert.equal(d.due, '=B5+K5');
  assert.equal(d.status, '=IF(L5<TODAY(),"OVERDUE",IF(L5-TODAY()<=14,"DUE SOON","OK"))');
  assert.equal(d.left, '=L5-TODAY()');
  assert.equal(d.cf.range, '$A$5:$N$500');
  assert.equal(buildFormulas({ unit: 'weeks' }).due, '=C2+D2*7');
  assert.equal(buildFormulas({ unit: 'years', row: 3 }).due, '=EDATE(C3,D3*12)');
  const mixed = buildFormulas({ unit: 'column', unitCol: 'AA' });
  assert.equal(mixed.due, '=IF(LEFT(AA2)="d",C2+D2,IF(LEFT(AA2)="w",C2+D2*7,IF(LEFT(AA2)="y",EDATE(C2,D2*12),EDATE(C2,D2))))');
  assert.equal(mixed.cf.range, '$A$2:$AA$500');
});

test('formulas have balanced parentheses and quotes', () => {
  const f = buildFormulas({ unit: 'column' });
  for (const s of [f.due, f.status, f.left, f.cf.overdue, f.cf.soon]) {
    let depth = 0;
    for (const ch of s.replace(/"[^"]*"/g, '')) { if (ch === '(') depth++; if (ch === ')') depth--; assert.ok(depth >= 0, s); }
    assert.equal(depth, 0, s);
    assert.equal((s.match(/"/g) || []).length % 2, 0, s);
    assert.ok(s.startsWith('='));
  }
});

test('bad input is reported, not turned into formulas', () => {
  assert.equal(normalizeCol('1A'), null);
  assert.equal(normalizeCol('XFE'), null);
  assert.equal(normalizeCol('xfd'), 'XFD');
  assert.equal(colNum('AA'), 27);
  assert.equal(buildFormulas({ last: 'C2' }).errors.length, 1);
  assert.equal(buildFormulas({ row: 0 }).errors.length, 1);
  assert.equal(buildFormulas({ soon: -1 }).errors.length, 1);
});

test('example CSV has live formulas with quoted commas', () => {
  const csv = exampleCSV();
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'ID,Description,Last calibration,Interval (months),Due date,Status,Days left');
  assert.equal(lines.length, 6);
  assert.equal(lines[1], 'CAL-001,Digital caliper 0-150 mm,2026-01-15,12,"=EDATE(C2,D2)","=IF(E2<TODAY(),""OVERDUE"",IF(E2-TODAY()<=30,""DUE SOON"",""OK""))",=E2-TODAY()');
  assert.match(lines[5], /"=EDATE\(C6,D6\)"/);
});

test('page: keyword in title and H1, canonical, JSON-LD parses, no external scripts, links', () => {
  const html = readFileSync(new URL('../site/excel-due-date-formula/index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>Calibration Due Date Formula in Excel \(EDATE \+ overdue color\) \| Jarbas Labs<\/title>/);
  assert.match(html, /<h1>Excel formula for calibration due dates<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/jarbaslabs.dev\/calibration\/excel-due-date-formula\/"/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const types = ld.flatMap((x) => x['@graph'] || [x]).map((x) => x['@type']);
  assert.ok(types.includes('HowTo') && types.includes('FAQPage'));
  const live = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(live, /<script[^>]+src="https?:/);
  assert.match(html, /static\.cloudflareinsights\.com/);
  for (const href of ['../', '../due-date-calculator/', '../sticker-generator/', '../calibration-log-template.csv']) assert.ok(html.includes(`href="${href}"`), href);
  assert.match(html, /Or drop your spreadsheet into the free tracker/);
  const sitemap = readFileSync(new URL('../site/sitemap-entry.xml', import.meta.url), 'utf8');
  assert.match(sitemap, /calibration\/excel-due-date-formula\//);
});
