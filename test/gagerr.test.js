import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStudy, anova, components, averageRange, analyze, resultsCSV, summaryText, fPValue, betaInc, verdict, EXAMPLE, K3, LIMITS } from '../site/gage-rr-calculator/gagerr.js';

// Reference numbers from an independent Python implementation (numpy sums of squares, F p-values by numerical
// integration of the F density), /tmp script run 31/12/2026. D1 = the page example.
const REF = {"D1": {"anova": {"ssP": 0.6705580111111105, "ssO": 0.0034368666666666353, "ssI": 0.000727355555555947, "ssE": 0.002148666666666674, "pI": 0.3492581994941498, "pO": 2.51909604287448e-13, "pooled": true, "rep": 3.687207977208489e-05, "op": 5.605204178537443e-05, "inter": 0, "part": 0.008274397066582242, "pctSV_grr": 10.53831102442961, "pctC_grr": 1.110559992476147, "pctSV_rep": 6.638280465517722, "ndc": 13}, "ar": {"EV": 0.006262480000000018, "AV": 0.00746300000988415, "GRR": 0.009742434238830203, "PV": 0.08696942222222209, "TV": 0.0875134014112414, "pctGRR": 11.132505515410983, "ndc": 12}}, "D2": {"anova": {"ssP": 1.075092000000003, "ssO": 0.010998049999999555, "ssI": 0.0031781999999973623, "ssE": 0.010997499999999747, "pI": 0.5960580195527769, "pO": 0.005311651650862115, "pooled": true, "rep": 0.0010125499999997934, "op": 0.000998549999999976, "inter": 0, "part": 0.06694011250000025, "pctSV_grr": 17.078348802689565, "pctC_grr": 2.9166999782632814, "pctSV_rep": 12.118176821901017, "ndc": 8}, "ar": {"EV": 0.037131779999999566, "AV": 0.031014625536079247, "GRR": 0.04838053413421132, "PV": 0.2940892500000004, "TV": 0.2980422168899472, "pctGRR": 16.23277891268536, "ndc": 8}}, "D3": {"anova": {"ssP": 2.3988180166666724, "ssO": 0.045903899999995265, "ssI": 0.24939543333332995, "ssE": 0.008781499999999682, "pI": 2.687849942617504e-13, "pO": 0.21859200485770103, "pooled": false, "rep": 0.00029271666666665606, "op": 0.0004548324074072984, "inter": 0.006781292592592504, "part": 0.04211333888888902, "pctSV_grr": 38.94382966821413, "pctC_grr": 15.166218692268751, "pctSV_rep": 7.678887421835559, "ndc": 3}, "ar": {"EV": 0.016985499999999768, "AV": 0.033367557174713305, "GRR": 0.037441969526959364, "PV": 0.2295007000000005, "TV": 0.23253488422717994, "pctGRR": 16.101657027243977, "ndc": 8}}, "D4": {"anova": {"ssP": 4.836184900000003, "ssO": 4.066666666663106e-06, "ssI": 0.04512593333332987, "ssE": 0.17794800000000002, "pI": 0.6419481011386317, "pO": 0.9992892841128288, "pooled": true, "rep": 0.002859922222222178, "op": 0, "inter": 0, "part": 0.059388217283950655, "pctSV_grr": 21.4345279407347, "pctC_grr": 4.594389880421365, "pctSV_rep": 21.4345279407347, "ndc": 6}, "ar": {"EV": 0.057268213333333394, "AV": 0, "GRR": 0.057268213333333394, "PV": 0.2902709333333332, "TV": 0.29586629243054463, "pctGRR": 19.356112811254853, "ndc": 7}}, "D4u": {"anova": {"ssP": 4.836184900000003, "ssO": 4.066666666663106e-06, "ssI": 0.04512593333332987, "ssE": 0.17794800000000002, "pI": 0.6419481011386317, "pO": 0.999189301780154, "pooled": false, "rep": 0.0029658, "op": 0, "inter": 0, "part": 0.05942743127572022, "pctSV_grr": 21.802293988614156, "pctC_grr": 4.753400231659608, "pctSV_rep": 21.802293988614156, "ndc": 6}}};
const DATA = {"D2": [[[9.892, 9.804], [9.852, 9.886]], [[10.237, 10.268], [10.304, 10.327]], [[9.861, 9.899], [9.953, 9.911]], [[9.911, 9.865], [9.94, 9.868]], [[9.505, 9.521], [9.581, 9.61]]], "D3": [[[10.164, 10.157], [9.943, 9.945], [10.042, 10.044]], [[9.866, 9.889], [9.823, 9.821], [9.907, 9.864]], [[9.734, 9.727], [9.616, 9.566], [9.756, 9.786]], [[9.861, 9.894], [9.95, 9.903], [9.981, 9.96]], [[10.392, 10.402], [10.399, 10.388], [10.275, 10.239]], [[9.799, 9.828], [9.719, 9.701], [9.73, 9.741]], [[9.963, 9.945], [10.003, 10.003], [10.015, 10.049]], [[10.211, 10.256], [9.95, 9.96], [10.014, 10.024]], [[9.589, 9.579], [9.681, 9.682], [9.601, 9.586]], [[9.868, 9.874], [9.823, 9.838], [10.044, 10.073]]], "D4": [[[9.989, 10.073, 10.124], [10.061, 10.078, 10.108], [10.07, 10.059, 10.14]], [[9.966, 9.899, 10.051], [9.86, 9.963, 9.904], [9.919, 9.948, 9.924]], [[9.956, 9.848, 9.849], [9.959, 9.88, 9.877], [9.85, 9.987, 9.961]], [[10.07, 9.949, 9.996], [9.943, 10.039, 10.08], [9.951, 10.073, 10.045]], [[10.175, 10.085, 10.254], [10.183, 10.158, 10.208], [10.203, 10.258, 10.132]], [[9.988, 10.006, 10.004], [9.927, 9.898, 9.987], [9.936, 9.937, 10.002]], [[10.063, 9.961, 10.057], [9.987, 10.121, 10.096], [10.045, 10.075, 10.117]], [[10.37, 10.433, 10.363], [10.422, 10.445, 10.451], [10.332, 10.409, 10.272]], [[9.432, 9.388, 9.54], [9.428, 9.489, 9.48], [9.484, 9.455, 9.497]], [[9.864, 9.776, 9.801], [9.828, 9.768, 9.715], [9.745, 9.827, 9.691]]]};
DATA.D1 = parseStudy(EXAMPLE).data;
DATA.D4u = DATA.D4;
const close = (a, b, rel = 1e-6, msg) => assert.ok(Math.abs(a - b) <= rel * Math.max(1e-12, Math.abs(b)) + 1e-12, `${msg}: ${a} vs ${b}`);
const ss = (t, name) => t.find((r) => r.source === name);

