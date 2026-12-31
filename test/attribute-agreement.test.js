import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStudy, analyze, analyzeText, fleiss, cohen, clopperPearson, normSf, resultsCSV, EXAMPLE, LIMITS } from '../site/attribute-agreement-analysis/attr.js';

// Expected numbers computed independently in Python 3 (scipy.stats.beta.ppf for Clopper-Pearson, scipy.stats.norm.sf,
// statsmodels.stats.inter_rater.fleiss_kappa and cohens_kappa(std_kappa0), own Fleiss variance under H0), run 31/12/2026
// with `uvx --with scipy --with statsmodels`. Formulas: Minitab "Methods and formulas for Attribute Agreement Analysis".
const PY = JSON.parse(String.raw`{"ex1": {"within": [{"x": 11, "ci": [0.6152038348490559, 0.9978924067681397], "k": 0.8222222222222222, "se": 0.28867513459481287, "z": 2.848261328002154, "p": 0.002197940590965004, "per": [0.8222222222222222, 0.8222222222222222]}, {"x": 10, "ci": [0.5158622513140328, 0.9791374745399076], "k": 0.6666666666666667, "se": 0.28867513459481287, "z": 2.3094010767585034, "p": 0.010460667668897009, "per": [0.6666666666666667, 0.6666666666666667]}, {"x": 11, "ci": [0.6152038348490559, 0.9978924067681397], "k": 0.8321678321678322, "se": 0.28867513459481287, "z": 2.8827139314782717, "p": 0.001971326569025004, "per": [0.8321678321678322, 0.8321678321678322]}], "vs": [{"x": 11, "ci": [0.6152038348490559, 0.9978924067681397], "k": 0.9111111111111111, "se": 0.2041241452319315, "p": 4.031304294427563e-06}, {"x": 9, "ci": [0.4281415381218108, 0.9451393554720072], "k": 0.661904761904762, "se": 0.2041241452319315, "p": 0.0005921016464986377}, {"x": 11, "ci": [0.6152038348490559, 0.9978924067681397], "k": 0.916083916083916, "se": 0.2041241452319315, "p": 3.5968335653808355e-06}], "all": {"x": 7, "ci": [0.2766696856821058, 0.8483477701915698], "k": 0.8296999296999298, "se": 0.11785113019775792, "p": 9.595631378154119e-13}, "between": {"x": 7, "ci": [0.2766696856821058, 0.8483477701915698], "k": 0.6850000000000002, "se": 0.07453559924999299, "z": 9.190239387524137, "p": 1.9598403961085227e-20, "per": [0.685, 0.685]}}, "d2": {"within": [{"x": 5, "ci": [0.2448632163665516, 0.9147665858627464], "k": 0.6230366492146596, "se": 0.14471886720126392, "z": 4.305151506943376, "p": 8.343574548849147e-06, "per": [0.8125, 0.4666666666666667, 0.5966386554621849]}, {"x": 7, "ci": [0.47349032912479344, 0.9968402764687481], "k": 0.8702702702702702, "se": 0.14813588876040854, "z": 5.8748104699856, "p": 2.1166369751931158e-09, "per": [0.7473684210526316, 0.8285714285714285, 1.0]}, {"x": 5, "ci": [0.2448632163665516, 0.9147665858627464], "k": 0.6230366492146596, "se": 0.14471886720126392, "z": 4.305151506943376, "p": 8.343574548849147e-06, "per": [1.0, 0.4375000000000001, 0.39495798319327724]}], "between": {"x": 3, "ci": [0.08523341413725354, 0.7551367836334484], "k": 0.6443927948866938, "se": 0.04174290784140248, "z": 15.437180307011488, "p": 4.601841403069918e-54, "per": [0.770909090909091, 0.49629629629629635, 0.6805678793256433]}}, "d3": {"vs": [{"x": 14, "ci": [0.6805154334216966, 0.9983135697586473], "k": 0.8642533936651584, "se": 0.2581988897471611, "p": 0.0004081040353221293}, {"x": 11, "ci": [0.4489967589630295, 0.9221284537089564], "k": 0.4642857142857142, "se": 0.2581988897471611, "p": 0.036074969557659695}], "all": {"x": 11, "ci": [0.4489967589630295, 0.9221284537089564], "k": 0.6642695539754363, "se": 0.18257418583505536, "p": 0.00013719295129380134}, "between": {"x": 12, "ci": [0.5191088661931469, 0.9566879948941633], "k": 0.5927601809954752, "se": 0.2581988897471611, "z": 2.29575030929037, "p": 0.010845081047332311, "per": [0.5927601809954751, 0.5927601809954751]}, "cohen": {"k": 0.5945945945945946, "se": 0.2558304771070105, "p": 0.010058079733282495}}, "wiki": 0.20993070442195522}`);
const close = (a, b, msg, tol = 1e-7) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const closeP = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-7 * Math.max(1e-12, b) + 1e-15, `${msg}: ${a} vs ${b}`);
const page = readFileSync(new URL('../site/attribute-agreement-analysis/index.html', import.meta.url), 'utf8');

