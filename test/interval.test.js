import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { classify, parseHistory, parseCurrent, suggestInterval, trackerRows, rowsToCSV, intervalLabel, LIMITS } from '../site/interval-calculator/interval.js';

const site = new URL('../site/', import.meta.url);
const M = (n) => ({ n, unit: 'months' });

test('classify: in, out and unknown wording', () => {
  for (const s of ['In tolerance', 'IT', 'pass', 'OK', 'Within tolerance', 'Pass after adjustment', 'As found: in tol']) assert.equal(classify(s), 'in', s);
  for (const s of ['Out of tolerance', 'OOT', 'Fail', 'Failed as found, adjusted', 'NOK', 'Exceeds tolerance', 'Non-conforming']) assert.equal(classify(s), 'out', s);
  for (const s of ['', 'adjusted', '10.002 mm', 'John', null, undefined, {}]) assert.equal(classify(s), null, String(s));
});

test('staircase up: N in tolerance in a row lengthens by X%', () => {
  const r = suggestInterval(M(12), ['in', 'in', 'in'], {});
  assert.deepEqual(r.suggested, M(15));
  assert.equal(r.change, 'increase');
  assert.ok(r.reasons.some((x) => /last 3 results are in tolerance/.test(x)));
  // Not enough in a row: keep.
  const k = suggestInterval(M(12), ['in', 'out', 'in', 'in'], {});
  assert.deepEqual(k.suggested, M(12));
  assert.equal(k.change, 'keep');
  // Small intervals still move by at least one unit.
  assert.deepEqual(suggestInterval(M(1), ['in', 'in', 'in'], {}).suggested, M(2));
  assert.deepEqual(suggestInterval(M(12), ['in', 'in'], { streak: 2, increase: 50 }).suggested, M(18));
});

test('staircase down: newest out of tolerance shortens by Y%', () => {
  const r = suggestInterval(M(12), ['in', 'in', 'in', 'out'], {});
  assert.deepEqual(r.suggested, M(6));
  assert.equal(r.change, 'decrease');
  assert.ok(r.reasons.some((x) => /still valid/.test(x)));
  assert.deepEqual(suggestInterval(M(12), ['out'], { decrease: 25 }).suggested, M(9));
  assert.deepEqual(suggestInterval(M(3), ['out'], { decrease: 10 }).suggested, M(2));
});

test('floor and ceiling, also across units, and swapped limits', () => {
  const up = suggestInterval(M(22), ['in', 'in', 'in'], {});
  assert.deepEqual(up.suggested, M(24));
  assert.ok(up.reasons.some((x) => /Capped at the ceiling/.test(x)));
  const down = suggestInterval(M(1), ['out'], {});
  assert.deepEqual(down.suggested, M(1));
  assert.equal(down.change, 'floor'); // was 'keep': at the floor after an OOT is now said plainly
  // Ceiling of 1 year applied to a days interval: 365 days.
  assert.deepEqual(suggestInterval({ n: 360, unit: 'days' }, ['in', 'in', 'in'], { ceiling: { n: 1, unit: 'years' } }).suggested, { n: 365, unit: 'days' });
  // Floor of 30 days on a weeks interval: 5 weeks (rounded up so it never goes below the floor).
  assert.deepEqual(suggestInterval({ n: 6, unit: 'weeks' }, ['out'], { floor: { n: 30, unit: 'days' } }).suggested, { n: 5, unit: 'weeks' });
  const sw = suggestInterval(M(12), [], { floor: M(36), ceiling: M(6) });
  assert.ok(sw.reasons.some((x) => /swapped/.test(x)));
  assert.deepEqual(sw.suggested, M(12));
  // Already above the ceiling: brought down.
  assert.deepEqual(suggestInterval(M(60), [], {}).suggested, M(24));
});

