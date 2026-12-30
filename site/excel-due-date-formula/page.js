import { buildFormulas, exampleCSV } from './formula.js';

const $ = (id) => document.getElementById(id);
const form = $('gen');
const ids = ['last', 'interval', 'due', 'status', 'left', 'unitCol', 'row', 'unit', 'soon'];

function copy(text, btn) {
  const done = () => { const t = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = t; }, 1200); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => fallback(text, done));
  else fallback(text, done);
}
function fallback(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch { /* user can select the text */ }
  ta.remove();
}

function render() {
  const layout = Object.fromEntries(ids.map((k) => [k, $(k).value]));
  $('unitcol-wrap').hidden = layout.unit !== 'column';
  const f = buildFormulas(layout);
  const out = $('out');
  if (f.errors.length) { out.innerHTML = ''; $('gen-msg').textContent = f.errors.join(' '); return; }
  $('gen-msg').textContent = '';
  const items = [
    [`Due date, in ${f.cells.due} (format the cell as Date)`, f.due],
    [`Status, in ${f.cells.status}`, f.status],
    [`Days left, in ${f.cells.left} (format as Number; negative = days overdue)`, f.left],
    [`Conditional formatting, red fill: apply to ${f.cf.range}, rule "Use a formula"`, f.cf.overdue],
    [`Conditional formatting, amber fill: same range`, f.cf.soon],
  ];
  out.innerHTML = '';
  for (const [label, code] of items) {
    const div = document.createElement('div'); div.className = 'fx';
    const p = document.createElement('p'); p.className = 'fx-label'; p.textContent = label;
    const c = document.createElement('code'); c.textContent = code;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'copy'; b.textContent = 'Copy';
    b.setAttribute('aria-label', `Copy formula: ${label}`);
    div.append(p, c, b); out.appendChild(div);
  }
}

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button.copy');
  if (!b) return;
  const code = b.parentElement.querySelector('code');
  if (code) copy(code.textContent, b);
});

$('csv').addEventListener('click', () => {
  const blob = new Blob([exampleCSV(undefined, Number($('soon').value) || 30)], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'calibration-due-date-formulas.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

form.addEventListener('input', render);
form.addEventListener('submit', (e) => e.preventDefault());
render();
