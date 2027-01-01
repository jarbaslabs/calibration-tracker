// Page wiring. All data stays in this browser (localStorage key below).
import {
  FIELDS, parseCSV, guessMapping, mappingComplete, detectDateOrder, importRows, mergeById, recordCalibration,
  nextDue, statusOf, summarize, daysBetween, todayISO, toCSV, toICS, parseInterval, intervalText,
  normalizeItem, latestRecord, historyCSV, stickerCSV, STICKER_HANDOFF_KEY, asFoundFailed, reviewNote, countPreview,
} from './calib.js';
import { cardHTML, anyHas } from './cards.js';
import { decodeImportHash, stripImport } from './agent.js';
import { readPickedFile, clipForMapping, LIMITS } from './xlsx-import.js';

const KEY = 'jl-calibration-v1';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LABEL = { failed: 'Failed - do not use', overdue: 'Overdue', due30: 'Due within 30 days', due60: 'Due in 31-60 days', due90: 'Due in 61-90 days', ok: 'OK', unknown: 'No date' };
const FIELD_LABEL = { id: 'ID / tag *', description: 'Description', location: 'Location', last: 'Last calibration date *', interval: 'Interval *', unit: 'Interval unit', owner: 'Owner',
  asFound: 'As found', asLeft: 'As left', cert: 'Certificate no.', by: 'Calibrated by' };

let list = load();
let filter = 'all';
let pending = null; // rows waiting for mapping
const openHist = new Set(); // instruments whose history is shown

function load() {
  let raw = [];
  try { raw = JSON.parse(localStorage.getItem(KEY)) || []; } catch { raw = []; }
  return Array.isArray(raw) ? raw.map(normalizeItem).filter(Boolean) : [];
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { say('Could not save in this browser. Export a CSV to keep your data.'); }
}
function say(msg) { $('#status-msg').textContent = msg; }

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- import ----------
function startImport(text) { startRows(parseCSV(text)); }