for (const name of ['D1', 'D2', 'D3', 'D4', 'D4u']) {
  test(`ANOVA matches the Python reference: ${name}`, () => {
    const R = REF[name].anova;
    const a = anova(DATA[name], { alpha: name === 'D4u' ? 1 : 0.05 });
    close(ss(a.full, 'Part').ss, R.ssP, 1e-9, 'SS part');
    close(ss(a.full, 'Operator').ss + 1e-9, R.ssO + 1e-9, 1e-6, 'SS op');
    close(ss(a.full, 'Part × Operator').ss, R.ssI, 1e-7, 'SS int');
    close(ss(a.full, 'Repeatability').ss, R.ssE, 1e-9, 'SS err');
    assert.ok(Math.abs(a.interactionP - R.pI) < 1e-5, `p interaction ${a.interactionP} vs ${R.pI}`);
    assert.ok(Math.abs(ss(a.table, 'Operator').p - R.pO) < 1e-5, `p operator ${ss(a.table, 'Operator').p} vs ${R.pO}`);
    assert.equal(a.pooled, R.pooled);
    close(a.var.repeat, R.rep, 1e-9, 'var rep');
    close(a.var.operator, R.op, 1e-7, 'var op');
    close(a.var.interaction, R.inter, 1e-7, 'var int');
    close(a.var.part, R.part, 1e-9, 'var part');
    const c = components(a.var, { k: 6 });
    close(c.grr.pctStudy, R.pctSV_grr, 1e-7, '%SV GRR');
    close(c.grr.contribution, R.pctC_grr, 1e-7, '%Contribution GRR');
    close(c.rows[1].pctStudy, R.pctSV_rep, 1e-7, '%SV EV');
    assert.equal(c.ndc, R.ndc);
  });
  if (REF[name].ar) test(`Average & Range matches hand computation (AIAG constants): ${name}`, () => {
    const R = REF[name].ar, a = averageRange(DATA[name]);
    assert.equal(a.available, true);
    for (const k of ['EV', 'AV', 'GRR', 'PV', 'TV']) close(a[k], R[k], 1e-9, k);
    close(a.grr.pctStudy, R.pctGRR, 1e-7, '%GRR');
    assert.equal(a.ndc, R.ndc);
  });
}

