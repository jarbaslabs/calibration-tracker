// Page wiring for the calibration interval calculator. Nothing leaves the browser; the tracker is read only.
import { parseHistory, suggestInterval, trackerRows, rowsToCSV, intervalLabel, CHANGE_TEXT } from './interval.js';

const KEY = 'jl-calibration-v1'; // the tracker's localStorage key (read, never written)
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };

function options() {
  return {
    streak: $('streak').value, increase: $('inc').value, decrease: $('dec').value,
    floor: { n: $('floor-n').value, unit: $('floor-u').value }, ceiling: { n: $('ceil-n').value, unit: $('ceil-u').value },
  };
}

function calc() {
  const out = $('result');
  const hist = parseHistory($('hist').value);
  const res = suggestInterval({ n: $('n').value.trim(), unit: $('unit').value }, hist.results, options());
  out.replaceChildren();
  out.className = 'result ch-' + res.change;
  if (res.suggested) {
    const p = el('p', null, 'big');
    p.append('Suggested interval: ', el('strong', intervalLabel(res.suggested)), ' ', el('span', CHANGE_TEXT[res.change], 'badge'));
    out.append(p);
  }
  const ol = el('ol');
  for (const r of res.reasons) ol.append(el('li', r));
  out.append(ol);
  if (hist.unread.length) {
    const shown = hist.unread.slice(0, 10).join(', ') + (hist.unread.length > 10 ? ', ...' : '');
    out.append(el('p', `Could not read a result on line ${shown}. Those lines were left out.`, 'small'));
  }
  if (hist.truncated) out.append(el('p', 'Only the first 1000 lines (50,000 characters) were read.', 'small'));
}

let rows = [];
function tracker() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { raw = null; }
  const { rows: r, error } = trackerRows(raw, options());
  rows = r;
  const wrap = $('trk-table');
  wrap.replaceChildren();
  $('trk-csv').hidden = !rows.length;
  if (!rows.length) {
    $('trk-msg').textContent = error === 'unreadable'
      ? 'The tracker data in this browser could not be read. Open the tracker and export a CSV.'
      : 'No instruments found in the tracker in this browser. Import your list in the tracker first.';
    return;
  }
  const withData = rows.filter((x) => x.results.length).length;
  $('trk-msg').textContent = `${rows.length} instrument${rows.length === 1 ? '' : 's'}, ${withData} with As found results.`;
  const t = el('table');
  const cap = el('caption', 'Suggested calibration intervals (current → suggested)', 'sr');
  const thead = el('thead'); const hr = el('tr');
  for (const h of ['ID', 'Description', 'Current', 'Suggested', 'Change', 'As found (in / out)', 'Why']) { const th = el('th', h); th.scope = 'col'; hr.append(th); }
  thead.append(hr);
  const tb = el('tbody');
  // Phone (<= 600 px): a separate list of cards (style.css shows it and hides the table), like the tracker's
  // cards.js, so the table keeps its semantics. Built with createElement/textContent only.
  const ul = el('ul', null, 'cards'); ul.setAttribute('aria-label', 'Suggested intervals by instrument');
  rows.forEach((r, k) => {
    const ins = r.results.filter((x) => x === 'in').length;
    const li = el('li', null, 'c ch-' + r.change);
    const art = el('article'); art.setAttribute('aria-labelledby', 'iv-c-' + k);
    const head = el('div', null, 'c-head');
    const h3 = el('h3'); h3.id = 'iv-c-' + k;
    h3.append(el('span', r.id, 'c-id'));
    if (r.description) h3.append(' ', el('span', r.description, 'c-desc'));
    head.append(h3, el('span', CHANGE_TEXT[r.change], 'badge'));
    const dl = el('dl', null, 'c-facts');
    for (const [k2, v] of [['Current', intervalLabel(r.current) || 'Not set'], ['Suggested', intervalLabel(r.suggested) || 'None'],
      ['As found (in / out)', r.results.length ? `${ins} / ${r.results.length - ins}` : 'none']]) {
      const d = el('div'); d.append(el('dt', k2), el('dd', v)); dl.append(d);
    }
    art.append(head, dl, el('p', r.reasons.slice(1, -1).join(' '), 'c-why'));
    li.append(art);
    ul.append(li);
  });
  for (const r of rows) {
    const tr = el('tr', null, 'ch-' + r.change);
    const th = el('th', r.id); th.scope = 'row'; tr.append(th);
    const ins = r.results.filter((x) => x === 'in').length;
    const ch = el('td'); ch.append(el('span', CHANGE_TEXT[r.change], 'badge'));
    tr.append(el('td', r.description), el('td', intervalLabel(r.current)), el('td', intervalLabel(r.suggested)), ch,
      el('td', r.results.length ? `${ins} / ${r.results.length - ins}` : 'none'), el('td', r.reasons.slice(1, -1).join(' ')));
    tb.append(tr);
  }
  t.append(cap, thead, tb);
  wrap.append(t, ul);
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('calc').addEventListener('input', () => { calc(); if (rows.length) tracker(); });
$('calc').addEventListener('submit', (e) => { e.preventDefault(); calc(); });
$('trk-go').addEventListener('click', tracker);
$('trk-csv').addEventListener('click', () => { if (rows.length) download('calibration-interval-suggestions.csv', rowsToCSV(rows), 'text/csv'); });
calc();
