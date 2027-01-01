import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { LETTERS, AQLS, LEVELS, TYPES, SAMPLE, LOT_RANGES, masterCell, resolve, codeLetter, compute, binomCdf, poissonCdf,
  ocSummary, meaning, arrowNote, resultsCSV, isUnverified, DEFAULTS, pAccept } from '../site/aql-calculator/aql.js';
import { formulaSafe } from '../site/calib.js';

const site = new URL('../site/', import.meta.url);
const dir = new URL('aql-calculator/', site);
// Independent transcription 1: CRAN AQLSchemes, R/AAZ14Single.R (resolved n/Ac/Re per letter x AQL), extracted to JSON.
const FX = JSON.parse(readFileSync(new URL('aql-r-fixture.json', import.meta.url), 'utf8'));

test('Table I code letters: known rows and every range', () => {
  assert.equal(codeLetter(5000, 'II').letter, 'L');
  assert.equal(codeLetter(3201, 'II').letter, 'L');
  assert.equal(codeLetter(10000, 'II').letter, 'L');
  assert.equal(codeLetter(10001, 'II').letter, 'M');
  assert.equal(codeLetter(1000, 'II').letter, 'J');
  assert.equal(codeLetter(2, 'II').letter, 'A');
  assert.equal(codeLetter(8, 'III').letter, 'B');
  assert.equal(codeLetter(500, 'I').letter, 'F');
  assert.equal(codeLetter(1e9, 'III').letter, 'R');
  assert.equal(codeLetter(1e9, 'S-1').letter, 'D');
  assert.equal(codeLetter(100, 'S-4').letter, 'D');
  assert.equal(codeLetter(1, 'II'), null);
  // ranges are contiguous and each level column never goes down as the lot grows
  for (let i = 1; i < LOT_RANGES.length; i++) assert.equal(LOT_RANGES[i][0], LOT_RANGES[i - 1][1] + 1);
  for (let lv = 0; lv < 7; lv++) for (let i = 1; i < LOT_RANGES.length; i++) assert.ok(LETTERS.indexOf(LOT_RANGES[i][2][lv]) >= LETTERS.indexOf(LOT_RANGES[i - 1][2][lv]));
});

test('Table I matches the second independent source (maker-label-studio AQL calculator, seen 2027-01-01)', () => {
  const src2 = ['AAAAAAB', 'AAAAABC', 'AABBBCD', 'ABBCCDE', 'BBCCCEF', 'BBCDDFG', 'BCDEEGH', 'BCDEFHJ', 'CCEFGJK', 'CDEGHKL', 'CDFGJLM', 'CDFHKMN', 'DEGJLNP', 'DEGJMPQ', 'DEHKNQR'];
  assert.deepEqual(LOT_RANGES.map((r) => r[2]), src2);
});

test('sample sizes per code letter', () => {
  assert.deepEqual(SAMPLE.normal, [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000]);
  assert.deepEqual(SAMPLE.reduced, [2, 2, 2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800]);
  assert.equal(SAMPLE.tightened[16], 3150);
});