function startRows(all) {
  const { rows, clipped } = clipForMapping(all);
  if (rows.length < 2) { say('Nothing to import: we need a header row and at least one instrument.'); return; }
  pending = rows;
  const map = guessMapping(rows[0]);
  const box = $('#mapping-fields');
  box.innerHTML = FIELDS.map((f) => `<label>${FIELD_LABEL[f]}<select data-field="${f}">
    <option value="-1">(none)</option>${rows[0].map((h, i) => `<option value="${i}"${map[f] === i ? ' selected' : ''}>${esc(h || `Column ${i + 1}`)}</option>`).join('')}
  </select></label>`).join('');
  const order = detectDateOrder(rows.slice(1).map((r) => (map.last >= 0 ? r[map.last] : '')));
  $('#date-order').value = order === 'dmy' ? 'dmy' : 'mdy';
  $('#date-order-note').textContent = order === 'ambiguous'
    ? 'Your dates could be month/day or day/month. Pick the right one.'
    : order === 'iso' ? 'Dates look like YYYY-MM-DD.' : `Dates look like ${order === 'dmy' ? 'DD/MM/YYYY' : 'MM/DD/YYYY'}.`;
  $('#date-order-row').classList.toggle('attention', order === 'ambiguous');
  $('#mapping').hidden = false;
  $('#mapping-intro').textContent = (mappingComplete(map)
    ? `Found ${rows.length - 1} rows. Check the columns, then import.`
    : `Found ${rows.length - 1} rows. Some columns did not match: pick them below.`) + previewCounts(rows, map.id)
    + (clipped ? ` Only the first ${LIMITS.cols} columns were read.` : '');
  $('#mapping').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// "3 new, 2 already in your list": tells the user (and anyone who sent a link) that matching IDs are updated, never doubled or deleted.
function previewCounts(rows, idCol) {
  const { added, updated } = countPreview(list, rows, idCol);
  return updated ? ` ${added} new, ${updated} already in your list (matching IDs are updated; nothing is deleted).` : '';
}

function finishImport() {
  const map = {};
  document.querySelectorAll('#mapping-fields select').forEach((s) => { map[s.dataset.field] = +s.value; });
  if (!mappingComplete(map)) { $('#import-errors').innerHTML = '<li>Pick the ID, last calibration date and interval columns.</li>'; return; }
  const { items, errors } = importRows(pending, map, { dateOrder: $('#date-order').value, unitHint: $('#unit-hint').value });
  const before = new Set(list.map((i) => i.id));
  list = mergeById(list, items);
  const ids = new Set(items.map((i) => i.id));
  const added = [...ids].filter((id) => !before.has(id)).length;
  const dup = items.length - ids.size;
  save(); render();
  $('#import-errors').innerHTML = errors.slice(0, 20).map((e) => `<li>${e.note ? 'Note: ' : ''}Row ${e.line}: ${esc(e.reason)}</li>`).join('')
    + (errors.length > 20 ? `<li>and ${errors.length - 20} more</li>` : '');
  const updated = ids.size - added;
  // Duplicate IDs are merged, not lost: only rows that could not be read keep the panel open.
  const look = new Set(errors.filter((e) => !e.duplicate && !e.note).map((e) => e.line)).size;
  const notes = errors.filter((e) => e.note && !e.missing);
  const noIv = errors.filter((e) => e.missing);
  const kept = (notes.length ? `, ${notes.length} interval${notes.length > 1 ? 's' : ''} kept exact as days (row ${notes[0].line}: ${notes[0].reason.replace(/^interval /, '')})` : '')
    + (noIv.length ? `, ${noIv.length} without an interval (row ${noIv[0].line}): add it with Edit to get a due date` : '');
  if (!look) $('#mapping').hidden = true;
  pending = look ? pending : null;
  say(`Imported ${ids.size} instrument${ids.size === 1 ? "" : "s"} (${added} new${updated ? `, ${updated} updated` : ''})`
    + `${dup ? `, ${dup} duplicate ID${dup > 1 ? 's' : ''} merged` : ''}`
    + kept
    + `${look ? `, ${look} row${look > 1 ? "s" : ""} need${look > 1 ? "" : "s"} a look: fix those cells in your sheet and paste again (rows already here are updated, not doubled)` : ''}.`);
}

// ---------- table ----------
function render() {
  const today = todayISO();
  const s = summarize(list, today);
  document.querySelectorAll('[data-filter]').forEach((b) => {
    const f = b.dataset.filter;
    b.querySelector('.n').textContent = f === 'all' ? s.total : s[f];
    b.setAttribute('aria-pressed', String(f === filter));
  });
  const q = $('#search').value.trim().toLowerCase();
  const rows = list
    .map((i) => ({ i, due: nextDue(i), st: statusOf(i, today) }))
    .filter((r) => filter === 'all' || r.st === filter)
    .filter((r) => !q || [r.i.id, r.i.description, r.i.location, r.i.owner].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.st === 'failed') - (a.st === 'failed') || (a.due || '9999').localeCompare(b.due || '9999') || a.i.id.localeCompare(b.i.id));
  $('#empty').hidden = list.length > 0;
  $('#table-wrap').hidden = list.length === 0;
  shownRows = rows.map((r) => r.i);
  $('#table-wrap table').classList.toggle('no-owner', !anyHas(list, 'owner')); // empty column = wasted width at 1280-1366
  $('#rows').innerHTML = rows.map(({ i, due, st }) => {
    const hist = i.history || [];
    const isOpen = openHist.has(i.id);
    const left = due ? daysBetween(today, due) : null;
    const leftTxt = left === null ? '' : left < 0 ? `${-left} day${left === -1 ? '' : 's'} late` : left === 0 ? 'today' : `${left} day${left === 1 ? '' : 's'}`;
    return `<tr class="st-${st}">
      <th scope="row">${esc(i.id)}</th><td>${esc(i.description)}</td><td>${esc(i.location)}</td><td class="c-owner">${esc(i.owner)}</td>
      <td class="nw">${esc(i.last || '')}</td><td class="nw">${esc(intervalText(i.interval, i.unit))}</td>
      <td class="nw">${esc(due || '')}</td><td class="nw">${leftTxt}</td><td><span class="badge">${left === 0 && st !== 'failed' ? 'Due today' : LABEL[st]}</span></td>
      <td class="actions"><div class="row-acts"><button type="button" data-act="cal" data-id="${esc(i.id)}" aria-label="Record calibration for ${esc(i.id)}">Record calibration</button>
      <details class="more"${isOpen ? ' open' : ''}><summary aria-label="More actions for ${esc(i.id)}">More</summary><div class="menu">
      <button type="button" data-act="hist" data-id="${esc(i.id)}" aria-expanded="${isOpen}">History (${hist.length})</button>
      <button type="button" data-act="sticker" data-id="${esc(i.id)}" aria-label="Print sticker for ${esc(i.id)}">Print sticker</button>
      <button type="button" data-act="edit" data-id="${esc(i.id)}" aria-label="Edit ${esc(i.id)}">Edit</button>
      <button type="button" data-act="del" data-id="${esc(i.id)}" aria-label="Delete ${esc(i.id)}">Delete</button></div></details></div></td></tr>`
      + (isOpen ? historyRow(i) : '');
  }).join('');
  $('#cards').innerHTML = rows.map(({ i, due, st }, n) => cardHTML({ i, due, st, left: due ? daysBetween(today, due) : null }, openHist.has(i.id), n)).join('');
  $('#shown').textContent = `${rows.length} of ${list.length} shown`;
}

