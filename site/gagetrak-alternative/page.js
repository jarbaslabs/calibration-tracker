// Page wiring for /calibration/gagetrak-alternative/. Everything stays in this browser.
// DOM is built with textContent only (no innerHTML with data); CSP allows no inline handlers.
import { convertExport, convertRows, trackerCSV, EXAMPLE, readXlsx, unsupportedFileMessage, FileError, LIMITS } from './gagetrak.js';
import { mergeById, todayISO, nextDue, statusOf } from '../calib.js';

const KEY = 'jl-calibration-v1';
const $ = (id) => document.getElementById(id);
const LABEL = { id: 'Gage ID', serial: 'Serial (used if no ID)', description: 'Description', location: 'Location', owner: 'Responsible', last: 'Calibration date', interval: 'Frequency', unit: 'Frequency units', nextDue: 'Next due date', asFound: 'As found', asLeft: 'As left', result: 'Result', cert: 'Certificate no.', by: 'Calibrated by' };
const STATUS = { failed: 'Failed - do not use', overdue: 'Overdue', due30: 'Due within 30 days', due60: 'Due within 60 days', due90: 'Due within 90 days', ok: 'OK', unknown: 'Missing data' };
let result = null;
let fileRows = null; // rows read from an .xlsx; cleared when the box is edited
let fileInfo = { date1904: false, notes: [], name: '' };

const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text != null) e.textContent = text; for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const say = (text) => { $('msg').replaceChildren(el('p', text)); $('map').textContent = ''; $('out').replaceChildren(); $('actions').hidden = true; };

function run() {
  const order = $('order').value;
  if (fileRows) result = convertRows(fileRows, { dateOrder: order, date1904: fileInfo.date1904 });
  else {
    const text = $('src').value;
    if (!text.trim()) { say('Paste your export first, open a file, or click "Use example export".'); return; }
    result = convertExport(text, { dateOrder: order });
  }
  if (fileRows) result.notes.unshift(...fileInfo.notes);
  render();
}

function render() {
  const r = result, today = todayISO();
  const mapped = Object.entries(r.mapping).filter(([, i]) => i >= 0).map(([f, i]) => `${LABEL[f]} <- "${r.headers[i]}"`);
  $('map').textContent = mapped.length ? `Columns matched: ${mapped.join(', ')}.` : '';
  const msg = [el('strong', `${r.items.length} gage(s) converted${fileRows ? ` from ${fileInfo.name}` : ''}.`)];
  const lis = [...r.notes.map((n) => el('li', n)), ...r.errors.slice(0, 10).map((e) => el('li', `Line ${e.line}: ${e.reason}`))];
  if (lis.length) { const ul = el('ul'); ul.append(...lis); msg.push(ul); }
  if (r.errors.length > 10) msg.push(el('p', `${r.errors.length - 10} more problems not shown.`));
  $('msg').replaceChildren(...msg);
  const out = [];
  if (r.items.length) {
    const table = el('table'), thead = el('thead'), hr = el('tr'), tbody = el('tbody');
    for (const h of ['ID', 'Description', 'Last calibration', 'Calibrations', 'Interval', 'Next due', 'Status']) hr.append(el('th', h, { scope: 'col' }));
    thead.append(hr);
    for (const i of r.items.slice(0, 200)) {
      const tr = el('tr');
      tr.append(el('th', i.id, { scope: 'row' }), el('td', i.description), el('td', i.last || ''), el('td', String(i.history?.length || 0)),
        el('td', i.interval ? `${i.interval} ${i.unit}` : ''), el('td', nextDue(i) || ''), el('td', STATUS[statusOf(i, today)]));
      tbody.append(tr);
    }
    table.append(thead, tbody);
    out.push(table);
    if (r.items.length > 200) out.push(el('p', `Showing the first 200 of ${r.items.length} gages. All of them are converted.`, { class: 'small' }));
  }
  $('out').replaceChildren(...out);
  $('actions').hidden = !r.items.length;
}

async function openFile(f) {
  fileRows = null;
  if (f.size > LIMITS.fileBytes) { say(`This file is larger than ${LIMITS.fileBytes / 1048576} MB. Save only the gage sheet, or export a CSV.`); return; }
  const bytes = new Uint8Array(await f.arrayBuffer());
  const stop = unsupportedFileMessage(f.name, bytes);
  if (stop) { say(stop); return; }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    say(`Reading ${f.name}...`);
    try {
      const x = await readXlsx(bytes);
      fileRows = x.rows;
      fileInfo = { date1904: x.date1904, notes: x.notes, name: f.name };
      $('src').value = '';
      $('src').placeholder = `${f.name} (sheet "${x.sheet}") is open. Paste here instead to convert pasted cells.`;
      run();
    } catch (e) {
      say(e instanceof FileError ? e.message : 'Could not read this workbook. Save it from Excel as CSV UTF-8 and open that, or paste the cells.');
    }
    return;
  }
  $('src').value = new TextDecoder('utf-8').decode(bytes);
  run();
}

function download() {
  if (!result?.items.length) return;
  const blob = new Blob(['﻿' + trackerCSV(result.items, todayISO())], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'calibration-tracker-import.csv' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function open() {
  if (!result?.items.length) return;
  let list = [];
  try { list = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* nothing saved */ }
  if (!Array.isArray(list)) list = [];
  list = list.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
  if (list.length && !confirm(`The tracker in this browser already has ${list.length} instrument(s). Add these ${result.items.length} gage(s)? Same IDs are replaced; calibration history is kept.`)) return;
  try { localStorage.setItem(KEY, JSON.stringify(mergeById(list, result.items))); }
  catch { say('This browser blocked local storage. Download the CSV and import it in the tracker instead.'); return; }
  location.href = '../';
}

$('go').addEventListener('click', run);
$('example').addEventListener('click', () => { fileRows = null; $('src').value = EXAMPLE; run(); });
$('order').addEventListener('change', () => { if (fileRows || $('src').value.trim()) run(); });
$('src').addEventListener('input', () => { if (fileRows) { fileRows = null; $('src').placeholder = ''; } });
$('file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) openFile(f); });
$('csv').addEventListener('click', download);
$('open').addEventListener('click', open);
