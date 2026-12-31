import test from 'node:test';
import assert from 'node:assert/strict';
import { countPreview, isFailResult, guessMapping, parseCSV } from '../site/calib.js';
import { readFileSync } from 'node:fs';

test('countPreview: new vs already in list, distinct IDs, export apostrophe undone', () => {
  const list = [{ id: 'G-1' }, { id: '-02' }];
  const rows = parseCSV("ID,Last cal,Interval\nG-1,2025-01-01,12\nG-2,2025-01-01,12\nG-2,2025-02-01,12\n'-02,2025-01-01,6\n,2025-01-01,6");
  assert.deepEqual(countPreview(list, rows, 0), { added: 1, updated: 2 });
  assert.deepEqual(countPreview([], rows, 0), { added: 3, updated: 0 });
  assert.deepEqual(countPreview(list, rows, -1), { added: 0, updated: 0 });
  assert.deepEqual(countPreview(null, null, 0), { added: 0, updated: 0 });
});

test('out of use / service in PT and DE counts as failed', () => {
  for (const t of ['Fora de uso', 'fora de serviço', 'Fora de servico', 'Außer Betrieb', 'ausser Betrieb', 'Out of service'])
    assert.equal(isFailResult(t), true, t);
  for (const t of ['Em uso', 'Em serviço', 'In Betrieb', 'Aprovado', 'Dentro da tolerância'])
    assert.equal(isFailResult(t), false, t);
});

test('llms.txt: short aliases it says need the whole header really do not match partially', () => {
  const txt = readFileSync(new URL('../site/llms.txt', import.meta.url), 'utf8');
  assert.match(txt, /except names under 4 letters and found, left,\ncert, tech, report, cert id, vendor/);
  const m = guessMapping(['Tag', 'Last cal', 'Interval', 'Lost and found box', 'Left side', 'Vendor part no']);
  assert.equal(m.asFound, -1); assert.equal(m.asLeft, -1); assert.equal(m.by, -1);
});

test('negated PT/DE "fora de"/"außer" is not a failure (cético 1855)', async () => {
  const { isFailResult } = await import('../site/calib.js');
  const assert = (await import('node:assert/strict')).default;
  for (const t of ['Não está fora de uso', 'nicht außer Betrieb', 'Não está fora de tolerância', 'nicht außer Toleranz']) assert.equal(isFailResult(t), false, t);
  for (const t of ['Fora de uso', 'Außer Betrieb', 'Fora de tolerância']) assert.equal(isFailResult(t), true, t);
});