test('known cells', () => {
  const L = resolve('normal', 'L', '1.0'); assert.deepEqual([L.n, L.ac, L.re, L.path.length], [200, 5, 6, 1]);
  const d = resolve('normal', 'L', '2.5'); assert.deepEqual([d.n, d.ac, d.re], [200, 10, 11]);
  const j = resolve('normal', 'J', '2.5'); assert.deepEqual([j.n, j.ac, j.re], [80, 5, 6]);
  const j1 = resolve('normal', 'J', '1.0'); assert.deepEqual([j1.n, j1.ac, j1.re], [80, 2, 3]);
  const a = resolve('normal', 'A', '6.5'); assert.deepEqual([a.n, a.ac, a.re], [2, 0, 1]);
  const a1000 = resolve('normal', 'A', '1000'); assert.deepEqual([a1000.ac, a1000.re], [30, 31]);
  const b1000 = resolve('normal', 'B', '1000'); assert.deepEqual([b1000.n, b1000.ac, b1000.re], [3, 44, 45]);
  // arrows: down to the first plan below, with its own sample size
  const k = resolve('normal', 'K', '0.065'); assert.deepEqual([k.letter, k.n, k.ac, k.re], ['L', 200, 0, 1]);
  const g = resolve('normal', 'G', '1.0'); assert.deepEqual([g.letter, g.n, g.ac, g.re, g.path], ['H', 50, 1, 2, ['G', 'H']]);
  // up arrow right after 0/1
  const f = resolve('normal', 'F', '1.0'); assert.deepEqual([f.letter, f.n, f.ac, f.re], ['E', 13, 0, 1]);
  // upper-right up arrows
  const f100 = resolve('normal', 'F', '100'); assert.deepEqual([f100.letter, f100.ac, f100.re], ['E', 21, 22]);
  // tightened
  const t = resolve('tightened', 'L', '1.0'); assert.deepEqual([t.n, t.ac, t.re], [200, 3, 4]);
  const t2 = resolve('tightened', 'L', '2.5'); assert.deepEqual([t2.n, t2.ac, t2.re], [200, 8, 9]);
  const ts = resolve('tightened', 'R', '0.025'); assert.deepEqual([ts.letter, ts.n, ts.ac, ts.re], ['S', 3150, 1, 2]);
  const ta = resolve('tightened', 'A', '10'); assert.deepEqual([ta.letter, ta.n, ta.ac, ta.re], ['D', 8, 1, 2]);
  // reduced
  const r = resolve('reduced', 'L', '1.0'); assert.deepEqual([r.n, r.ac, r.re], [80, 2, 5]);
  const r2 = resolve('reduced', 'L', '2.5'); assert.deepEqual([r2.n, r2.ac, r2.re], [80, 5, 8]);
  const r3 = resolve('reduced', 'D', '6.5'); assert.deepEqual([r3.n, r3.ac, r3.re], [3, 0, 2]);
});

test('every resolved cell of the three tables matches the CRAN AQLSchemes transcription', () => {
  let n = 0, skipped = 0;
  for (const t of TYPES) for (let li = 0; li < 16; li++) for (let ai = 0; ai < 26; ai++) {
    const r = resolve(t, LETTERS[li], AQLS[ai]);
    if (r.unverified) { skipped++; continue; }
    assert.deepEqual([r.n, r.ac, r.re], [FX[t].n[li][ai], FX[t].ac[li][ai], FX[t].re[li][ai]], `${t} ${LETTERS[li]} ${AQLS[ai]}`);
    n++;
  }
  assert.equal(n, 1214); assert.equal(skipped, 34);
  assert.ok(skipped === TYPES.reduce((s, t) => s + (t === 'reduced' ? 34 : 0), 0), 'only reduced cells are skipped');
});

test('normal own-plan cells up to AQL 6.5 match the second source diagonal', () => {
  // Source 2 places 0/1 at letter Q-ai for AQL column ai and then 0/1, 1/2, 1/2, 2/3, 3/4, 5/6, 7/8, 10/11, 14/15, 21/22.
  const seq = [[0, 1], null, null, [1, 2], [2, 3], [3, 4], [5, 6], [7, 8], [10, 11], [14, 15], [21, 22]];
  let checked = 0;
  for (let ai = 0; ai <= 14; ai++) for (let li = 0; li < 16; li++) {
    const off = li - (14 - ai);
    if (off < 0 || off >= seq.length || !seq[off]) continue;
    const c = masterCell('normal', li, ai);
    assert.deepEqual([c.ac, c.re], seq[off], `${LETTERS[li]} ${AQLS[ai]}`); checked++;
  }
  assert.equal(checked, 91);
});