let shownRows = [];
function historyRow(i) {
  const h = [...(i.history || [])].reverse();
  const body = h.length
    ? `<table class="hist-table"><caption>Calibration history: ${esc(i.id)}</caption><thead><tr><th scope="col">Date</th><th scope="col">As found</th><th scope="col">As left</th><th scope="col">Certificate no.</th><th scope="col">Calibrated by</th></tr></thead><tbody>`
      + h.map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.asFound)}</td><td>${esc(r.asLeft)}</td><td>${esc(r.cert)}</td><td>${esc(r.by)}</td></tr>`).join('')
      + '</tbody></table>'
    : '<p class="small">No calibration recorded yet.</p>';
  return `<tr class="hist"><td colspan="10">${body}</td></tr>`;
}

/** Hand instruments to the sticker generator through localStorage (same origin), then open it. */
function printStickers(items) {
  const usable = items.filter((x) => x.last);
  if (!items.length) { say('No instruments shown: clear the search or filter first.'); return; }
  if (!usable.length) { say('No sticker to print: these instruments have no calibration date yet.'); return; }
  try { localStorage.setItem(STICKER_HANDOFF_KEY, JSON.stringify({ csv: stickerCSV(usable), at: Date.now() })); }
  catch { say('Could not pass the list to the sticker page. Export a CSV and paste it there.'); return; }
  location.href = 'sticker-generator/?from=tracker';
}

// ---------- edit / record ----------
let editing = null;
function openEdit(id) {
  editing = id;
  const i = list.find((x) => x.id === id) || { id: '', description: '', location: '', owner: '', last: todayISO(), interval: 12, unit: 'months' };
  const f = $('#edit-form');
  for (const k of ['id', 'description', 'location', 'owner', 'last', 'interval', 'unit']) f.elements[k].value = i[k] ?? '';
  $('#edit-title').textContent = id ? `Edit ${id}` : 'Add instrument';
  $('#edit-dialog').showModal();
}
function saveEdit(e) {
  e.preventDefault();
  const f = e.target.elements;
  const id = f.id.value.trim();
  const iv = parseInterval(f.interval.value, f.unit.value);
  if (!id || !iv) { $('#edit-error').textContent = 'ID and a positive interval (up to 100 years) are required.'; return; }
  if (id !== editing && list.some((x) => x.id === id)) { $('#edit-error').textContent = 'That ID is already in the list.'; return; }
  const old = list.find((x) => x.id === editing) || { history: [] };
  const item = { ...old, id, description: f.description.value.trim(), location: f.location.value.trim(), owner: f.owner.value.trim(),
    last: f.last.value || null, interval: iv.n, unit: iv.unit };
  const fixed = normalizeItem(item) || item; // adds a bare record for a new last date
  list = editing ? list.map((x) => (x.id === editing ? fixed : x)) : [...list, fixed];
  save(); render(); $('#edit-dialog').close(); $('#edit-error').textContent = '';
  say(`Saved ${id}.`);
}
let calId = null;
function openCal(id) {
  calId = id;
  $('#cal-title').textContent = `Record calibration: ${id}`;
  $('#cal-date').value = todayISO();
  const prev = latestRecord(list.find((x) => x.id === id) || {});
  const f = $('#cal-form').elements;
  for (const k of ['asFound', 'asLeft', 'cert']) f[k].value = '';
  f.by.value = prev.by || '';
  $('#cal-oot').hidden = true;
  $('#cal-dialog').showModal();
}
function saveCal(e) {
  e.preventDefault();
  const d = $('#cal-date').value;
  if (!d) return;
  const f = $('#cal-form').elements;
  const details = { asFound: f.asFound.value, asLeft: f.asLeft.value, cert: f.cert.value, by: f.by.value };
  const note = reviewNote(list.find((x) => x.id === calId) || { id: calId }, d, details.asFound);
  list = list.map((x) => (x.id === calId ? recordCalibration(x, d, details) : x));
  save(); render(); $('#cal-dialog').close();
  const i = list.find((x) => x.id === calId);
  say(`${calId} calibrated on ${d}. Next due ${nextDue(i) || 'not set'}.${note ? ` ${note}` : ''}`);
}

// ---------- events ----------
$('#file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';
  if (file.size > LIMITS.fileBytes) { say(`This file is larger than ${Math.round(LIMITS.fileBytes / 1048576)} MB. Save only the instrument sheet, or export a CSV.`); return; }
  const r = await readPickedFile(file.name, new Uint8Array(await file.arrayBuffer()));
  if (r.stop) { say(r.stop); return; }
  if (r.rows) { startRows(r.rows); if (r.notes.length) say(r.notes.join(' ')); return; }
  startImport(r.text);
});
$('#paste-go').addEventListener('click', () => startImport($('#paste').value));
// Read pasted or dropped rows as soon as they land; typing waits for the Read button (no jump to the mapping while
// someone types a list by hand, cetico 31/12 08:47).
let pasteTimer = 0; let lastRead = '';
function autoRead(delay) {
  clearTimeout(pasteTimer);
  pasteTimer = setTimeout(() => {
    const text = $('#paste').value;
    if (text === lastRead || parseCSV(text).length < 2) return; // quiet while there is no header + 1 row yet
    lastRead = text; startImport(text);
  }, delay);
}
$('#paste').addEventListener('paste', () => autoRead(50));
$('#paste').addEventListener('input', (e) => { if (/^insertFrom(Paste|Drop)/.test(e.inputType || '')) autoRead(50); });
$('#sample').addEventListener('click', async () => {
  const r = await fetch('calibration-log-template.csv');
  startImport(await r.text());
});
$('#import-go').addEventListener('click', finishImport);
$('#import-cancel').addEventListener('click', () => { $('#mapping').hidden = true; pending = null; });
$('#add').addEventListener('click', () => openEdit(null));
$('#edit-form').addEventListener('submit', saveEdit);
$('#edit-cancel').addEventListener('click', () => $('#edit-dialog').close());
$('#cal-form').addEventListener('submit', saveCal);
$('#cal-form').elements.asFound.addEventListener('input', (e) => { $('#cal-oot').hidden = !asFoundFailed(e.target.value); });
$('#cal-cancel').addEventListener('click', () => $('#cal-dialog').close());
$('#search').addEventListener('input', render);
document.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; render(); }));
$('#table-wrap').addEventListener('click', (e) => { // table rows and phone cards
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = b.dataset.id;
  const menu = b.closest('details.more'); if (menu && b.dataset.act !== 'hist') menu.open = false;
  if (b.dataset.act === 'cal') openCal(id);
  if (b.dataset.act === 'edit') openEdit(id);
  if (b.dataset.act === 'hist') { if (openHist.has(id)) openHist.delete(id); else openHist.add(id); render(); }
  if (b.dataset.act === 'sticker') printStickers(list.filter((x) => x.id === id));
  if (b.dataset.act === 'del' && confirm(`Delete ${id}?`)) { list = list.filter((x) => x.id !== id); save(); render(); say(`Deleted ${id}.`); }
});
$('#table-wrap').addEventListener('toggle', (e) => { // one More menu open at a time
  if (e.target.matches?.('details.more') && e.target.open) {
    document.querySelectorAll('#table-wrap details.more[open]').forEach((d) => { if (d !== e.target) d.open = false; });
  }
}, true);
$('#table-wrap').addEventListener('keydown', (e) => { // Esc closes a row's More menu and returns focus to it
  const d = e.key === 'Escape' && e.target.closest('details.more[open]');
  if (d) { d.open = false; d.querySelector('summary').focus(); }
});
$('#export-csv').addEventListener('click', () => download(`calibration-log-${todayISO()}.csv`, toCSV(list, todayISO()), 'text/csv;charset=utf-8'));
$('#export-history').addEventListener('click', () => download(`calibration-history-${todayISO()}.csv`, historyCSV(list), 'text/csv;charset=utf-8'));
$('#print-shown').addEventListener('click', () => printStickers(shownRows));
$('#export-ics').addEventListener('click', () => download('calibration-due-dates.ics', toICS(list), 'text/calendar;charset=utf-8'));
$('#clear').addEventListener('click', () => {
  if (confirm('Remove every instrument from this browser? Export a CSV first if you want a copy.')) { list = []; save(); render(); say('List cleared.'); }
});
window.addEventListener('storage', (e) => { if (e.key === KEY) { list = load(); render(); } });
render();

// ---------- agent door: #import=<base64url CSV> ----------
// Same path as paste: preview + mapping, nothing saved until the user clicks Import (merge, never delete).
function openFromLink() {
  const r = decodeImportHash(location.hash);
  if (r === null) return;
  // A second link while a preview is open (another tab or the opener changing our hash) must not swap the
  // preview under the user's cursor: keep the current one.
  if (pending && !$('#mapping').hidden) {
    try { history.replaceState(null, '', stripImport(location.href)); } catch { /* harmless */ }
    say('Another list link arrived while a preview is open. Import or cancel this one first, then open the link again.');
    return;
  }
  try { history.replaceState(null, '', stripImport(location.href)); } catch { /* old browser: harmless */ }
  if (r.error) { say(r.error); return; }
  pending = null;
  startImport(r.csv);
  if (pending) say('Opened a list from a link. Check the columns below, then click Import. Nothing is saved until you do, and your current instruments are kept.');
}
window.addEventListener('hashchange', openFromLink);
openFromLink();
