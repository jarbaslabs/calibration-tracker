import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { eLevel, missLevel, faLevel, parseStudy, analyze, verdict, EXAMPLE } from '../site/attribute-agreement-analysis/attr.js';

test('AIAG Table III-C 6 boundaries are inclusive', () => {
  assert.equal(eLevel(90), 'good'); assert.equal(eLevel(80), 'marginal'); assert.equal(eLevel(79.9), 'bad');
  assert.equal(missLevel(2), 'good'); assert.equal(missLevel(5), 'marginal'); assert.equal(missLevel(5.1), 'bad');
  assert.equal(faLevel(5), 'good'); assert.equal(faLevel(10), 'marginal'); assert.equal(faLevel(10.1), 'bad');
});

test('hidden calc-grid stays hidden', () => {
  const html = fs.readFileSync(new URL('../site/attribute-agreement-analysis/index.html', import.meta.url), 'utf8');
  assert.match(html, /\.calc-grid\[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(html, /above 90%|below 2%/);
});

test('worst within appraiser kappa can lower the verdict', () => {
  const k = (v) => ({ kappa: v });
  const good = { kappa: k(0.9) };
  const v = verdict({ allVsStd: good, within: [{ appraiser: 'A', kappa: k(0.95) }, { appraiser: 'B', kappa: k(0.3) }] });
  assert.equal(v.level, 'bad');
  assert.ok(v.lines.some((l) => /Lowest within appraiser kappa: B = 0\.300/.test(l)));
  const ok = verdict({ allVsStd: good, within: [{ appraiser: 'A', kappa: k(0.95) }] });
  assert.equal(ok.level, 'good');
  assert.ok(!ok.lines.some((l) => /Lowest within/.test(l)));
});

test('CSV leaves negative numbers as numbers, still guards formulas', async () => {
  const { resultsCSV } = await import('../site/attribute-agreement-analysis/attr.js');
  const s = parseStudy(EXAMPLE); const res = analyze(s);
  const r0 = res.within[0]; r0.kappa.z = -1.5; r0.appraiser = '=HYPERLINK("x")';
  const csv = resultsCSV(res);
  assert.match(csv, /,-1\.5000,/);
  assert.doesNotMatch(csv, /'-1\.5000/);
  assert.match(csv, /'=HYPERLINK/);
});