test('interaction significant: stays in the model and is said so (D3)', () => {
  const a = anova(DATA.D3);
  assert.equal(a.pooled, false);
  assert.equal(a.table.length, 5);
  assert.match(a.notes[0], /significant/);
  assert.ok(a.var.interaction > 0);
});
test('pooled: note says so; negative components set to 0 and said (D4)', () => {
  const a = anova(DATA.D4);
  assert.equal(a.pooled, true);
  assert.match(a.notes[0], /pooled into repeatability/);
  assert.deepEqual(a.negative, ['Operator']);
  assert.match(a.notes.join(' '), /negative and was set to 0/);
  const u = anova(DATA.D4, { alpha: 1 });
  assert.deepEqual(u.negative, ['Operator', 'Part × Operator']);
});
test('alpha 0.25 option reaches ANOVA; other values fall back to 0.05', () => {
  assert.equal(analyze(EXAMPLE, { alpha: 0.25 }).anova.alpha, 0.25);
  assert.equal(analyze(EXAMPLE, { alpha: 0.9 }).anova.alpha, 0.05);
});

test('F p-value and incomplete beta sanity', () => {
  close(betaInc(0.5, 2, 2), 0.5, 1e-12, 'I(0.5;2,2)');
  close(betaInc(0.3, 1, 1), 0.3, 1e-12, 'uniform');
  close(fPValue(1, 10, 10), 0.5, 1e-9, 'F=1 symmetric df');
  // Textbook critical value: F(0.05; 2, 18) = 3.5546
  assert.ok(Math.abs(fPValue(3.5546, 2, 18) - 0.05) < 1e-4);
  assert.equal(fPValue(0, 3, 4), 1);
});

