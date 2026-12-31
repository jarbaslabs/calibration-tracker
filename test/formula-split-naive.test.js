// seguranca 31/12 09:45: after the file's own separator only a plain signed number skips the '; a sheet that splits
// pasted CSV text on the separator ignoring quotes must never get a live formula cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formulaSafe } from '../site/calib.js';
import { formulaSafe as certSafe } from '../site/certificate-template/cert.js';

const live = (cell) => /^[ \t" 　]*[=+\-@＝＋－＠]/.test(cell) && !/^[ "]*[+\-][\d. %]*"?$/.test(cell);

for (const [name, safe] of [['calib', formulaSafe], ['cert', certSafe]]) {
  for (const sep of [',', ';']) {
    test(`${name}: naive split on '${sep}' never yields a live formula`, () => {
      for (const v of ['a,=IMAGE(CHAR(104)&A2),b', 'a;=1+1;b', 'Out of tolerance,=IMAGE(CHAR(104)&A2), see lab', 'x, @SUM(A1)', 'x;+A1*2', 'x, -1+A1', 'x,+4.2%=1']) {
        const out = safe(v, sep);
        for (const cell of out.split(sep)) assert.ok(!live(cell), `${JSON.stringify(v)} -> ${JSON.stringify(cell)}`);
      }
    });
    test(`${name}: sign + TAB after own '${sep}' stays protected (seguranca 09:50)`, () => {
      for (const v of [`Out of tolerance${sep}-\tIMAGE(CHAR(104)&A2)`, `x${sep}+1%\tIMAGE(A2)`, `x${sep}-\tIMAGE(A2)`]) {
        assert.ok(safe(v, sep).includes(`${sep}'`), JSON.stringify(safe(v, sep)));
      }
    });
    test(`${name}: signed number after own '${sep}' stays clean`, () => {
      assert.equal(safe(`Out of tolerance${sep} +4.2%`, sep), `Out of tolerance${sep} +4.2%`);
      assert.equal(safe(`as found${sep}-0.02`, sep), `as found${sep}-0.02`);
    });
  }
}
