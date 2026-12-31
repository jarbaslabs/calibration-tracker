import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isFailResult, statusOf, summarize, toCSV, toICS, recordCalibration, normalizeItem, stickerCSV, STATUS_TEXT, parseCSV } from '../site/calib.js';
import { parseBatch, resolveLabel } from '../site/sticker-generator/sticker.js';
import { summary as certSummary } from '../site/certificate-template/cert.js';

const today = '2026-12-30';
const inst = (asLeft, asFound = '') => normalizeItem({ id: 'G-1', last: '2026-12-01', interval: 12, unit: 'months',
  history: [{ date: '2026-12-01', asFound, asLeft, cert: 'C1', by: 'Lab' }] });

test('isFailResult: failure wording', () => {
  for (const s of ['Fail', 'FAIL', 'failed', ' Failed ', 'Out of tolerance', 'out-of-tolerance', 'OOT', 'Out of spec', 'Out of specification',
    'Reject', 'Rejected', 'Not OK', 'not ok', 'NOK', 'NG', 'N.G.', 'Do not use', "Don't use", 'DO NOT USE', 'Scrapped', 'Retired',
    'Out of service', 'Non-conforming', 'Nonconforming', 'Not in tolerance', 'Not within tolerance', 'Failure', 'Failed - sent for repair',
    'Out of tolerance (2 of 5 points)', 'Out of tolerance (1 of 3 points), adjusted', 'fail – adjust', 'Not passed']) {
    assert.equal(isFailResult(s), true, s);
  }
});

test('isFailResult: no false positives', () => {
  for (const s of ['', '   ', null, undefined, 0, 12.5, '10.002', '10.002 mm', '-0.01', '±0.02', '100%', 'Pass', 'PASS', 'Passed', 'OK', 'ok', 'Okay',
    'In tolerance', 'Within tolerance', 'In tolerance, adjusted', 'Within spec', 'Not failed', 'No failures', 'Did not fail', 'Pass after adjustment',
    'Adjusted', 'Good', 'Accepted', 'As found', 'Calibrated', 'Acceptable', 'Pass (failed as found)', 'Longer', 'ng-ring gage', 'Failsafe valve ok',
    { a: 1 }, 'Tolerance check', 'Reported']) {
    assert.equal(isFailResult(s), false, String(s));
  }
});

test('statusOf: As left Fail on the newest record wins over the due date', () => {
  assert.equal(statusOf(inst('Pass'), today), 'ok');
  assert.equal(statusOf(inst('Fail'), today), 'failed');
  assert.equal(statusOf(inst('Out of tolerance'), today), 'failed');
  // As found Fail with As left empty is ambiguous (maybe adjusted): the due date decides.
  assert.equal(statusOf(inst('', 'Fail'), today), 'ok');
  assert.equal(statusOf(inst('In tolerance', 'Fail'), today), 'ok');
  // Failed even with no interval (would otherwise be 'unknown') and even when overdue.
  assert.equal(statusOf({ id: 'x', last: null, interval: null, history: [{ date: '2025-01-01', asLeft: 'FAIL' }] }, today), 'failed');
  const old = normalizeItem({ id: 'o', last: '2025-01-01', interval: 6, history: [{ date: '2025-01-01', asLeft: 'Fail' }] });
  assert.equal(statusOf(old, today), 'failed');
});

test('statusOf: only the newest record counts; a new passing calibration clears failed', () => {
  const failed = inst('Fail');
  const fixed = recordCalibration(failed, '2026-12-20', { asFound: 'Fail', asLeft: 'Pass after adjustment', by: 'Lab' });
  assert.equal(statusOf(fixed, today), 'ok');
  const older = normalizeItem({ id: 'h', last: '2026-12-01', interval: 12, history: [{ date: '2026-12-01', asLeft: 'Pass' }, { date: '2026-06-01', asLeft: 'Fail' }] });
  assert.equal(statusOf(older, today), 'ok');
  const again = recordCalibration(fixed, '2026-12-29', { asLeft: 'OOT' });
  assert.equal(statusOf(again, today), 'failed');
  // A new bare record (no details) clears it too: nobody wrote it failed.
  assert.equal(statusOf(recordCalibration(failed, '2026-12-29', {}), today), 'ok');
});

