// seguranca 31/12 06:15: NBSP/U+3000/spaces/quotes before = at cell start and after ; , tab CR LF are neutralized.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formulaSafe, formulaUnsafe } from '../site/calib.js';
import { formulaSafe as certSafe } from '../site/certificate-template/cert.js';
const NB = String.fromCharCode(0xa0), ID = String.fromCharCode(0x3000);
test('NBSP/U+3000 before formula starts', () => {
  for (const f of [formulaSafe, certSafe]) {
    assert.equal(f('x;' + NB + '=1+1'), 'x;' + NB + "'=1+1");
    assert.equal(f('x,' + ID + '"+1'), 'x,' + ID + "\"'+1");
    assert.equal(f(NB + '=1+1'), "'" + NB + '=1+1');
    assert.equal(f(' =1'), "' =1");
    assert.equal(f("'=1"), "''=1");
    assert.equal(f('a' + NB + 'b'), 'a' + NB + 'b');
  }
});
test('round-trip exact', () => {
  for (const v of ['x;' + NB + '=1+1', NB + '=1', ' =1', "'=1", "' =1", "it's", "'x", 'x;' + ID + '@a', '\tx', "'\tx"]) assert.equal(formulaUnsafe(formulaSafe(v)), v, JSON.stringify(v));
});
test('linear', () => {
  const s = (';' + NB + ID + '"').repeat(60000) + '=';
  const t = Date.now(); formulaUnsafe(formulaSafe(s)); certSafe(NB.repeat(200000) + 'x');
  assert.ok(Date.now() - t < 1500);
});
