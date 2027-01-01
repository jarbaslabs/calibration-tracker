// Unequal subgroup sizes (client round 01/01, BLOCKING 2): per-subgroup limits as Minitab (Rbar / Sbar methods).
// Reference: scripts/control-unequal-validate.py (numpy + scipy, run 01/01/2027 with uvx) -> control-unequal-py.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze, compute, resultsCSV, verdictText, signals, fix } from '../site/control-chart-calculator/control.js';

const PY = JSON.parse(readFileSync(new URL('control-unequal-py.json', import.meta.url), 'utf8'));
const close = (a, b, msg, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.max(1e-12, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const txt = (rows) => rows.map((r) => r.join(' ')).join('\n');

for (const [name, c] of Object.entries(PY)) {
  for (const kind of ['r', 's']) {
    test(`case ${name}, X-bar ${kind.toUpperCase()}: per-subgroup limits, sigma and rules match scipy`, () => {
      const r = analyze(txt(c.rows), { subgroups: true, chart: kind === 's' ? 'xbar-s' : 'xbar-r' });
      assert.ok(r.ok, r.error); assert.equal(r.vary, true);
      const py = c[kind];
      close(r.sigma, py.sigma, 'sigma', 1e-8); close(r.top.cl, py.cl, 'cl');
      py.ucl.forEach((v, i) => { close(r.top.uclAt[i], v, `ucl ${i}`, 1e-8); close(r.top.lclAt[i], py.lcl[i], `lcl ${i}`, 1e-8); });
      py.dcl.forEach((v, i) => {
        close(r.bottom.clAt[i], v, `dcl ${i}`, 1e-8); close(r.bottom.uclAt[i], py.ducl[i], `ducl ${i}`, 1e-8);
        if (py.dlcl[i] === 0) assert.equal(r.bottom.lclAt[i], 0); else close(r.bottom.lclAt[i], py.dlcl[i], `dlcl ${i}`, 1e-7);
      });
      for (const k of ['1', '2', '3', '4']) assert.deepEqual(r.top.rules[k].map((i) => i + 1), py.rules[k], `rule ${k}`);
      assert.deepEqual(r.bottom.rules[1].map((i) => i + 1), py.drule1, 'dispersion rule 1');
      assert.ok(r.notes.some((n) => n.startsWith('Subgroups have different sizes: limits vary per subgroup.')));
    });
  }
}

test('5, 4, 5 after a scrapped part no longer errors; per-subgroup CSV columns', () => {
  const r = analyze(txt(PY.A.rows), { subgroups: true, chart: 'xbar-r' });
  assert.equal(r.n, 5); // most common size for the summary
  const csv = resultsCSV(r);
  assert.match(csv, /Subgroup,n,X̄,X̄ LCL,X̄ UCL,R,R CL,R LCL,R UCL/);
  assert.match(csv, /Subgroup size,"varies \(3 to 5\); limits below are for n = 5/);
  assert.equal(csv.trim().split('\r\n').filter((l) => /^\d+,\d+,/.test(l)).length, 12);
  assert.match(verdictText(r).head, /Out of control/);
  assert.equal(signals(r, (v) => fix(v, r.dp)).length, 2);
});

test('a one-value subgroup among others is refused with what to do', () => {
  const e = analyze('10.1 10.2 10.0\n10.0 10.1\n10.2\n10.1 10.0 10.2', { subgroups: true, chart: 'xbar-s' }).error;
  assert.match(e, /Row 3 has only one value, and X-bar S needs at least 2 values per subgroup\. Add the missing value, delete that row/);
  assert.match(analyze(Array(26).fill(1).map((v, i) => i).join(' ') + '\n1 2 3', { subgroups: true }).error, /row 1 has 26/);
});

test('equal sizes unchanged: no vary fields and the same numbers', () => {
  const rows = [[1, 2, 3], [2, 3, 5], [1, 1, 2], [4, 2, 3]];
  const r = compute(rows, { chart: 'xbar-r' });
  assert.equal(r.vary, undefined); assert.equal(r.top.uclAt, undefined);
  const u = compute([...rows, [2, 3]], { chart: 'xbar-r' });
  assert.equal(u.vary, true); assert.deepEqual(u.sizes, [3, 3, 3, 3, 2]); assert.equal(u.n, 3);
});

test('MINOR 10: chart type labels say "usual for"', () => {
  const html = readFileSync(new URL('../site/control-chart-calculator/index.html', import.meta.url), 'utf8');
  assert.match(html, />X-bar R \(usual, subgroups up to 10\)</);
  assert.match(html, />X-bar S \(usual, subgroups over 10\)</);
});