test('arrows never leave the table, Re > Ac, and the master table has arrows where expected', () => {
  for (const t of TYPES) for (let li = 0; li < SAMPLE[t].length; li++) for (let ai = 0; ai < 26; ai++) {
    const r = resolve(t, LETTERS[li], AQLS[ai]);
    assert.ok(r.re > r.ac);
  }
  assert.deepEqual(masterCell('normal', 5, 10), { arrow: 'up' });
  assert.deepEqual(masterCell('normal', 6, 10), { arrow: 'down' });
  assert.deepEqual(masterCell('normal', 0, 15), { arrow: 'down' }); // row A has nothing above
  assert.deepEqual(masterCell('normal', 15, 1), { arrow: 'up' }); // row R has nothing below
  assert.ok(isUnverified('reduced', 0, 20) && !isUnverified('normal', 0, 20));
});

test('compute: defaults give a result without any input, 100% inspection, bad input', () => {
  const r = compute(DEFAULTS);
  assert.ok(r.ok);
  assert.deepEqual([r.codeLetter, r.n, r.ac, r.re, r.full], ['L', 200, 10, 11, false]);
  assert.match(meaning(r), /Pick 200 units at random from the lot of 5,000/);
  assert.equal(arrowNote(r), '');
  const small = compute({ lot: '10', level: 'II', aql: '0.65', type: 'normal' });
  assert.ok(small.full); assert.equal(small.inspect, 10); assert.match(meaning(small), /100% inspection/);
  assert.match(arrowNote(small), /sends you down to letter/);
  assert.equal(compute({ lot: '5,000', level: 'II', aql: '2.5', type: 'normal' }).lot, 5000);
  for (const lot of ['', 'abc', '1', '-5', '2.5', '1e6', '<img>']) assert.equal(compute({ ...DEFAULTS, lot }).ok, false, lot);
  assert.equal(compute({ ...DEFAULTS, aql: '3' }).ok, false);
  assert.equal(compute({ ...DEFAULTS, level: 'IV' }).ok, false);
  assert.equal(compute({ ...DEFAULTS, type: 'x' }).ok, false);
  const u = compute({ lot: '5', level: 'II', aql: '100', type: 'reduced' });
  assert.ok(u.ok && u.unverified && u.oc === null); assert.match(meaning(u), /no plan is shown/);
});

test('OC: binomial and Poisson against hand values', () => {
  // P(X <= 0 | n=2, p=0.065) = 0.935^2
  assert.ok(Math.abs(binomCdf(0, 2, 0.065) - 0.935 ** 2) < 1e-12);
  // P(X <= 5 | n=200, p=0.02): exact sum with Python math.comb = 0.78672...
  assert.ok(Math.abs(binomCdf(5, 200, 0.02) - 0.7867225) < 1e-6);
  // Poisson P(X <= 2 | m=1) = 2.5 e^-1
  assert.ok(Math.abs(poissonCdf(2, 1) - 2.5 * Math.exp(-1)) < 1e-12);
  const r = compute(DEFAULTS);
  const atAql = r.oc.rows.find((o) => o.q === 2.5);
  assert.ok(atAql.pa > 0.9 && atAql.pa < 1);
  for (let i = 1; i < r.oc.rows.length; i++) assert.ok(r.oc.rows[i].pa < r.oc.rows[i - 1].pa);
  assert.ok(Math.abs(binomCdf(10, 200, r.oc.q10 / 100) - 0.1) < 1e-6);
  assert.equal(compute({ ...DEFAULTS, aql: '25' }).model, 'poisson');
  const oc = ocSummary({ n: 2, ac: 30 }, '1000', 'poisson'); assert.ok(oc.rows.length === 5);
});