test('Average & Range: by-hand tiny study (2 parts, 2 operators, 2 trials)', () => {
  // Part1: A 1,2  B 2,4 ; Part2: A 5,6  B 6,8
  const d = [[[1, 2], [2, 4]], [[5, 6], [6, 8]]];
  const a = averageRange(d);
  // ranges A: 1,1 -> 1 ; B: 2,2 -> 2 ; Rbarbar 1.5 ; EV = 1.5*0.8862
  close(a.EV, 1.5 * 0.8862, 1e-12, 'EV');
  // op means A 3.5, B 5 -> Xdiff 1.5 ; AV = sqrt((1.5*.7071)^2 - EV^2/(2*2))
  close(a.AV, Math.sqrt((1.5 * 0.7071) ** 2 - (1.5 * 0.8862) ** 2 / 4), 1e-12, 'AV');
  // part means 2.25, 6.25 -> Rp 4 ; PV = 4*0.7071
  close(a.PV, 4 * 0.7071, 1e-12, 'PV');
  close(a.TV, Math.hypot(a.GRR, a.PV), 1e-12, 'TV');
  assert.equal(a.ndc, Math.floor(1.41 * a.PV / a.GRR));
});
test('Average & Range not available outside the AIAG table; K3 has 2..10 parts', () => {
  assert.deepEqual(Object.keys(K3).map(Number), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const d = Array.from({ length: 11 }, (_, i) => [[i, i + 0.1], [i + 0.05, i]]);
  const a = averageRange(d);
  assert.equal(a.available, false);
  assert.match(a.reason, /11 parts/);
  const four = [[[1, 2, 1, 2], [1, 2, 2, 1]], [[3, 4, 3, 4], [3, 3, 4, 4]]];
  assert.match(averageRange(four).reason, /4 trials/);
});

test('parse: long, wide and AIAG layouts give the same study', () => {
  const long = parseStudy(EXAMPLE);
  assert.equal(long.ok, true); assert.equal(long.layout, 'long');
  assert.equal(long.parts.length, 10); assert.equal(long.operators.length, 3); assert.equal(long.trials, 3);
  const wide = ['Part,Operator,Trial 1,Trial 2,Trial 3'];
  long.parts.forEach((p, i) => long.operators.forEach((o, j) => wide.push([p, o, ...long.data[i][j]].join(','))));
  const w = parseStudy(wide.join('\n'));
  assert.equal(w.layout, 'wide'); assert.deepEqual(w.data, long.data);
  const aiag = ['Operator;Trial;' + long.parts.join(';')];
  long.operators.forEach((o, j) => { for (let t = 0; t < 3; t++) aiag.push([o, t + 1, ...long.parts.map((_, i) => String(long.data[i][j][t]).replace('.', ','))].join(';')); });
  const g = parseStudy(aiag.join('\r\n'));
  assert.equal(g.layout, 'aiag'); assert.deepEqual(g.data, long.data);
  assert.match(g.note, /AIAG layout/); assert.match(g.note, /semicolons/);
});
test('parse: clear errors', () => {
  assert.match(parseStudy('').error, /Paste/);
  assert.match(parseStudy('1,2,3\n4,5,6').error, /header/);
  assert.match(parseStudy('Part,Value\n1,2').error, /Operator/);
  assert.match(parseStudy('Part,Operator,Measurement\n1,A,2\n1,A,3\n2,A,2\n2,A,3').error, /only 1 operator/);
  const missing = 'Part,Operator,Measurement\n1,A,2\n1,A,3\n1,B,2\n1,B,3\n2,A,2\n2,A,3\n2,B,2';
  assert.match(parseStudy(missing).error, /has 1 trials, but others have 2/);
  const noCell = 'Part,Operator,Measurement\n1,A,2\n1,A,3\n1,B,2\n1,B,3\n2,A,2\n2,A,3';
  assert.match(parseStudy(noCell).error, /no measurements by operator B/);
  assert.match(parseStudy('Part,Operator,Measurement\n1,A,abc').error, /"abc" is not a number/);
  assert.match(parseStudy('Part,Operator,Measurement\n1,A,1\n1,B,1\n2,A,2\n2,B,2').error, /only once/);
  assert.match(parseStudy('Part,Operator,Trial 1,Trial 2\n1,A,1,\n').error, /missing "Trial 2"/);
});
test('parse: limits and echoed cells are cut', () => {
  assert.match(parseStudy('x'.repeat(LIMITS.chars + 1)).error, /2 MB/);
  assert.match(parseStudy('Part,Operator,M\n' + '1,A,1\n'.repeat(LIMITS.rows + 1)).error, /limit is 10,000 rows/);
  const long = 'Part,Operator,Measurement\n1,A,' + 'z'.repeat(5000);
  assert.ok(parseStudy(long).error.length < 200);
  const t0 = Date.now(); parseStudy('Part,Operator,Measurement\n1,A,' + '1,'.repeat(100000) + 'x'); parseStudy('Part,Operator,M\n' + '1'.repeat(1e6) + ',A,1');
  assert.ok(Date.now() - t0 < 1000, 'linear on long input');
});

test('analyze: tolerance, multiplier 5.15 and verdict wording', () => {
  const r6 = analyze(EXAMPLE, { tolerance: 0.5 });
  const r5 = analyze(EXAMPLE, { tolerance: 0.5, k: 5.15 });
  close(r5.grr.pctTol / r6.grr.pctTol, 5.15 / 6, 1e-12, '%Tol scales with k');
  close(r5.grr.pctStudy, r6.grr.pctStudy, 1e-12, '%SV does not depend on k');
  close(r6.grr.pctTol, 100 * 6 * r6.grr.sd / 0.5, 1e-12, '%Tol formula');
  assert.equal(analyze(EXAMPLE, {}).grr.pctTol, null);
  assert.equal(verdict(5, 6).level, 'good'); assert.equal(verdict(20, 6).level, 'marginal'); assert.equal(verdict(31, 3).level, 'bad');
  assert.equal(verdict(31, 3).ndcOk, false);
});

test('CSV: formulaSafe on every cell, summary text', () => {
  const evil = 'Part,Operator,Measurement\n=HYPERLINK(1),@A,1\n=HYPERLINK(1),@A,1.2\n=HYPERLINK(1),+B,1.1\n=HYPERLINK(1),+B,1.3\n-2,@A,2\n-2,@A,2.1\n-2,+B,2.2\n-2,+B,2.0';
  const r = analyze(evil);
  assert.equal(r.ok, true);
  const csv = resultsCSV(r);
  assert.ok(!/(^|,)"?[=+\-@]/m.test(csv), csv);
  assert.match(csv, /'=HYPERLINK/);
  assert.match(summaryText(r), /Common guideline \(AIAG MSA\)/);
});

test('page: keyword in title/H1, JSON-LD parses, no inline handlers, sitemap and footers link it', () => {
  const site = new URL('../site/', import.meta.url);
  const html = readFileSync(new URL('gage-rr-calculator/index.html', site), 'utf8');
  assert.match(html, /<title>Gage R&amp;R Calculator/);
  assert.match(html, /<h1>Gage R&amp;R Calculator/);
  assert.match(html, /https:\/\/jarbaslabs\.dev\/calibration\/gage-rr-calculator\//);
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline handlers');
  assert.match(html, /cloudflareinsights/);
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  const page = readFileSync(new URL('gage-rr-calculator/page.js', site), 'utf8');
  assert.ok(!/innerHTML/.test(page));
  assert.match(readFileSync(new URL('sitemap-entry.xml', site), 'utf8'), /calibration\/gage-rr-calculator\//);
  for (const p of ['index.html', 'interval-calculator/index.html', 'due-date-calculator/index.html']) assert.match(readFileSync(new URL(p, site), 'utf8'), /gage-rr-calculator\//, p);
});
