// Phone view of the tracker: one card per instrument (<= 600 px). Pure functions, no DOM, so they run in node tests.
// A separate list instead of restyling the <table> with display:block, which strips table semantics for screen
// readers (Adrian Roselli, "A Responsive Accessible Table", 2017). The desktop table is unchanged.
import { intervalText } from './calib.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Badge text on a card: the status AND how far off, so the phone needs no "Days left" column. */
export function cardStatus(st, left) {
  if (st === 'failed') return 'Failed - do not use';
  if (st === 'unknown' || left === null || left === undefined) return 'No date';
  if (left < 0) return `Overdue by ${plural(-left, 'day')}`;
  if (left === 0) return 'Due today';
  if (st === 'ok') return 'OK';
  return `Due in ${plural(left, 'day')}`;
}

/** One instrument as a card. `r` = { i, due, st, left }; `open` = history shown; `n` = position, for a safe heading id. */
export function cardHTML(r, open = false, n = 0) {
  const { i, due, left } = r;
  // Defence in depth: app.js passes normalized items, but this stays safe on any input (only safe tokens go raw).
  const st = /^[a-z0-9]+$/.test(r.st) ? r.st : 'unknown';
  n = Number.isInteger(n) ? n : 0;
  const id = esc(i.id);
  const hist = Array.isArray(i.history) ? i.history : [];
  const facts = [
    ['Next due', due || 'Not set'],
    ['Last calibrated', i.last || 'Not recorded'],
    ['Interval', intervalText(i.interval, i.unit) || ''],
    ['Location', i.location],
    ['Owner', i.owner],
  ].filter(([, v]) => v);
  const histBody = !open ? '' : hist.length
    ? `<ol class="c-hist" aria-label="Calibration history: ${id}">${[...hist].reverse().map((h) => (h && typeof h === 'object' ? h : { date: h })).map((h) => `<li><strong>${esc(h.date)}</strong>`
      + [['As found', h.asFound], ['As left', h.asLeft], ['Cert.', h.cert], ['By', h.by]].filter(([, v]) => v)
        .map(([k, v]) => ` <span>${k}: ${esc(v)}</span>`).join('') + '</li>').join('')}</ol>`
    : '<p class="small">No calibration recorded yet.</p>';
  return `<li class="c st-${st}"><article aria-labelledby="c-${n}">
  <div class="c-head"><h3 id="c-${n}"><span class="c-id">${id}</span>${i.description ? ` <span class="c-desc">${esc(i.description)}</span>` : ''}</h3>
  <span class="badge">${esc(cardStatus(st, Number.isFinite(left) ? left : null))}</span></div>
  <dl class="c-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  <div class="c-actions"><button type="button" data-act="cal" data-id="${id}" aria-label="Record calibration for ${id}">Record calibration</button>
  <button type="button" data-act="sticker" data-id="${id}" aria-label="Print sticker for ${id}">Print sticker</button>
  <button type="button" data-act="hist" data-id="${id}" aria-expanded="${open}" aria-label="History for ${id} (${hist.length})">History (${hist.length})</button>
  <button type="button" data-act="edit" data-id="${id}" aria-label="Edit ${id}">Edit</button>
  <button type="button" data-act="del" data-id="${id}" aria-label="Delete ${id}">Delete</button></div>${histBody}
</article></li>`;
}

/** True when at least one instrument has a value in `key` (the tracker hides the Owner column when none has one). */
export function anyHas(items, key) {
  return Array.isArray(items) && items.some((i) => i && String(i[key] ?? '').trim() !== '');
}