test('units are kept: days, weeks, years', () => {
  assert.deepEqual(suggestInterval({ n: 90, unit: 'days' }, ['in', 'in', 'in'], {}).suggested, { n: 112, unit: 'days' });
  assert.deepEqual(suggestInterval({ n: 1, unit: 'years' }, ['in', 'in', 'in'], { ceiling: { n: 5, unit: 'years' } }).suggested, { n: 2, unit: 'years' });
  assert.equal(intervalLabel({ n: 1, unit: 'weeks' }), '1 week');
  assert.equal(intervalLabel({ n: 15, unit: 'months' }), '15 months');
});

test('empty history keeps the interval and says why', () => {
  const r = suggestInterval(M(12), [], {});
  assert.deepEqual(r.suggested, M(12));
  assert.equal(r.change, 'keep');
  assert.ok(r.reasons.some((x) => /No As found results/.test(x)));
  assert.deepEqual(parseHistory('').results, []);
  assert.deepEqual(parseHistory('\n\n  \n').results, []);
});

test('malformed current interval and options', () => {
  for (const [n, u] of [['', 'months'], ['0', 'months'], ['-3', 'months'], ['abc', 'months'], ['12', 'decades'], ['1e9', 'days'], [{}, 'months']]) {
    assert.equal(parseCurrent(n, u), null, `${n} ${u}`);
    assert.equal(suggestInterval({ n, unit: u }, ['in'], {}).change, 'invalid');
  }
  assert.equal(suggestInterval(null, ['in'], {}).change, 'invalid');
  // Garbage options fall back to defaults.
  assert.deepEqual(suggestInterval(M(12), ['in', 'in', 'in'], { streak: 'x', increase: -5, decrease: 999, floor: 'a', ceiling: { n: 'z' } }).suggested, M(15));
});

test('parseHistory: dates, notes, codes, order and unread lines', () => {
  const h = parseHistory('2026-01-09, In tolerance\n2024-01-10\tOOT\t adjusted\n2025-01-12; Pass; J. Smith\nnonsense here');
  assert.deepEqual(h.results, ['out', 'in', 'in']); // sorted by date
  assert.deepEqual(h.unread, [4]);
  assert.deepEqual(parseHistory('IT IT OOT IT').results, ['in', 'in', 'out', 'in']);
  assert.deepEqual(parseHistory('2025-03-01 In tolerance\n2026-03-01 Out of tolerance').results, ['in', 'out']);
  // Without dates on every line the pasted order is kept.
  assert.deepEqual(parseHistory('Out of tolerance\n2020-01-01, pass').results, ['out', 'in']);
});

