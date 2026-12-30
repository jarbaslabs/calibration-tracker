// Page wiring for the sticker generator. All user text is escaped inside labelHTML before it reaches the DOM.
import { todayISO } from '../calib.js';
import { SIZES, dueFrom, resolveColor, parseBatch, labelHTML } from './sticker.js';

const $ = (s) => document.querySelector(s);
const form = $('#form');
const f = form.elements;
const preview = $('#preview'), sheet = $('#sheet'), count = $('#count'), errorsEl = $('#errors');
const PREVIEW_MAX = 12;

for (const [k, s] of Object.entries(SIZES)) f.size.add(new Option(s.name, k));
const pageRule = document.createElement('style');
document.head.append(pageRule);

const today = todayISO();
f.last.value = today;
let dueEdited = false;

function recomputeDue() {
  if (dueEdited) return;
  f.due.value = dueFrom(f.last.value, f.interval.value) || '';
}

function mode() { return form.querySelector('input[name=mode]:checked').value; }

function collect() {
  const opts = { variant: f.variant.value, size: f.size.value, fmt: f.fmt.value };
  if (mode() === 'single') {
    const label = { id: f.id.value.trim(), last: f.last.value || null, due: f.due.value || null, by: f.by.value.trim(), note: f.note.value.trim() };
    const n = Math.max(1, Math.min(300, parseInt(f.copies.value, 10) || 1));
    return { labels: Array.from({ length: n }, () => label), errors: [], opts };
  }
  const r = parseBatch($('#csv').value, { dateOrder: f.order.value });
  return { labels: r.labels, errors: r.errors, opts };
}

function render() {
  const { labels, errors, opts } = collect();
  const size = SIZES[opts.size];
  const html = labels.map((l) => labelHTML(l, { ...opts, color: resolveColor(f.color.value, l.due, today, opts.variant) }));
  for (const el of [preview, sheet]) {
    el.style.setProperty('--w', size.w);
    el.style.setProperty('--h', size.h);
    el.style.setProperty('--gap', size.gap);
  }
  pageRule.textContent = `@page { size: ${size.page}; margin: ${size.margin}; }`;
  preview.innerHTML = html.slice(0, PREVIEW_MAX).join('') || '<p class="small">Paste a list to see the labels.</p>';
  sheet.innerHTML = html.join('');
  count.textContent = labels.length
    ? `${labels.length} label${labels.length > 1 ? 's' : ''}${labels.length > PREVIEW_MAX ? ` (preview shows ${PREVIEW_MAX})` : ''}`
    : '';
  errorsEl.replaceChildren(...errors.map((e) => Object.assign(document.createElement('li'), { textContent: e })));
  $('#print').disabled = labels.length === 0;
}

form.addEventListener('input', (ev) => {
  const n = ev.target.name;
  if (n === 'due') dueEdited = !!f.due.value;
  if (n === 'last' || n === 'interval') { dueEdited = false; recomputeDue(); }
  if (n === 'mode') {
    $('#single').hidden = mode() !== 'single';
    $('#batch').hidden = mode() !== 'batch';
  }
  render();
});
form.addEventListener('submit', (ev) => ev.preventDefault());
$('#sample').addEventListener('click', () => {
  $('#csv').value = 'ID,Last calibration,Interval,Calibrated by\nCAL-001,2026-01-15,12,QA Lab\nCAL-002,2026-06-30,6 months,Acme Metrology\nTW-07,2026-11-02,90 days,QA Lab\nMIC-12,2025-11-20,12,QA Lab';
  render();
});
$('#print').addEventListener('click', () => { render(); window.print(); });

recomputeDue();
render();