test('summarize counts failed and still adds up to total', () => {
  const list = [inst('Fail'), inst('Pass'), inst('NOK'), { id: 'n', last: null, interval: 12 }];
  const s = summarize(list, today);
  assert.equal(s.failed, 2); assert.equal(s.ok, 1); assert.equal(s.unknown, 1); assert.equal(s.total, 4);
  const sum = Object.entries(s).filter(([k]) => k !== 'total').reduce((a, [, v]) => a + v, 0);
  assert.equal(sum, s.total);
  for (const k of Object.keys(s)) if (k !== 'total') assert.ok(STATUS_TEXT[k], `STATUS_TEXT.${k}`);
});

test('CSV export has Failed text and code; .ics does not break', () => {
  const rows = parseCSV(toCSV([inst('Fail'), inst('Pass')], today));
  assert.deepEqual(rows[1].slice(8, 10), ['Failed - do not use', 'failed']);
  assert.equal(rows[1][11], 'Fail');
  assert.deepEqual(rows[2].slice(8, 10), ['OK', 'ok']);
  const ics = toICS([inst('Fail')], new Date('2026-12-30T12:00:00Z'), today);
  assert.match(ics, /BEGIN:VEVENT/); assert.doesNotMatch(ics, /undefined/);
});

test('sticker: a failed instrument from the tracker prints DO NOT USE in red', () => {
  const r = parseBatch(stickerCSV([inst('Fail'), inst('Pass')]));
  assert.deepEqual(r.errors, []);
  assert.equal(r.labels[0].failed, true); assert.equal(r.labels[1].failed, undefined);
  assert.deepEqual(resolveLabel(r.labels[0], { colorChoice: 'auto', variant: 'calibrated', today }), { variant: 'donotuse', color: 'red' });
  assert.equal(resolveLabel(r.labels[1], { colorChoice: 'auto', variant: 'calibrated', today }).variant, 'calibrated');
  // The tracker's CSV export pasted in works too (Status column holds the plain text).
  const r2 = parseBatch(toCSV([inst('Out of tolerance'), inst('Pass')], today));
  assert.equal(r2.labels[0].failed, true); assert.equal(r2.labels[1].failed, undefined);
});

test('certificate "Add to tracker" text: out of tolerance as left is failed, in tolerance is not', () => {
  assert.equal(isFailResult(certSummary([{ nominal: '10', asFound: '10.5', asLeft: '10.4', tol: '0.1' }]).asLeft), true);
  assert.equal(isFailResult(certSummary([{ nominal: '10', asFound: '10.5', asLeft: '10.0', tol: '0.1' }]).asLeft), false);
});

test('page: Failed filter before Overdue, label and style exist', () => {
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('data-filter="failed"') > 0 && html.indexOf('data-filter="failed"') < html.indexOf('data-filter="overdue"'));
  const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
  assert.match(app, /failed: 'Failed - do not use'/);
  assert.match(readFileSync(new URL('../site/style.css', import.meta.url), 'utf8'), /\.st-failed \.badge/);
  const gt = readFileSync(new URL('../site/gagetrak-alternative/page.js', import.meta.url), 'utf8');
  assert.match(gt, /const STATUS = \{ failed:/);
});

test('cetico: As found clauses in the As left field do not fail; more fail wording; no en dash in CSV', () => {
  for (const t of ['Failed as found, adjusted', 'OOT as found', 'Fail (as found)', 'As found OOT', 'As-found fail; adjusted',
    'Adjusted, pass', 'In tol', 'Limited use', 'Conditional pass', 'N/A', '–', '-', 'Pass - see note'])
    assert.equal(isFailResult(t), false, t);
  for (const t of ['As found OOT, as left OOT', 'Exceeds tolerance', 'Outside tolerance', 'Beyond spec', 'Inoperative',
    '0.002 OOT?', 'Failed - do not use', 'fail – adjust'])
    assert.equal(isFailResult(t), true, t);
  const csv = toCSV([inst('Fail')], today);
  assert.ok(!/[–—]/.test(csv), 'CSV has no en/em dash');
  assert.ok(!/[–—]/.test(stickerCSV([inst('Fail')])));
});
