import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import {
  PRESETS, FOOTER, judge, tolerance, evalPoint, overall, certCSV, trackerItem, addToTrackerList, nextDueDate, normalize, num,
  formulaSafe, summary, TRACKER_KEY,
} from '../site/certificate-template/cert.js';
import { parseCSV, normalizeItem, nextDue } from '../site/calib.js';

const site = new URL('../site/', import.meta.url);
const html = readFileSync(new URL('certificate-template/index.html', site), 'utf8');
const pageJs = readFileSync(new URL('certificate-template/page.js', site), 'utf8');

test('numbers and tolerances', () => {
  assert.equal(num('1,5'), 1.5); assert.equal(num('+0.02'), 0.02); assert.equal(num('-3'), -3);
  assert.equal(num('abc'), null); assert.equal(num(''), null); assert.equal(num('1.2.3'), null);
  assert.equal(tolerance('0.03', '50'), 0.03);
  assert.equal(tolerance('4%', '60'), 2.4);
  assert.equal(tolerance('±0.1', '5'), 0.1);
  assert.equal(tolerance('x', '5'), null);
});

test('pass/fail per point, edges included', () => {
  assert.equal(judge('50.03', '50', '0.03'), 'pass'); // exactly on the limit
  assert.equal(judge('10.01', '10', '0.01'), 'pass'); // floating point edge
  assert.equal(judge('50.031', '50', '0.03'), 'fail');
  assert.equal(judge('49.97', '50', '0.03'), 'pass');
  assert.equal(judge('62.5', '60', '4%'), 'fail');
  assert.equal(judge('62.4', '60', '4%'), 'pass');
  assert.equal(judge('', '60', '4%'), '');
  const p = evalPoint({ nominal: '25', asFound: '25.006', asLeft: '', tol: '0.004' });
  assert.deepEqual([p.found, p.left, p.errorFound], ['fail', 'fail', '0.006']); // empty as left = as found
  const q = evalPoint({ nominal: '25', asFound: '25.006', asLeft: '25.001', tol: '0.004' });
  assert.deepEqual([q.found, q.left], ['fail', 'pass']);
});

test('overall result and summary for the tracker', () => {
  const pts = [{ nominal: '0', asFound: '0.01', asLeft: '0', tol: '0.005' }, { nominal: '10', asFound: '10', tol: '0.01' }];
  assert.deepEqual(overall(pts), { result: 'pass', foundOut: 1, judged: 2 });
  assert.equal(overall([{ nominal: '10', asFound: '11', tol: '0.5' }]).result, 'fail');
  assert.equal(overall([{ nominal: '', asFound: '', tol: '' }]).result, '');
  assert.deepEqual(summary(pts), { asFound: 'Out of tolerance (1 of 2 points)', asLeft: 'In tolerance, adjusted' });
});

test('every preset has test points with usable tolerances', () => {
  for (const k of ['scale', 'pressure', 'caliper', 'micrometer', 'thermometer', 'torque']) {
    assert.ok(PRESETS[k].points.length >= 3, k);
    for (const [n, t] of PRESETS[k].points) assert.notEqual(tolerance(t, n), null, `${k} ${n}`);
    assert.match(html, new RegExp(`<option value="${k}">`), k);
  }
  assert.ok(PRESETS.generic);
});

test('next due from interval units', () => {
  assert.equal(nextDueDate('2026-01-31', 1, 'months'), '2026-02-28');
  assert.equal(nextDueDate('2026-03-15', 1, 'years'), '2027-03-15');
  assert.equal(nextDueDate('2026-03-15', 2, 'weeks'), '2026-03-29');
  assert.equal(nextDueDate('2026-03-15', 0, 'months'), '');
  assert.equal(normalize({ date: '2026-03-15', interval: '6', unitInterval: 'months', dueOverride: '2026-08-01' }).due, '2026-08-01');
});

