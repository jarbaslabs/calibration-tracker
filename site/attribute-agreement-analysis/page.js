// Page wiring for the attribute agreement analysis calculator. Everything runs in the browser; nothing is stored or sent.
import { parseStudy, analyze, resultsCSV, EXAMPLE, f3, fp, f1 } from './attr.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
let last = null;

function table(headers, rows, caption) {
  const t = el('table', null, 'grr');
  if (caption) t.append(el('caption', caption, 'sr'));
  const tr = el('tr'); for (const h of headers) tr.append(el('th', h)); const th = el('thead'); th.append(tr); t.append(th);
  const tb = el('tbody');
  for (const r of rows) {
    const row = el('tr');
    r.forEach((c, i) => { const td = el('td', c === '' ? '–' : String(c)); if (i > 0) td.dataset.label = headers[i]; row.append(td); });
    tb.append(row);
  }
  t.append(tb);
  const w = el('div', null, 'table-wrap'); w.append(t); return w;
}
const pctCell = (r) => `${f1(r.pct)}%`;
const ciCell = (r) => `${f1(r.lo)} – ${f1(r.hi)}%`;
const AG = ['Appraiser', '# Inspected', '# Matched', 'Percent', '95% CI', 'Kappa', 'SE', 'Z', 'P (vs > 0)'];
const agRow = (name, r) => [name, r.inspected, r.matched, pctCell(r), ciCell(r), f3(r.kappa.kappa), f3(r.kappa.se), f3(r.kappa.z), fp(r.kappa.p)];

function perCategory(title, list) {
  const det = el('details'); det.append(el('summary', title));
  const rows = [];
  for (const [name, kap] of list) for (const c of kap.per) rows.push([name, c.category, f3(c.kappa), f3(c.se), f3(c.z), fp(c.p)]);
  det.append(table(['Appraiser', 'Rating', 'Kappa', 'SE', 'Z', 'P (vs > 0)'], rows, title));
  return det;
}

function reveal(target) {
  const out = $('out');
  if (out.getBoundingClientRect().top > innerHeight * 0.6) out.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  target.tabIndex = -1; target.focus({ preventScroll: true });
}

function render(res, { quiet = false } = {}) {
  const out = $('out'); out.replaceChildren();
  $('csv').hidden = !res.ok; last = res.ok ? res : null;
  if (!res.ok) { const e = el('p', res.error, 'err'); out.append(e); $('msg').textContent = res.error; if (!quiet) reveal(e); return; }
  const v = el('div', null, 'verdict ' + res.verdict.level);
  const big = el('p', null, 'big'); big.append(el('strong', res.verdict.label), ` (guideline, AIAG MSA 4th ed.)`);
  v.append(big); for (const l of res.verdict.lines) v.append(el('p', l));
  v.append(el('p', 'Kappa above 0.75 good, 0.40-0.75 marginal, below 0.40 poor. With a pass/fail standard: effectiveness of 90% or more, miss rate of 2% or less and false alarm rate of 5% or less are acceptable. Your customer or procedure decides.', 'small'));
  out.append(v);
  $('msg').textContent = `${res.verdict.label}. ${res.study.note}`;
  out.append(el('p', res.study.note, 'small'));
  if (res.within) {
    out.append(el('h3', 'Within appraiser'));
    out.append(table(AG, res.within.map((r) => agRow(r.appraiser, r)), 'Within appraiser'));
  } else out.append(el('p', 'Within appraiser needs 2 or more trials per appraiser.', 'note'));
  if (res.vsStd) {
    out.append(el('h3', 'Each appraiser vs standard'));
    out.append(table(AG, res.vsStd.map((r) => agRow(r.appraiser, r)), 'Each appraiser vs standard'));
  }
  if (res.disagreement) {
    const d = res.disagreement;
    out.append(el('h3', 'Effectiveness, miss rate and false alarm rate'));
    out.append(table(['Appraiser', 'Effectiveness', `Miss rate (${d.badLabel} rated ${d.goodLabel})`, `False alarm (${d.goodLabel} rated ${d.badLabel})`, '# Mixed'],
      d.rows.map((r) => [r.appraiser, `${f1(r.effectiveness)}%`, r.miss == null ? '-' : `${f1(r.miss)}% (${r.missN})`, r.falseAlarm == null ? '-' : `${f1(r.falseAlarm)}% (${r.falseAlarmN})`, `${r.mixed} (${f1(r.mixedPct)}%)`]), 'Effectiveness'));
    out.append(el('p', `Counted per rating: ${d.nBad} part(s) are ${d.badLabel} and ${d.nGood} are ${d.goodLabel} in the standard. Mixed = parts where the appraiser's trials disagree.`, 'small'));
  }
  if (res.between) {
    out.append(el('h3', 'Between appraisers'));
    out.append(table(AG, [agRow('All appraisers', res.between)], 'Between appraisers'));
  }
  if (res.allVsStd) {
    out.append(el('h3', 'All appraisers vs standard'));
    out.append(table(AG, [agRow('All appraisers', res.allVsStd)], 'All appraisers vs standard'));
  }
  if (res.cohenBetween) out.append(el('p', `Cohen's kappa between the 2 appraisers: ${f3(res.cohenBetween.kappa)} (SE ${f3(res.cohenBetween.se)}, z ${f3(res.cohenBetween.z)}, p ${fp(res.cohenBetween.p)}).`));
  const list = [...(res.within ?? []).map((r) => [`${r.appraiser} (within)`, r.kappa]), ...(res.vsStd ?? []).map((r) => [`${r.appraiser} (vs standard)`, r.kappa])];
  if (res.between) list.push(['Between appraisers', res.between.kappa]);
  if (res.allVsStd) list.push(['All vs standard', res.allVsStd.kappa]);
  out.append(perCategory("Fleiss' kappa by rating", list));
  if (!quiet) reveal(v);
}

function run(quiet) {
  const s = parseStudy($('data').value);
  if (!s.ok) return render(s, { quiet });
  const binStd = s.standard && s.categories.length === 2;
  const sel = $('bad'); $('badwrap').hidden = !binStd;
  const key = s.categories.join('\u0000');
  let bad;
  if (binStd) {
    if (sel.dataset.key !== key) { sel.replaceChildren(...s.categories.map((c, i) => { const o = el('option', c); o.value = String(i); return o; })); sel.dataset.key = key; sel.dataset.auto = '1'; }
    if (sel.dataset.auto !== '1') bad = Number(sel.value);
  }
  const res = analyze(s, { bad });
  if (binStd && sel.dataset.auto === '1' && res.disagreement) sel.value = String(res.disagreement.bad);
  render(res, { quiet });
}

$('calc').addEventListener('submit', (e) => { e.preventDefault(); run(); });
$('bad').addEventListener('change', () => { $('bad').dataset.auto = '0'; run(true); });
$('data').addEventListener('paste', () => setTimeout(() => run(), 0));
$('ex').addEventListener('click', () => { $('data').value = EXAMPLE; run(); });
$('csv').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob(['﻿' + resultsCSV(last, ',')], { type: 'text/csv;charset=utf-8' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'attribute-agreement-analysis.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