function check(res, want) {
  if (want.within) want.within.forEach((w, a) => {
    const r = res.within[a];
    assert.equal(r.matched, w.x, 'within matched');
    close(r.lo / 100, w.ci[0], 'within CI lo'); close(r.hi / 100, w.ci[1], 'within CI hi');
    close(r.kappa.kappa, w.k, 'within kappa'); close(r.kappa.se, w.se, 'within SE'); close(r.kappa.z, w.z, 'within z'); closeP(r.kappa.p, w.p, 'within p');
    w.per.forEach((k, j) => close(r.kappa.per[j].kappa, k, 'within per-category kappa'));
  });
  if (want.vs) want.vs.forEach((w, a) => {
    const r = res.vsStd[a];
    assert.equal(r.matched, w.x); close(r.lo / 100, w.ci[0], 'vs CI lo'); close(r.hi / 100, w.ci[1], 'vs CI hi');
    close(r.kappa.kappa, w.k, 'vs kappa'); close(r.kappa.se, w.se, 'vs SE'); closeP(r.kappa.p, w.p, 'vs p');
  });
  if (want.all) { const r = res.allVsStd; assert.equal(r.matched, want.all.x); close(r.lo / 100, want.all.ci[0], 'all lo'); close(r.kappa.kappa, want.all.k, 'all kappa'); close(r.kappa.se, want.all.se, 'all SE'); closeP(r.kappa.p, want.all.p, 'all p'); }
  if (want.between) { const r = res.between, w = want.between; assert.equal(r.matched, w.x); close(r.hi / 100, w.ci[1], 'between hi'); close(r.kappa.kappa, w.k, 'between kappa'); close(r.kappa.se, w.se, 'between SE'); close(r.kappa.z, w.z, 'between z'); closeP(r.kappa.p, w.p, 'between p'); w.per.forEach((k, j) => close(r.kappa.per[j].kappa, k, 'between per-cat')); }
  if (want.cohen) { close(res.cohenBetween.kappa, want.cohen.k, 'cohen'); close(res.cohenBetween.se, want.cohen.se, 'cohen SE'); closeP(res.cohenBetween.p, want.cohen.p, 'cohen p'); }
}

test('example (wide, Pass/Fail, standard, 3 appraisers x 2 trials) matches Python', () => {
  const r = analyzeText(EXAMPLE); assert.ok(r.ok); check(r, PY.ex1);
});

// Dataset 2: long layout, no standard, 3 categories, 8 parts x 3 appraisers x 3 trials.
const D2 = [[[1,1,1],[1,1,2],[1,1,1]],[[2,2,2],[2,2,2],[2,3,2]],[[3,3,3],[3,3,3],[3,3,3]],[[1,2,1],[2,2,2],[1,1,1]],[[2,2,2],[2,2,2],[2,2,2]],[[3,3,2],[3,3,3],[3,2,3]],[[1,1,1],[1,1,1],[1,1,1]],[[2,3,3],[3,3,3],[2,2,3]]];
const longD2 = ['Part;Operator;Trial;Rating', ...D2.flatMap((p, i) => p.flatMap((t, a) => t.map((v, k) => `${i + 1};${'XYZ'[a]};${k + 1};${v}`)))].join('\n');
test('dataset 2 (long, ; separated, 3 categories, no standard) matches Python', () => {
  const r = analyzeText(longD2); assert.ok(r.ok, r.error); assert.equal(r.vsStd, null); assert.equal(r.study.categories.join(), '1,2,3'); check(r, PY.d2);
});

// Dataset 3: wide, 2 appraisers x 1 trial with standard: Cohen's kappa too.
const A3 = [0,0,1,0,1,1,0,0,1,0,0,1,0,1,0], B3 = [0,1,1,0,1,0,0,0,1,0,1,1,0,1,0], S3 = [0,0,1,0,1,1,0,0,1,0,0,1,1,1,0];
const L = ['Good', 'Bad'];
const wideD3 = ['Part,Standard,Ann,Bo', ...A3.map((_, i) => `P${i + 1},${L[S3[i]]},${L[A3[i]]},${L[B3[i]]}`)].join('\n');
test('dataset 3 (2 appraisers x 1 trial, Good/Bad) matches Python incl. Cohen kappa', () => {
  const r = analyzeText(wideD3); assert.ok(r.ok, r.error); assert.equal(r.within, null); check(r, PY.d3);
  assert.equal(r.disagreement.badLabel, 'Bad');
  // Standard = Bad on 7 parts; Ann rated part P13 (Bad) as Good: miss 1/7, no false alarm.
  close(r.disagreement.rows[0].miss, 100 / 7, 'miss rate'); close(r.disagreement.rows[0].falseAlarm, 0, 'false alarm');
});

