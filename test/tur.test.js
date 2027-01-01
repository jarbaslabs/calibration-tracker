import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { analyze, readInputs, Phi, dobbertM, globalRisk, decide, resultsCSV, num, fmt, pct, EXAMPLE } from '../site/tur-calculator/tur.js';

const dir = new URL('../site/tur-calculator/', import.meta.url);
const site = new URL('../site/', import.meta.url);
const close = (a, b, msg, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const base = { tolMode: 'sym', nominal: '100', tol: '0.05', uMode: 'U', unc: '0.01', k: '2', target: '4', gbMethod: 'ilac', r: '1' };

test('normal CDF matches known values', () => {
  close(Phi(0), 0.5, 'Phi(0)', 1e-15);
  close(Phi(1), 0.8413447460685429, 'Phi(1)', 1e-14);
  close(Phi(2), 0.9772498680518208, 'Phi(2)', 1e-14);
  close(Phi(-1.959963984540054), 0.025, 'Phi(-1.96)', 1e-13);
  close(Phi(-8) / 6.220960574271784e-16, 1, 'Phi(-8) relative', 1e-7);
  assert.equal(Phi(-40), 0); assert.equal(Phi(40), 1); assert.ok(Number.isNaN(Phi(NaN)));
});

test('example by hand: ±0.05, U 0.01 k 2, standard ±0.01 -> TUR 5, TAR 5, AL 99.96..100.04, 100.045 conditional pass', () => {
  const r = analyze(EXAMPLE);
  assert.ok(r.ok);
  close(r.tur, 5, 'TUR'); close(r.tar, 5, 'TAR');
  assert.equal(r.meetsTur, true);
  close(r.w, 0.01, 'w'); close(r.al, 99.96, 'AL lo', 1e-12); close(r.ah, 100.04, 'AL hi', 1e-12);
  assert.equal(r.decision.result, 'conditional pass');
  // P(in) = Phi((100.05-100.045)/0.005) - Phi((99.95-100.045)/0.005) = Phi(1) - Phi(-19)
  close(r.decision.pIn, 0.8413447460685429, 'pIn', 1e-9);
});

test('Z540.3 asymmetric tolerance: span / (2 U95)', () => {
  const r = analyze({ ...base, tolMode: 'limits', nominal: '', lsl: '-0.02', usl: '0.06', unc: '0.005' });
  close(r.tur, 8, 'TUR 0.08 / 0.01');
  close(r.inputs.nominal, 0.02, 'nominal = midpoint');
  close(r.al, -0.015, 'AL lo'); close(r.ah, 0.055, 'AL hi');
});

test('k and standard uncertainty: U95 = U as entered, 2u from u', () => {
  const a = analyze({ ...base, unc: '0.03', k: '3' });
  close(a.inputs.u, 0.01, 'u'); close(a.inputs.U95, 0.03, 'U95 = U as entered'); close(a.tur, 0.1 / 0.06, 'TUR');
  assert.ok(a.notes.some((n) => /k = 3/.test(n)));
  const c = analyze({ ...base, unc: '0.022', k: '2.2' });
  close(c.inputs.U95, 0.022, 'U95 k 2.2'); close(c.tur, 0.1 / 0.044, 'TUR k 2.2');
  assert.ok(!c.notes.some((n) => /k = 2.2/.test(n)), 'no note for k in 1.9-2.6');
  const b = analyze({ ...base, uMode: 'u', unc: '0.0125', k: '7' });
  close(b.inputs.k, 1, 'k ignored in u mode'); close(b.tur, 2, 'TUR 0.1 / 0.05');
  assert.equal(b.meetsTur, false);
});

test('target ratio selectable and exact 4:1 counts as meeting 4:1 despite floating point', () => {
  const r = analyze({ ...base, tol: '0.04' }); // 0.08 / 0.02
  close(r.tur, 4, 'TUR'); assert.equal(r.meetsTur, true);
  assert.equal(analyze({ ...base, target: '10' }).meetsTur, false);
  assert.equal(analyze({ ...base, target: '3' }).meetsTur, true);
});

test('ILAC-G8 w = U: reading at TL - U has specific risk 1 - Phi(2) = 2.275%', () => {
  const r = analyze({ ...base, measured: '100.04' });
  assert.equal(r.decision.result, 'pass');
  close(1 - r.decision.pIn, 1 - 0.9772498680518208, 'risk out', 1e-9);
});

test('ILAC-G8 non-binary decision zones and boundaries', () => {
  const d = (y) => decide(y, 99.95, 100.05, 0.01);
  assert.equal(d(100), 'pass');
  assert.equal(d(100.04), 'pass'); assert.equal(d(99.96), 'pass');
  assert.equal(d(100.045), 'conditional pass'); assert.equal(d(100.05), 'conditional pass'); assert.equal(d(99.95), 'conditional pass');
  assert.equal(d(100.055), 'conditional fail'); assert.equal(d(100.06), 'conditional fail'); assert.equal(d(99.941), 'conditional fail');
  assert.equal(d(100.0601), 'fail'); assert.equal(d(99.9), 'fail');
  // w = 0: simple acceptance, binary.
  assert.equal(decide(100.05, 99.95, 100.05, 0), 'pass');
  assert.equal(decide(100.0501, 99.95, 100.05, 0), 'fail');
  const none = analyze({ ...base, gbMethod: 'none', measured: '100.05' });
  assert.equal(none.w, 0); assert.equal(none.decision.result, 'pass');
});

test('acceptance zone empty when the guard band covers the tolerance: said, and no plain pass', () => {
  const r = analyze({ ...base, tol: '0.01', unc: '0.01', measured: '100' });
  assert.equal(r.empty, true);
  assert.ok(r.notes.some((n) => /acceptance zone is empty/.test(n)));
  assert.equal(r.decision.result, 'conditional pass');
  const r2 = analyze({ ...base, tol: '0.01', unc: '0.02', measured: '100' });
  assert.equal(r2.empty, true);
  assert.match(resultsCSV(r2), /Lower acceptance limit,empty/);
});

test('Dobbert managed guard band: M by hand, 0 from ~4.6:1', () => {
  // TUR 4: 1.04 - exp(0.38 ln 4 - 0.54) = 1.04 - exp(-0.0132063) = 0.0531
  close(dobbertM(4), 1.04 - Math.exp(0.38 * Math.log(4) - 0.54), 'M(4)', 1e-15);
  close(dobbertM(4), 0.05312, 'M(4) ~', 1e-4);
  close(dobbertM(1), 1.04 - Math.exp(-0.54), 'M(1)', 1e-15);
  assert.equal(dobbertM(4.6), 0); assert.equal(dobbertM(10), 0);
  const r = analyze({ ...base, gbMethod: 'dobbert', unc: '0.0125' }); // TUR 4
  close(r.w, dobbertM(4) * 0.0125, 'w = M U95', 1e-12);
});

test('global PFA/PFR vs an independent Python midpoint-rule integration (stdlib erf, 2,000,000 cells), within 2e-6', () => {
  // Python: tolerance ±1, acceptance ±a, u, EOPR -> (sp, PFA, PFR)
  const cases = [
    [0.125, 0.95, 1.0, 0.5102134569246543, 0.0085828069356529, 0.015536370903456458],
    [0.1, 0.80, 0.8, 0.7803041460723793, 0.00036110165202144645, 0.10955002448475398],
    [0.5, 0.70, 0.3, 0.9648473410224809, 0.0067705950399778786, 0.48926999090235435],
  ];
  for (const [u, e, a, sp, pfa, pfr] of cases) {
    const g = globalRisk({ lsl: -1, usl: 1, al: -a, ah: a, c: 0, u, eopr: e });
    close(g.sp, sp, 'sp', 1e-9); close(g.pfa, pfa, 'PFA', 2e-6); close(g.pfr, pfr, 'PFR', 2e-6);
  }
});

test('PFA is scale free: same result at 1e50 ± 1e40 and at 100 ± 1', () => {
  const a = globalRisk({ lsl: 99, usl: 101, al: 99.2, ah: 100.8, c: 100, u: 0.1, eopr: 0.8 });
  const b = globalRisk({ lsl: 1e50 - 1e40, usl: 1e50 + 1e40, al: 1e50 - 0.8e40, ah: 1e50 + 0.8e40, c: 1e50, u: 1e39, eopr: 0.8 });
  close(b.pfa, a.pfa, 'PFA', 1e-6);
});

test('known result: TUR 4.6:1 with no guard band keeps worst-case PFA at about 2%; TUR 4 goes above; managed guard band stays <= 2%', () => {
  const worst = (tur, w) => {
    let m = 0;
    for (let e = 50; e <= 99.9; e += 0.5) {
      const U = 1 / tur;
      m = Math.max(m, globalRisk({ lsl: -1, usl: 1, al: -1 + w(U, tur), ah: 1 - w(U, tur), c: 0, u: U / 2, eopr: e / 100 }).pfa);
    }
    return m;
  };
  const w4 = worst(4.6, () => 0);
  assert.ok(w4 > 0.019 && w4 <= 0.0201, 'TUR 4.6 worst ' + w4);
  assert.ok(worst(4, () => 0) > 0.02, 'TUR 4 without guard band exceeds 2%');
  for (const t of [1, 1.5, 2, 3, 4, 4.5]) {
    const w = worst(t, (U, tur) => dobbertM(tur) * U);
    assert.ok(w <= 0.0201, `managed guard band TUR ${t}: ${w}`);
  }
});

test('analyze with EOPR gives risk; guard band lowers PFA and raises PFR', () => {
  const a = analyze({ ...base, unc: '0.025', gbMethod: 'none', eopr: '90' });
  const b = analyze({ ...base, unc: '0.025', gbMethod: 'ilac', eopr: '90' });
  assert.ok(b.risk.pfa < a.risk.pfa && b.risk.pfr > a.risk.pfr);
  const empty = analyze({ ...base, tol: '0.01', unc: '0.02', eopr: '95' });
  assert.equal(empty.risk.pfa, 0);
  assert.equal(analyze(base).risk, null);
});

test('bad input: empty, zero, negative, NaN, Infinity, 1e309, huge, reversed limits, k/r/EOPR out of range', () => {
  const bad = [
    { ...base, nominal: '' }, { ...base, tol: '' }, { ...base, tol: '0' }, { ...base, tol: '-0.05' },
    { ...base, tol: 'NaN' }, { ...base, tol: 'Infinity' }, { ...base, tol: '1e309' }, { ...base, nominal: '1e101' },
    { ...base, unc: '' }, { ...base, unc: '0' }, { ...base, unc: '-1' }, { ...base, unc: 'abc' },
    { ...base, k: '0' }, { ...base, k: '11' }, { ...base, r: '-1' }, { ...base, target: '0' },
    { ...base, acc: '0' }, { ...base, acc: '-0.01' }, { ...base, eopr: '100' }, { ...base, eopr: '0' },
    { ...base, measured: 'x' }, { ...base, measured: '1e90' },
    { ...base, tolMode: 'limits', lsl: '1', usl: '1' }, { ...base, tolMode: 'limits', lsl: '2', usl: '1' }, { ...base, tolMode: 'limits', lsl: '', usl: '1' },
    { ...base, nominal: '1e20', tol: '1e-5' }, { ...base, unc: '1e-20' },
  ];
  for (const f of bad) {
    const r = analyze(f);
    assert.equal(r.ok, false, JSON.stringify(f));
    assert.ok(typeof r.error === 'string' && r.error.length > 10);
  }
  assert.equal(num('0,05'), 0.05); assert.equal(num(' −2 '), -2); assert.ok(Number.isNaN(num('1,000.5')));
  const big = analyze({ ...base, nominal: '1e99', tol: '1e98', unc: '1e97', eopr: '95', measured: '1e99' });
  assert.ok(big.ok && Number.isFinite(big.tur) && Number.isFinite(big.risk.pfa)); close(big.tur, 10, 'huge TUR 2e98 / 2e97', 1e-9);
});

test('units: free text cleaned (controls and bidi removed, 20 chars), CSV formula-safe, numbers stay numbers', () => {
  const p = readInputs({ ...base, units: '‮mm\u0007 =cmd|x' + 'z'.repeat(40) });
  assert.ok(!/[‮\u0007]/.test(p.units)); assert.ok([...p.units].length <= 20);
  const r = analyze({ ...base, units: '=HYPERLINK("x")', tolMode: 'limits', nominal: '-5', lsl: '-5.05', usl: '-4.95', measured: '-5' });
  const csv = resultsCSV(r);
  assert.ok(!/(^|[,\r\n])"?[=+\-@](?!\d)/.test(csv), 'no formula start');
  assert.match(csv, /Units,"'=HYPERLINK\(""x""\)"/);
  assert.match(csv, /Lower tolerance limit,-5\.05\r\n/);
  const semi = resultsCSV(analyze({ ...base, units: '@SUM(1;2)' }), ';');
  assert.match(semi, /Units;"'@SUM\(1;2\)"/);
});

test('format helpers', () => {
  assert.equal(fmt(4.999999999999716), '5'); assert.equal(fmt(1e-12), '1e-12'); assert.equal(fmt(Infinity), '∞');
  assert.equal(pct(0.0228), '2.28%'); assert.equal(pct(0), '0%'); assert.equal(pct(1e-9), '< 0.001%');
});

test('page: keyword in title/H1/URL, JSON-LD, 6 FAQ visible, analytics, no HTML sinks, links, sitemap, llms.txt', () => {
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  assert.match(html, /<title>Test Uncertainty Ratio \(TUR\) &amp; TAR Calculator/);
  assert.match(html, /<h1>Test Uncertainty Ratio \(TUR\) &amp; TAR Calculator<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/tur-calculator\/">/);
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline handlers');
  assert.ok(!/<script(?![^>]*application\/ld\+json)(?![^>]*\bsrc=)[^>]*>/.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'no inline scripts');
  assert.match(html, /cloudflareinsights/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const graph = ld[0]['@graph'];
  assert.equal(graph.find((g) => g['@type'] === 'WebApplication').offers.price, '0');
  const faq = graph.find((g) => g['@type'] === 'FAQPage').mainEntity;
  assert.equal(faq.length, 6);
  for (const q of faq) {
    assert.ok(html.includes(`<summary>${q.name.replace(/&/g, '&amp;')}</summary>`), 'FAQ visible: ' + q.name);
    assert.ok(html.includes(`<p>${q.acceptedAnswer.text.replace(/&/g, '&amp;')}</p>`), 'FAQ answer same: ' + q.name);
  }
  const js = readFileSync(new URL('page.js', dir), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), 'no HTML sinks in page.js');
  for (const id of ['tolMode', 'nominal', 'tol', 'lsl', 'usl', 'units', 'uMode', 'unc', 'k', 'acc', 'target', 'gbMethod', 'r', 'eopr', 'measured', 'ex', 'csv', 'out', 'msg']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/tur-calculator\//);
  assert.match(readFileSync(new URL('llms.txt', site), 'utf8'), /calibration\/tur-calculator\//);
  assert.match(readFileSync(new URL('index.html', site), 'utf8'), /href="tur-calculator\/"/);
  for (const d of readdirSync(site).filter((d) => d !== 'tur-calculator' && statSync(new URL(d, site)).isDirectory())) {
    assert.ok(html.includes(`href="../${d}/"`), 'footer links ' + d);
  }
  const r = analyze(EXAMPLE);
  assert.ok(html.includes('gives TUR 5:1, TAR 5:1, acceptance limits 99.96 to 100.04') && r.decision.result === 'conditional pass', 'example text matches');
});

test('units: invisible and bidi characters removed', () => {
  const r = analyze({ ...base, units: '\u200bmm\u200e\u202e\ufeff' });
  assert.equal(r.inputs.units, 'mm');
});
