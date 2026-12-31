import { STORAGE_KEY, groups, parseState, serializeState, toggle, progress, toMarkdown, toText } from './checklist.js';

const $ = (s) => document.querySelector(s);
let state = {};
try { state = parseState(localStorage.getItem(STORAGE_KEY)); } catch { state = {}; }

function save() { try { localStorage.setItem(STORAGE_KEY, serializeState(state)); } catch { /* private mode */ } }

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function render() {
  const box = $('#checklist');
  box.innerHTML = groups().map((g) => `
    <fieldset class="grp"><legend>${esc(g.name)}</legend>
    ${g.items.map((it) => `
      <div class="item">
        <input type="checkbox" id="c-${it.id}" data-id="${it.id}"${state[it.id] ? ' checked' : ''}>
        <label for="c-${it.id}">${esc(it.text)}</label>
        <p class="small ev">Evidence: ${esc(it.evidence)}. <a href="${it.tool.href}">${esc(it.tool.label)}</a></p>
      </div>`).join('')}
    </fieldset>`).join('');
  update();
}

function update() {
  const p = progress(state);
  $('#prog').value = p.done; $('#prog').max = p.total;
  $('#prog-text').textContent = `${p.done} of ${p.total} done (${p.percent}%)`;
}

function today() { return new Date().toISOString().slice(0, 10); }

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('#checklist').addEventListener('change', (e) => {
  const id = e.target.dataset && e.target.dataset.id;
  if (!id) return;
  state = toggle(state, id); save(); update();
});
$('#btn-print').addEventListener('click', () => window.print());
$('#btn-md').addEventListener('click', () => download(`iso-9001-7-1-5-checklist-${today()}.md`, toMarkdown(state, today()), 'text/markdown'));
$('#btn-txt').addEventListener('click', () => download(`iso-9001-7-1-5-checklist-${today()}.txt`, toText(state, today()), 'text/plain'));
$('#btn-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(toMarkdown(state, today())); $('#msg').textContent = 'Copied as Markdown.'; }
  catch { $('#msg').textContent = 'Could not copy. Use Download instead.'; }
});
$('#btn-reset').addEventListener('click', () => {
  if (!confirm('Clear all ticks?')) return;
  state = {}; save(); render(); $('#msg').textContent = 'Cleared.';
});
render();
