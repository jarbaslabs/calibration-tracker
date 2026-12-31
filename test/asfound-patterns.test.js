import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asFoundFailed, isFailResult, reviewNote } from '../site/calib.js';

const FAIL = ['Out of tolerance', 'OOT', 'Fail', 'Failed', 'Broken', 'Damaged', 'Defective', 'Not OK', 'NOK',
  'Reprovado', 'REPROVADA', 'Fora de tolerância', 'Fora da tolerância', 'fora de tolerancia', 'Danificado', 'Quebrado',
  'Não aprovado', 'Nao conforme', 'Außer Toleranz', 'ausser Toleranz', 'Außerhalb der Toleranz', 'Defekt', 'Beschädigt',
  'n.i.O.', 'N.I.O', 'nicht i.O.', 'Nicht in Ordnung', 'Nicht bestanden', 'Broken as found', 'OOT as found',
  'Out of cal and out of tolerance', 'Damaged, sent for repair',
  'Fora de tolerância' /* NFD */];
const PASS = ['In tolerance', 'Pass', 'OK', 'Within tolerance', 'Aprovado', 'Not failed', 'No damage', 'i.O.', 'I.O',
  'in Ordnung', 'Bestanden', 'Not damaged', 'Not broken', 'Undamaged', 'No failure', 'Não danificado', 'Sem danos',
  'Dentro da tolerância', 'kein Defekt', '10.002 mm', '', 'Pass after adjustment'];

test('as found: failure wording in English, Portuguese and German warns', () => {
  for (const t of FAIL) assert.equal(asFoundFailed(t), true, t);
});

test('as found: pass wording and negated failures do not warn', () => {
  for (const t of PASS) assert.equal(asFoundFailed(t), false, t);
});

test('as found: "Out of cal" alone means overdue, not out of tolerance (no 7.1.5.2 warning)', () => {
  for (const t of ['Out of cal', 'Out of calibration', 'out-of-cal', 'Out of cal.', 'Out of calibration as found'])
    assert.equal(asFoundFailed(t), false, t);
  assert.equal(reviewNote({ id: 'G1', last: '2026-01-10' }, '2026-12-31', 'Out of calibration'), '');
  assert.match(reviewNote({ id: 'G1', last: '2026-01-10' }, '2026-12-31', 'Danificado'), /since 2026-01-10/);
});

test('as left keeps "Out of cal" as failed (tracker Failed status unchanged) and gains the new words', () => {
  assert.equal(isFailResult('Out of calibration'), true);
  for (const t of ['Broken', 'Damaged', 'Reprovado', 'Defekt', 'n.i.O.']) assert.equal(isFailResult(t), true, t);
  for (const t of ['Aprovado', 'i.O.', 'No damage']) assert.equal(isFailResult(t), false, t);
});

test('hostile input stays fast', () => {
  const big = ['n. '.repeat(100000), 'não '.repeat(100000), 'not '.repeat(100000) + 'x', 'i.o.'.repeat(100000), 'außer '.repeat(100000)];
  const t0 = Date.now();
  for (const b of big) { asFoundFailed(b); isFailResult(b); }
  assert.ok(Date.now() - t0 < 500, `took ${Date.now() - t0} ms`);
});