test('fleiss() reproduces the Wikipedia / Fleiss worked example (kappa 0.210)', () => {
  const W = [[0,0,0,0,14],[0,2,6,4,2],[0,0,3,5,6],[0,3,9,2,0],[2,2,8,1,1],[7,7,0,0,0],[3,2,6,3,0],[2,5,3,2,2],[6,5,2,1,0],[0,2,2,3,7]];
  close(fleiss(W, 14).kappa, PY.wiki, 'wiki'); assert.equal(fleiss(W, 14).kappa.toFixed(3), '0.210');
});

test('distribution helpers', () => {
  const [lo, hi] = clopperPearson(0, 10); assert.equal(lo, 0); close(hi, 0.30849710781876083, 'CP 0/10'); // scipy beta.ppf(.975,1,10)
  closeP(normSf(1.96), 0.024997895148220435, 'norm 1.96'); closeP(normSf(5), 2.866515718791939e-07, 'norm 5'); close(normSf(-1), 0.8413447460685429, 'norm -1');
  assert.equal(cohen([0, 0], [0, 0], 2).kappa, null);
});

test('verdict uses AIAG guideline wording and levels', () => {
  const r = analyzeText(EXAMPLE);
  assert.equal(r.verdict.level, 'bad'); // B false alarm 21% >= 10%
  assert.match(r.verdict.lines[0], /0\.830: above 0\.75/);
});

test('helpful errors and limits', () => {
  assert.match(parseStudy('').error, /Paste/);
  assert.match(parseStudy('Foo,Bar\n1,2\n3,4').error, /Part column/);
  assert.match(parseStudy('Part,A-1,A-2\n1,Pass,Pass\n2,Pass,').error, /empty rating/);
  assert.match(parseStudy('Part,A-1,A-2\n1,Pass,Pass\n2,Pass,Pass').error, /at least 2 possible/);
  assert.match(parseStudy('Part,Appraiser,Trial,Result\n1,A,1,P\n1,A,1,F\n2,A,2,P').error, /twice/);
  assert.match(parseStudy('Part,Appraiser,Trial,Result\n1,A,1,P\n1,A,2,F\n2,A,1,P\n1,B,1,P\n2,B,1,F').error, /same number of trials|no rating/);
  assert.match(parseStudy('x'.repeat(LIMITS.chars + 1)).error, /limit/);
  assert.match(parseStudy('Part,A-1,A-2\n1,' + 'x'.repeat(50) + ',P\n2,P,F').error, /longer than/);
  assert.match(parseStudy('Part,Standard,A-1,A-2\n1,P,P,P\n1,F,P,P\n2,F,F,F').error, /two different standards|twice/);
});

test('CSV export is formula-safe', () => {
  const evil = 'Part,Standard,=HYPERLINK("x")-1,=HYPERLINK("x")-2\n1,Pass,Pass,Pass\n2,Fail,Fail,Pass\n3,Pass,Pass,Pass';
  const r = analyzeText(evil); assert.ok(r.ok, r.error);
  const csv = resultsCSV(r);
  for (const line of csv.split('\r\n')) for (const cell of line.split(',')) assert.ok(!/^"?[=+@]/.test(cell), cell);
  assert.match(csv, /'=HYPERLINK/);
});

test('page: keyword, canonical, schema, analytics placeholder, no innerHTML, linked from siblings', () => {
  assert.match(page, /<title>Attribute Agreement Analysis Calculator/);
  assert.match(page, /<h1>Attribute Agreement Analysis Calculator<\/h1>/);
  assert.match(page, /rel="canonical" href="https:\/\/jarbaslabs\.dev\/calibration\/attribute-agreement-analysis\/"/);
  assert.match(page, /"@type": "WebApplication"/); assert.match(page, /"@type": "FAQPage"/);
  assert.match(page, /static\.cloudflareinsights\.com\/beacon\.min\.js/);
  const ld = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(ld['@graph'][1].mainEntity.length, 6);
  assert.equal((page.match(/<details><summary>/g) || []).length, 6);
  const js = readFileSync(new URL('../site/attribute-agreement-analysis/page.js', import.meta.url), 'utf8');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(js));
  const site = (p) => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
  assert.match(site('sitemap-entry.xml'), /calibration\/attribute-agreement-analysis\//);
  assert.match(site('llms.txt'), /calibration\/attribute-agreement-analysis\//);
  assert.match(site('index.html'), /attribute-agreement-analysis\//);
  assert.match(site('gage-rr-calculator/index.html'), /attribute-agreement-analysis\//);
});