test('CSV neutralizes formulas and ends with the fixed footer', () => {
  assert.equal(formulaSafe('=HYPERLINK("x")'), '\'=HYPERLINK("x")');
  for (const c of ['+1', '-1', '@SUM(A1)', '\tx', '\rx']) assert.equal(formulaSafe(c)[0], "'");
  const csv = certCSV({ certNo: '=cmd|"/c calc"!A1', instrument: '@evil', technician: '+x', notes: 'line1\nline2, "q"',
    date: '2026-03-15', interval: '12', unitInterval: 'months', points: [{ nominal: '-1', asFound: '-1.01', tol: '0.02' }] });
  const rows = parseCSV(csv);
  const val = (label) => rows.find((r) => r[0] === label)[1];
  assert.equal(val('Certificate no.'), '\'=cmd|"/c calc"!A1');
  assert.equal(val('Instrument'), "'@evil");
  assert.equal(val('Calibrated by'), "'+x");
  assert.equal(val('Notes'), 'line1\nline2, "q"');
  assert.equal(val('Next due'), '2027-03-15');
  assert.equal(val('Result'), 'Pass');
  const pt = rows.find((r) => r[0] === "'-1");
  assert.ok(pt, 'negative nominal is quoted as text');
  for (const r of rows) for (const cell of r) assert.doesNotMatch(cell, /^[=+@\t\r]/);
  assert.match(csv.trimEnd().split('\r\n').pop(), new RegExp(FOOTER.replace(/\./g, '\\.')));
});

test('tracker item uses the tracker format and merges into its list', () => {
  assert.equal(TRACKER_KEY, 'jl-calibration-v1');
  assert.match(trackerItem({ date: '2026-03-15', interval: '12' }).error, /ID/);
  const { item } = trackerItem({ instrumentId: ' CAL-9 ', instrument: 'Caliper', location: 'QC', certNo: 'IC-1', technician: 'A. B', approvedBy: 'C. D',
    date: '2026-03-15', interval: '1', unitInterval: 'years', points: [{ nominal: '50', asFound: '50.05', asLeft: '50.01', tol: '0.03' }] });
  assert.deepEqual(item, { id: 'CAL-9', description: 'Caliper', location: 'QC', last: '2026-03-15', interval: 12, unit: 'months',
    history: [{ date: '2026-03-15', asFound: 'Out of tolerance (1 of 1 points)', asLeft: 'In tolerance, adjusted', cert: 'IC-1', by: 'A. B, approved C. D' }] });
  assert.deepEqual(normalizeItem(item), { ...item, owner: '' });
  assert.equal(nextDue(item), '2027-03-15');
  const old = JSON.stringify([{ id: 'CAL-9', description: 'Old', last: '2025-03-15', interval: 12, unit: 'months', history: [{ date: '2025-03-15' }] }, { id: 'X', last: '2026-01-01', interval: 6 }]);
  const list = addToTrackerList(old, item);
  assert.equal(list.length, 2);
  const merged = list.find((i) => i.id === 'CAL-9');
  assert.deepEqual(merged.history.map((h) => h.date), ['2025-03-15', '2026-03-15']);
  // Merge keeps what the certificate does not carry (owner, location) and never moves "last" back.
  const kept = addToTrackerList(JSON.stringify([{ id: 'CAL-9', owner: 'Ana', location: 'Plant 2', last: '2026-06-01', interval: 12, history: [{ date: '2026-06-01', cert: 'C-2' }] }]),
    trackerItem({ instrumentId: 'CAL-9', date: '2026-03-15', interval: '12' }).item)[0];
  assert.equal(kept.owner, 'Ana'); assert.equal(kept.location, 'Plant 2'); assert.equal(kept.last, '2026-06-01');
  assert.deepEqual(kept.history.map((h) => h.date), ['2026-03-15', '2026-06-01']);
  assert.equal(addToTrackerList('{broken', item).length, 1);
  assert.equal(addToTrackerList('{"a":1}', item).length, 1);
});

