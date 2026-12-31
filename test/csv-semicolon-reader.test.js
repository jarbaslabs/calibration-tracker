// Excel in a decimal-comma locale opens a .csv split on ';' and honours a double quote only at the very start of a
// field; a ',' locale does the same with ','. So a payload after a separator INSIDE a quoted cell starts a new,
// live cell. This reader imitates that naive split and checks no resulting cell starts a formula, in every export
// that carries user text. Full-width ＝＋－＠ count too (CJK Excel treats them as formula starts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formulaSafe, toCSV, historyCSV, recordCalibration } from '../site/calib.js';
import { batchToCSV } from '../site/due-date-calculator/due.js';
import { buildSchedule, scheduleCSV } from '../site/schedule-template/schedule.js';
import { trackerRows, rowsToCSV } from '../site/interval-calculator/interval.js';
import { certCSV, formulaSafe as certSafe } from '../site/certificate-template/cert.js';

const payloads = ['=1+1', '+1+cmd|calc!A1', '@SUM(A1)', '-2+3', '＝1+1', '＋1', '＠SUM(A1)', '－2+3'];
const hostile = payloads.flatMap((p) => [p, `x;${p}`, `x; ${p}`, `x,${p}`, `x;\t${p}`, `x\n${p}`]);

// 31/12: the file's OWN separator is read with quotes (every cell holding , or ; is quoted from its first char, which
// Excel honours); only the other separator and line breaks are split naively.
export function quotedSplit(line, sep) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"' && cur === '') q = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}
function naiveCells(csv, own = ',') {
  const out = [];
  for (const sep of [';', ',']) {
    for (const line of csv.replace(/^﻿/, '').split(/\r\n|\n|\r/)) {
      for (let c of sep === own ? quotedSplit(line, sep) : line.split(sep)) {
        c = c.replace(/^\s+/, '');
        if (c.startsWith('"')) c = c.slice(1);
        out.push(c);
      }
    }
  }
  return out;
}
const live = (c) => /^[=+@＝＋＠\t]/.test(c) || /^[-－][^0-9]/.test(c);
function assertSafe(csv, where, own = ',') {
  for (const c of naiveCells(csv, own)) assert.ok(!live(c), `${where}: live cell ${JSON.stringify(c)}`);
}

test('formulaSafe neutralizes full-width formula starts, in both copies', () => {
  for (const f of [formulaSafe, certSafe]) {
    for (const p of ['＝1+1', '＋1', '－1', '＠x']) assert.equal(f(p), `'${p}`);
    assert.equal(f('x;＝1+1'), "x;'＝1+1");
    assert.equal(f('ＡＢＣ'), 'ＡＢＣ');
  }
});

test('tracker and history CSV survive a naive ; and , split', () => {
  const list = hostile.map((s, k) => {
    let i = { id: `${s}#${k}`, description: s, location: s, owner: s, last: '2026-01-01', interval: 12, unit: 'months', history: [] };
    return recordCalibration(i, '2026-06-01', { asFound: s, asLeft: s, cert: s, by: s });
  });
  assertSafe(toCSV(list, '2026-12-31'), 'toCSV');
  assertSafe(historyCSV(list), 'historyCSV');
});

test('due date, schedule, interval and certificate CSV survive a naive split', () => {
  assertSafe(batchToCSV(hostile.map((s) => ({ id: s, last: '2026-01-01', interval: 12, unit: 'months', due: '2027-01-01', daysLeft: 1 }))), 'batchToCSV');
  const s = buildSchedule(hostile.map((x, k) => ({ id: `${x}#${k}`, description: x, location: x, owner: x, last: '2026-06-01', interval: 12, unit: 'months' })), '2026-12-31', 12);
  for (const sep of [',', ';']) assertSafe(scheduleCSV(s, sep), `scheduleCSV ${sep}`, sep);
  const { rows } = trackerRows(JSON.stringify(hostile.map((x, k) => ({ id: `${x}#${k}`, description: x, interval: 12, history: [{ date: '2026-01-01', asFound: 'in' }] }))));
  assertSafe(rowsToCSV(rows), 'rowsToCSV');
  const raw = { points: hostile.slice(0, 6).map((x) => ({ nominal: x, asFound: x, asLeft: x, tol: x })) };
  for (const k of ['instrument', 'id', 'serial', 'customer', 'technician', 'procedure', 'notes', 'certNo', 'location']) raw[k] = hostile[k % hostile.length];
  assertSafe(certCSV(raw), 'certCSV');
});
