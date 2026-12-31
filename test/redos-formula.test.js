// seguranca 31/12 04:30: formulaSafe/formulaUnsafe stay linear on long delimiter runs and keep the old behavior.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formulaSafe, formulaUnsafe, toCSV } from '../site/calib.js';
import { formulaSafe as certSafe } from '../site/certificate-template/cert.js';

// 06:15: reference updated to the new rule (NBSP/U+3000/spaces/quotes before = at start too, apostrophes counted)
const oldSafe = (v) => { const s = String(v ?? ''); return (/^'*[ \t\r\n"\u00a0\u3000]*[=+\-@＝＋－＠]|^'*[\t\r]/.test(s) ? `'${s}` : s).replace(/([,;\t\r\n])([ \t"\u00a0\u3000]*)(?=[=+\-@＝＋－＠])/g, "$1$2'"); };
const oldUnsafe = (v) => String(v ?? '').replace(/^'(?='*[ \t\r\n"\u00a0\u3000]*[=+\-@＝＋－＠]|'*[\t\r])/, '').replace(/([,;\t\r\n])([ \t"\u00a0\u3000]*)'(?=[=+\-@＝＋－＠])/g, '$1$2');

test('long tab/quote runs are fast', () => {
  for (const s of ['\t'.repeat(200000), '\t'.repeat(200000) + "'=1", (',"\t').repeat(70000) + '=']) {
    const t = Date.now(); formulaSafe(s); formulaUnsafe(s); certSafe(s);
    assert.ok(Date.now() - t < 1000, `took ${Date.now() - t}ms`);
  }
});

test('same output as the previous regexes on random input', () => {
  const alpha = [',', ';', '\t', '\r', '\n', ' ', '"', "'", '=', '+', '-', '@', '＝', '＠', 'a', '1', '\u00a0', '\u3000'];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 20000; k++) {
    let s = ''; const n = Math.floor(rnd() * 10);
    for (let j = 0; j < n; j++) s += alpha[Math.floor(rnd() * alpha.length)];
    assert.equal(formulaSafe(s), oldSafe(s), JSON.stringify(s));
    assert.equal(certSafe(s), oldSafe(s), JSON.stringify(s));
    assert.equal(formulaUnsafe(s), oldUnsafe(s), JSON.stringify(s));
  }
});

test('unescaped hostile import is re-neutralized on export', () => {
  const item = { id: formulaUnsafe("'=HYPERLINK(\"http://x\")"), description: formulaUnsafe("a;'=1+1\n'@SUM(1)"), last: '2026-01-01', interval: 12, unit: 'months', history: [] };
  const csv = toCSV([item], '2026-12-31');
  assert.ok(!/(^|[,;\n\t"])[=@+\-]/m.test(csv.split('\r\n').slice(1).join('\n').replace(/,-?\d+,/g, ',')), csv);
});