test('huge and hostile input is bounded and fast', () => {
  const many = 'IT\n'.repeat(LIMITS.lines + 500);
  const r = parseHistory(many);
  assert.equal(r.results.length, LIMITS.lines);
  assert.equal(r.truncated, true);
  const t0 = Date.now();
  parseHistory('a'.repeat(200000));
  parseHistory(('1'.repeat(5000) + ' ').repeat(10));
  parseHistory(('out of '.repeat(2000) + '\n').repeat(20));
  parseHistory(','.repeat(40000));
  classify('1.'.repeat(100000));
  assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0} ms`);
  assert.equal(parseHistory('x'.repeat(LIMITS.chars + 10)).truncated, true);
});

test('tracker: per-instrument suggestions from As found history, read only', () => {
  const list = [
    { id: 'CAL-1', description: 'Caliper', last: '2026-01-01', interval: 12, unit: 'months', history: [
      { date: '2024-01-01', asFound: 'In tolerance' }, { date: '2025-01-01', asFound: 'Pass' }, { date: '2026-01-01', asFound: 'IT' }] },
    { id: 'TW-2', last: '2026-06-01', interval: 90, unit: 'days', history: [{ date: '2026-06-01', asFound: 'OOT', asLeft: 'Pass' }] },
    { id: 'NOINT', last: '2026-01-01' },
    { id: 'BARE', last: '2026-01-01', interval: '6 months' },
  ];
  const text = JSON.stringify(list);
  const { rows, error } = trackerRows(text, {});
  assert.equal(error, null);
  assert.equal(JSON.stringify(list), text); // input not changed
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.deepEqual(by['CAL-1'].suggested, M(15));
  assert.deepEqual(by['TW-2'].suggested, { n: 45, unit: 'days' });
  assert.equal(by.NOINT.change, 'invalid');
  assert.equal(by.BARE.change, 'keep');
  assert.deepEqual(by.BARE.current, M(6));
  // The interval page never writes to localStorage.
  const pageJs = readFileSync(new URL('interval-calculator/page.js', site), 'utf8');
  assert.doesNotMatch(pageJs, /setItem|removeItem|clear\(\)/);
});

test('tracker: malformed localStorage never throws', () => {
  for (const s of [null, undefined, '', 'not json', '{', '5', '"x"', '{}', '[1,null,"x",true]', '[{"id":{}}]',
    '[{"id":"A","interval":{},"history":{}}]', '[{"id":"A","interval":12,"history":[{"date":{},"asFound":{}},5,null]}]',
    '[{"__proto__":{"polluted":1},"id":"__proto__","interval":12}]', '[' + '[1],'.repeat(10000) + '1]']) {
    const r = trackerRows(s, {});
    assert.ok(Array.isArray(r.rows), String(s).slice(0, 30));
  }
  assert.equal(({}).polluted, undefined);
  assert.equal(trackerRows('not json').error, 'unreadable');
  assert.equal(trackerRows(null).error, 'empty');
  const big = JSON.stringify(Array.from({ length: LIMITS.items + 50 }, (_, i) => ({ id: 'I' + i, interval: 12 })));
  assert.equal(trackerRows(big).rows.length, LIMITS.items);
});

test('CSV neutralizes formulas and quotes cells', () => {
  const { rows } = trackerRows(JSON.stringify([{ id: '=HYPERLINK("x")', description: '+cmd, "quoted"', interval: 12, history: [{ date: '2026-01-01', asFound: 'OOT' }] }]));
  const csv = rowsToCSV(rows);
  const line = csv.split('\r\n')[1];
  assert.match(line, /^"'=HYPERLINK\(""x""\)"/);
  assert.match(line, /"'\+cmd, ""quoted"""/);
  assert.match(csv, /^ID,Description,Current interval,Suggested interval,Change/);
  assert.match(line, /12 months,6 months,Shorten,0,1,/);
});

test('page: keyword, canonical, schema, notice, no inline handlers or innerHTML, links and sitemap', () => {
  const html = readFileSync(new URL('interval-calculator/index.html', site), 'utf8');
  const pageJs = readFileSync(new URL('interval-calculator/page.js', site), 'utf8');
  assert.match(html, /<title>Calibration Interval Calculator/);
  assert.match(html, /<h1>Calibration interval calculator<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/interval-calculator\/">/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const types = ld['@graph'].map((g) => g['@type']);
  assert.deepEqual(types, ['WebApplication', 'FAQPage']);
  assert.equal(ld['@graph'][0].offers.price, '0');
  const faqs = ld['@graph'][1].mainEntity.length;
  assert.ok(faqs >= 5 && faqs <= 6);
  assert.equal((html.match(/<details>/g) || []).length, faqs);
  assert.match(html, /cloudflareinsights/);
  assert.match(html, /A suggestion, not a decision/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
  assert.doesNotMatch(html, /style="/);
  assert.doesNotMatch(pageJs, /innerHTML|insertAdjacentHTML|outerHTML|fetch\(|XMLHttpRequest/);
  assert.doesNotMatch(html, /complies with|compliant with|in accordance with ILAC/i);
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/interval-calculator\//);
  const pages = ['index.html', ...readdirSync(site, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'interval-calculator' && existsSync(new URL(`${d.name}/index.html`, site))).map((d) => `${d.name}/index.html`)];
  for (const p of pages) {
    const footer = readFileSync(new URL(p, site), 'utf8').match(/<footer[\s\S]*<\/footer>/)[0];
    assert.match(footer, /interval-calculator\/">calibration interval calculator/, p);
  }
});

// Review fixes 31/12 03:05 (cético BLOCK, segurança note, design).
const trk = (gapMonths, interval) => JSON.stringify([{ id: 'A', last: '2026-01-01', interval, unit: 'months',
  history: [0, 1, 2].map((k) => ({ date: new Date(Date.UTC(2022, 0, 1) + k * gapMonths * 30.4375 * 864e5).toISOString().slice(0, 10), asFound: 'IT' })) }]);

test('tracker: results taken at an older, shorter interval do not lengthen again', () => {
  const keep = trackerRows(trk(12, 15), {}).rows[0];
  assert.equal(keep.change, 'keep');
  assert.deepEqual(keep.suggested, M(15));
  assert.ok(keep.reasons.some((x) => /different interval/.test(x)));
  const up = trackerRows(trk(15, 15), {}).rows[0];
  assert.equal(up.change, 'increase');
  assert.deepEqual(up.suggested, M(18));
  // Two passes: apply 12 -> 15, run again with the same records: no second lengthening.
  assert.equal(trackerRows(trk(12, 12), {}).rows[0].change, 'increase');
  assert.equal(trackerRows(trk(12, 15), {}).rows[0].change, 'keep');
  // Pasted history without dates works as before.
  assert.equal(suggestInterval(M(15), ['in', 'in', 'in'], {}).change, 'increase');
});

test('out of tolerance at or below the floor: never lengthened, never "0 months"', () => {
  const at = suggestInterval(M(1), ['out'], {});
  assert.equal(at.change, 'floor');
  assert.deepEqual(at.suggested, M(1));
  assert.ok(!at.reasons.some((x) => /0 months/.test(x)));
  assert.ok(at.reasons.some((x) => /already at the floor.*shorter unit \(days\) or a lower floor/.test(x)));
  const below = suggestInterval({ n: 0.001, unit: 'days' }, ['out'], {});
  assert.equal(below.change, 'floor');
  assert.deepEqual(below.suggested, { n: 0.001, unit: 'days' });
  assert.ok(below.reasons.some((x) => /below the floor/.test(x)));
  // Shortening limited by the floor shows the limited value.
  const lim = suggestInterval(M(1.5), ['out'], {});
  assert.deepEqual(lim.suggested, M(1));
  assert.ok(lim.reasons.some((x) => /1\.5 months → 1 month \(limited by the floor/.test(x)));
  // Below the floor with in-tolerance results it is still raised to the floor.
  assert.equal(suggestInterval({ n: 0.001, unit: 'days' }, ['in'], {}).change, 'increase');
});

test('arrows: → on the page, -> in the CSV', () => {
  const r = suggestInterval(M(12), ['in', 'in', 'in'], {});
  assert.ok(r.reasons.some((x) => x.includes('12 months → 15 months')));
  const csv = rowsToCSV(trackerRows(trk(12, 12), {}).rows);
  assert.ok(csv.includes('12 months -> 15 months'));
  assert.ok(!csv.includes('→'));
});

test('phone cards: page.js builds a <ul class="cards"> with textContent only; no CSS stacking of the table', () => {
  const pageJs = readFileSync(new URL('interval-calculator/page.js', site), 'utf8');
  assert.match(pageJs, /el\('ul', null, 'cards'\)/);
  assert.doesNotMatch(pageJs, /innerHTML|insertAdjacentHTML|outerHTML/);
  const html = readFileSync(new URL('interval-calculator/index.html', site), 'utf8');
  assert.doesNotMatch(html, /#trk-table table|#trk-table tbody/);
  assert.doesNotMatch(html, /intervals that you can justify|one way to justify|often use a lower ceiling/);
  assert.equal((html.match(/reviewed and adjusted as necessary/g) || []).length, 2);
  const css = readFileSync(new URL('style.css', site), 'utf8');
  assert.match(css, /\.table-wrap:not\(:has\(> \.cards\)\) > table \{ display: table; \}/);
});
