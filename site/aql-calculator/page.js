// Page wiring for the AQL calculator. Everything runs in the browser; nothing is stored or sent.
// User data only reaches the DOM through textContent, never as markup.
import { compute, meaning, arrowNote, ocText, resultsCSV, fmtInt, fmtPct, fmtQ, DEFAULTS, AQLS } from './aql.js';
import { formulaSafe } from '../calib.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };

// AQL options come from the table module, so the list and the tables can never disagree.
for (const a of AQLS) { const o = el('option', a); o.value = a; $('aql').append(o); }
$('lot').value = String(DEFAULTS.lot); $('level').value = DEFAULTS.level; $('aql').value = DEFAULTS.aql; $('type').value = DEFAULTS.type;

let last = null;
const dl = (k, v) => { const w = el('div'); w.append(el('dt', k), el('dd', v)); return w; };

function render() {
  const r = compute({ lot: $('lot').value, level: $('level').value, aql: $('aql').value, type: $('type').value });
  const out = $('out');
  out.replaceChildren();
  last = r.ok ? r : null;
  $('csv').hidden = !r.ok;
  if (!r.ok) { const e = el('p', r.error, 'err'); e.setAttribute('role', 'alert'); e.id = 'lot-err'; out.append(e); $('lot').setAttribute('aria-invalid', 'true'); $('lot').setAttribute('aria-describedby', 'lot-err'); $('msg').textContent = ''; return; }
  $('lot').removeAttribute('aria-invalid'); $('lot').removeAttribute('aria-describedby');
  const box = el('div', null, 'verdict');
  const big = el('dl', null, 'plan');
  big.append(dl('Code letter', r.codeLetter), dl('Sample size', r.unverified ? '–' : fmtInt(r.full ? r.lot : r.n)),
    dl('Accept (Ac)', r.unverified ? '–' : String(r.ac)), dl('Reject (Re)', r.unverified ? '–' : String(r.re)));
  box.append(big, el('p', meaning(r)));
  out.append(box);
  const an = arrowNote(r); if (an) out.append(el('p', an, 'note'));
  if (r.oc) {
    out.append(el('h3', 'How well this plan protects you'));
    out.append(el('p', ocText(r), 'small'));
    const t = el('table', null, 'oc'), th = el('thead'), hr = el('tr');
    hr.append(el('th', r.model === 'poisson' ? 'Defects per 100 units' : '% defective'), el('th', 'Chance the lot is accepted'));
    th.append(hr); t.append(th);
    const tb = el('tbody');
    for (const o of r.oc.rows) { const tr = el('tr'); tr.append(el('td', fmtQ(o.q) + (o.q === Number(r.aql) ? ' (the AQL)' : '')), el('td', fmtPct(o.pa))); tb.append(tr); }
    t.append(tb);
    const w = el('div', null, 'table-wrap'); w.append(t); out.append(w);
    if (r.oc.q10 != null) out.append(el('p', `A lot at about ${fmtQ(r.oc.q10)} ${r.model === 'poisson' ? 'defects per 100 units' : '% defective'} is still accepted 10% of the time (the plan's LTPD at 10% consumer risk).`, 'small'));
  }
  out.append(el('p', `Table I: lot ${fmtInt(r.range[0])} to ${Number.isFinite(r.range[1]) ? fmtInt(r.range[1]) : 'over'}, level ${r.level}. Plan from the ${r.type} single sampling master table.`, 'small'));
  $('msg').textContent = r.unverified ? 'No plan shown for this combination.' : `Sample ${fmtInt(r.full ? r.lot : r.n)}, accept ${r.ac}, reject ${r.re}.`;
}

for (const id of ['level', 'aql', 'type']) $(id).addEventListener('change', render);
$('lot').addEventListener('input', render);
$('calc').addEventListener('submit', (e) => { e.preventDefault(); render(); });
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',', formulaSafe)], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'aql-sampling-plan.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
render();