test('100k-character input is clipped and stays fast', () => {
  const big = 'A'.repeat(100000);
  const t0 = Date.now();
  const c = normalize({ instrument: big, notes: big, points: Array.from({ length: 500 }, () => ({ nominal: big, asFound: big, tol: big })) });
  certCSV({ instrument: big, notes: big, points: [{ nominal: big }] });
  assert.ok(Date.now() - t0 < 500);
  assert.equal(c.instrument.length, 2000);
  assert.equal(c.notes.length, 10000);
  assert.equal(c.points.length, 50);
});

test('page: keyword in title/H1, canonical, schema, fixed footer, no accreditation claims', () => {
  assert.match(html, /<title>Calibration Certificate Template \(free, printable\)/);
  assert.match(html, /<h1>Calibration Certificate Template \(free, printable\)<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/certificate-template\/">/);
  for (const t of ['"WebApplication"', '"FAQPage"']) assert.ok(html.includes(t), t);
  JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.match(html, /<p class="cert-footer" id="cert-footer">Internal calibration record\. Not an accredited calibration certificate\.<\/p>/);
  assert.equal(FOOTER, 'Internal calibration record. Not an accredited calibration certificate.');
  // The footer is not a form field and page.js restores it.
  assert.doesNotMatch(html, /data-f="footer"/);
  assert.match(pageJs, /textContent !== FOOTER/);
  const css = readFileSync(new URL('certificate-template/certificate.css', site), 'utf8');
  assert.match(css, /@media print/); assert.match(css, /@page/);
  assert.doesNotMatch(css.match(/@media print[\s\S]*/)[0], /\.cert-footer\s*\{[^}]*display:\s*none/);
  for (const w of [/NABL/i, /17025/, /ILAC/, /UKAS/, /A2LA/]) assert.doesNotMatch(html, w, String(w));
  // "accredited" only in explanations: "not an accredited calibration certificate", "an accredited (calibration) laboratory".
  const rest = html.replace(/\b(not )?an accredited (calibration )?(certificate|laboratory)\b/gi, '').replace(/Is this an accredited calibration certificate\?/g, '')
    .replace(/need an accredited calibration laboratory/g, '').replace(/accreditation as such/g, '');
  assert.doesNotMatch(rest, /accredit/i);
  assert.doesNotMatch(html, /\b(ISO|accredited)\s+(seal|logo|badge)/i);
  assert.match(html, /href="\.\.\/iso-9001-7-1-5\/"/);
  for (const l of ['"../"', '"../sticker-generator/"', '"../log-template/"']) assert.ok(html.includes(`href=${l}`), l);
  assert.match(html, /cloudflareinsights/);
});

test('no inline handlers, no innerHTML with user data', () => {
  assert.doesNotMatch(html, /\son[a-z]+=/i);
  assert.doesNotMatch(pageJs, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('sitemap and the other pages link here', () => {
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/certificate-template\//);
  const pages = ['index.html', ...readdirSync(site, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'certificate-template' && existsSync(new URL(`${d.name}/index.html`, site))).map((d) => `${d.name}/index.html`)];
  for (const p of pages) {
    const footer = readFileSync(new URL(p, site), 'utf8').match(/<footer[\s\S]*<\/footer>/)[0];
    assert.match(footer, /certificate-template\/">calibration certificate template/, p);
  }
});

test('security: odd stored tracker lists and object values cannot throw or pollute', () => {
  const { item } = trackerItem({ instrumentId: 'X', date: '2026-01-01', interval: '12', unitInterval: 'months' });
  for (const s of ['[{"id":"X","history":{}}]', '[{"id":"X","history":5}]', '[1,null,"x",{"id":{"toString":1}}]',
    '[{"__proto__":{"polluted":1},"id":"__proto__","constructor":{"prototype":{"p":1}}}]']) {
    assert.ok(addToTrackerList(s, item).some((i) => i.id === 'X'));
  }
  assert.equal(({}).polluted, undefined); assert.equal(({}).p, undefined);
  assert.doesNotThrow(() => normalize({ certNo: { toString: 1 }, points: [{ nominal: { toString: 1 } }] }));
  assert.doesNotThrow(() => certCSV({ notes: { toString: 1 } }));
});