test('CSV: formulaSafe, numbers unquoted', () => {
  const csv = resultsCSV(compute(DEFAULTS), ',', formulaSafe);
  assert.match(csv, /^Field,Value\r\nLot size,5000\r\n/);
  assert.match(csv, /Sample size n,200\r\n/);
  assert.match(csv, /Accept number Ac,10\r\nReject number Re,11\r\n/);
  const evil = resultsCSV({ ...compute(DEFAULTS), level: '=HYPERLINK("x")' }, ',', formulaSafe);
  assert.ok(!/(^|,)"?=/m.test(evil));
});

test('page: SEO, schema, analytics placeholder, no HTML sinks, links both ways', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.match(html, /<title>AQL Calculator[^<]*Sampling Plan/);
  assert.match(html, /<h1>AQL Calculator \(Sampling Plan, ANSI Z1\.4 \/ ISO 2859-1 tables\)<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/aql-calculator\/"/);
  assert.match(html, /static\.cloudflareinsights\.com\/beacon\.min\.js/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const faq = ld['@graph'].find((g) => g['@type'] === 'FAQPage').mainEntity;
  assert.ok(ld['@graph'].some((g) => g['@type'] === 'WebApplication'));
  const vis = [...html.matchAll(/<details><summary>([^<]+)<\/summary><p>([^<]+)<\/p>/g)].map((m) => [m[1], m[2]].map((t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x27;/g, "'")));
  assert.ok(faq.length >= 6 && faq.length <= 8); assert.equal(vis.length, faq.length);
  for (const q of faq) assert.ok(vis.some(([s, a]) => s === q.name && a === q.acceptedAnswer.text), q.name);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|fetch\(|XMLHttpRequest|WebSocket/.test(js));
  assert.match(js, /render\(\);\s*$/, 'first result without any click');
  assert.match(js, /\$\('lot'\)\.addEventListener\('input', render\)/);
  for (const id of ['lot', 'level', 'aql', 'type', 'csv', 'out', 'msg']) assert.ok(html.includes(`id="${id}"`), id);
  for (const l of LEVELS) assert.ok(html.includes(`value="${l}"`), l);
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/aql-calculator\//);
  assert.match(readFileSync(new URL('llms.txt', site), 'utf8'), /calibration\/aql-calculator\//);
  assert.match(readFileSync(new URL('index.html', site), 'utf8'), /href="aql-calculator\/"/);
  for (const p of ['control-chart-calculator', 'process-capability-calculator']) assert.match(readFileSync(new URL(`${p}/index.html`, site), 'utf8'), /href="\.\.\/aql-calculator\/"/);
  for (const d of readdirSync(site).filter((d) => d !== 'aql-calculator' && statSync(new URL(d, site)).isDirectory())) assert.ok(html.includes(`href="../${d}/"`), 'footer links ' + d);
});

test('reduced plans with a gap between Ac and Re: accept, back to normal; OC counts up to Re-1', () => {
  const r = compute({ lot: 5000, level: 'II', aql: '2.5', type: 'reduced' });
  assert.equal(r.n, 80); assert.equal(r.ac, 5); assert.equal(r.re, 8);
  assert.match(meaning(r), /If you find 6 or 7, accept this lot but go back to normal inspection/);
  assert.ok(Math.abs(pAccept(r, 2.5, 'binomial') - binomCdf(7, 80, 0.025)) < 1e-12);
  const n = compute(DEFAULTS);
  assert.ok(Math.abs(pAccept(n, 2.5, 'binomial') - binomCdf(10, 200, 0.025)) < 1e-12);
  assert.doesNotMatch(meaning(n), /go back to normal/);
});

test('Ac 0 reads "no defective unit", never "0 or fewer"; CSV button sits after the result', () => {
  const r = compute({ lot: 5000, level: 'II', aql: '0.065', type: 'normal' });
  assert.equal(r.ac, 0);
  assert.match(meaning(r), /If you find no defective unit, accept the lot; if you find 1 or more, reject it\./);
  assert.doesNotMatch(meaning(r), /0 or fewer/);
  const html = readFileSync(new URL('../site/aql-calculator/index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('id="csv"') > html.indexOf('id="out"'));
});
