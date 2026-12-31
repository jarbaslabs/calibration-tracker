import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardHTML, cardStatus } from '../site/cards.js';
import { normalizeItem, nextDue, statusOf, daysBetween } from '../site/calib.js';

const today = '2026-12-31';
const row = (raw) => { const i = normalizeItem(raw); const due = nextDue(i); return { i, due, st: statusOf(i, today), left: due ? daysBetween(today, due) : null }; };

test('cardStatus: failed, overdue, due soon, today, ok, no date', () => {
  assert.equal(cardStatus('failed', 40), 'Failed - do not use');
  assert.equal(cardStatus('failed', -3), 'Failed - do not use');
  assert.equal(cardStatus('overdue', -41), 'Overdue by 41 days');
  assert.equal(cardStatus('overdue', -1), 'Overdue by 1 day');
  assert.equal(cardStatus('due30', 0), 'Due today');
  assert.equal(cardStatus('due30', 12), 'Due in 12 days');
  assert.equal(cardStatus('due60', 1), 'Due in 1 day');
  assert.equal(cardStatus('ok', 200), 'OK');
  assert.equal(cardStatus('unknown', null), 'No date');
});

test('cardHTML: ID and description in the heading, status, next due, last, interval, location', () => {
  const h = cardHTML(row({ id: 'CAL-001', description: 'Digital caliper', location: 'Inspection', owner: 'QA', last: '2025-11-20', interval: 12, unit: 'months' }), false, 3);
  assert.match(h, /<h3 id="c-3"><span class="c-id">CAL-001<\/span> <span class="c-desc">Digital caliper<\/span><\/h3>/);
  assert.match(h, /aria-labelledby="c-3"/);
  assert.match(h, /class="c st-overdue"/);
  assert.match(h, /<span class="badge">Overdue by 41 days<\/span>/);
  assert.match(h, /<dt>Next due<\/dt><dd>2026-11-20<\/dd>/);
  assert.match(h, /<dt>Last calibrated<\/dt><dd>2025-11-20<\/dd>/);
  assert.match(h, /<dt>Interval<\/dt><dd>12 months<\/dd>/);
  assert.match(h, /<dt>Location<\/dt><dd>Inspection<\/dd>/);
  for (const act of ['cal', 'sticker', 'hist', 'edit', 'del']) assert.match(h, new RegExp(`data-act="${act}" data-id="CAL-001"`));
});

test('cardHTML: failed beats the date; no date says so; empty fields left out', () => {
  const f = cardHTML(row({ id: 'TW-1', last: '2026-12-01', interval: 12, unit: 'months', history: [{ date: '2026-12-01', asFound: 'Pass', asLeft: 'Out of tolerance' }] }));
  assert.match(f, /st-failed/); assert.match(f, /Failed - do not use/);
  const u = cardHTML(row({ id: 'GB-1', last: null, interval: 24, unit: 'months' }));
  assert.match(u, /No date/); assert.match(u, /<dd>Not set<\/dd>/); assert.match(u, /<dd>Not recorded<\/dd>/);
  assert.doesNotMatch(u, /<dt>Location<\/dt>/); assert.doesNotMatch(u, /c-desc/);
});

test('cardHTML: history closed by default, listed newest first when open', () => {
  const r = row({ id: 'M-1', last: '2026-06-01', interval: 12, unit: 'months', history: [
    { date: '2025-06-01', asFound: 'Pass', asLeft: 'Pass', cert: 'A1', by: 'Lab' }, { date: '2026-06-01', asFound: 'Fail', asLeft: 'Pass', cert: 'B2', by: 'Lab' }] });
  const closed = cardHTML(r, false);
  assert.match(closed, /aria-expanded="false"/); assert.match(closed, /History \(2\)/); assert.doesNotMatch(closed, /c-hist/);
  const open = cardHTML(r, true);
  assert.match(open, /aria-expanded="true"/);
  assert.ok(open.indexOf('2026-06-01</strong>') < open.indexOf('2025-06-01</strong>'));
  assert.match(open, /Cert\.: B2/);
});

test('cardHTML escapes everything from storage', () => {
  const h = cardHTML(row({ id: '<img src=x onerror=alert(1)>', description: '"><script>', location: "O'Neil & co", last: '2026-01-01', interval: 12, unit: 'months',
    history: [{ date: '2026-01-01', asLeft: '<b>x</b>', by: '<i>' }] }), true);
  assert.doesNotMatch(h, /<img|<script|<b>x|<i>/);
  assert.match(h, /O&#39;Neil &amp; co/);
});

test('phone view: cards list in the page, table hidden and cards shown only at <= 600 px, 44 px buttons, delegated clicks', () => {
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
  assert.match(html, /<ul id="cards" class="cards" aria-label="Instruments"><\/ul>/);
  assert.match(css, /\.cards \{ display: none;/);
  const mq = css.slice(css.indexOf('@media (max-width: 600px)'));
  assert.match(mq, /\.table-wrap > table \{ display: none; \}/);
  assert.match(mq, /\.cards \{ display: grid;/);
  assert.match(mq, /\.c-actions button \{ min-height: 44px;/);
  assert.match(js, /\$\('#table-wrap'\)\.addEventListener\('click'/);
  assert.match(js, /\$\('#cards'\)\.innerHTML = /);
  assert.doesNotMatch(html + js, /\son(click|load|error)=/i);
});

// Security review 2026-12-31: cardHTML stays safe even on raw, non-normalized input.
test('cardHTML escapes or drops hostile non-normalized fields', async () => {
  const { cardHTML: card } = await import('../site/cards.js');
  const P = '"><img src=x onerror=alert(1)>';
  for (const open of [false, true]) {
    const h = card({ i: { id: P, description: P, location: P, owner: P, history: { length: P } }, due: P, st: P, left: P }, open, P);
    assert.ok(!h.includes('<img'), h);
    const h2 = card({ i: { id: 'a', history: [P, { date: P, asFound: P, by: P }, null] }, st: 'ok', left: 5 }, open, 1);
    assert.ok(!h2.includes('<img'), h2);
  }
});
