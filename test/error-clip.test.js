import test from 'node:test';
import assert from 'node:assert/strict';
import { importRows, clipCell } from '../site/calib.js';
import { convertExport } from '../site/gagetrak-alternative/gagetrak.js';

const big = 'x'.repeat(200000);

test('clipCell cuts long text to 60 chars plus ellipsis, keeps short text', () => {
  assert.equal(clipCell('abc'), 'abc');
  assert.equal(clipCell(big).length, 61);
  assert.ok(clipCell(big).endsWith('…'));
  assert.equal(clipCell(undefined), '');
});

test('tracker import error messages never echo a whole huge cell', () => {
  const { errors } = importRows([['ID', 'Last', 'Interval'], ['G-1', big, big], ['G-1', '2026-01-10', '12']], { id: 0, last: 1, interval: 2 });
  assert.ok(errors.length >= 2);
  for (const e of errors) assert.ok(e.reason.length < 200, e.reason.slice(0, 80));
  assert.ok(errors.some((e) => e.reason.startsWith('could not read interval "xxx')));
  assert.ok(errors.some((e) => e.reason.startsWith('could not read date "xxx')));
});

test('GAGEtrak import error messages are clipped too', () => {
  const csv = `Gage ID,Last Calibration Date,Calibration Frequency\nG-1,${big},${big}\n`;
  const out = convertExport(csv);
  assert.ok(out.errors.length >= 1);
  for (const e of out.errors) assert.ok(e.reason.length < 200, e.reason.slice(0, 80));
});

test('due-date batch error messages are clipped', async () => {
  const { parseBatch } = await import('../site/due-date-calculator/due.js');
  const out = parseBatch(`G-1,2026-01-10,${big}\nG-2,${big},12\nG-0,2026-01-10,12`, { today: '2026-06-01' });
  assert.ok(out.errors.length >= 1);
  for (const e of out.errors) assert.ok(e.reason.length < 200, e.reason.slice(0, 80));
});

test('sticker batch messages are clipped', async () => {
  const { parseBatch, resolveLabel } = await import('../site/sticker-generator/sticker.js');
  const out = parseBatch(`ID,Last,Interval\nG-1,${big},12\nG-2,2026-01-10,${big}`);
  assert.ok(out.errors.length >= 2);
  for (const e of out.errors) assert.ok(e.length < 200, e.slice(0, 80));
  const r = resolveLabel({ id: big, last: '' }, { today: '2026-06-01' });
  if (r.skip) assert.ok(r.skip.length < 200);
});

test('clipCell never splits a surrogate pair', () => {
  const s = 'a'.repeat(59) + '😀' + 'b'.repeat(10);
  const c = clipCell(s);
  assert.ok(c.endsWith('😀…'));
  assert.doesNotThrow(() => encodeURIComponent(c));
});
