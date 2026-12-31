// Design 31/12 (client report 09:00): dense tracker table fits 1280-1366, Owner hidden when empty, paste reads by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anyHas } from '../site/cards.js';

const read = (f) => readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8');

test('anyHas: Owner column shows only when some instrument has an owner', () => {
  assert.equal(anyHas([{ owner: '' }, { owner: '  ' }, {}], 'owner'), false);
  assert.equal(anyHas([{ owner: '' }, { owner: 'QA' }], 'owner'), true);
  assert.equal(anyHas([], 'owner'), false);
  assert.equal(anyHas(null, 'owner'), false);
  assert.equal(anyHas([null, { owner: 0 }], 'owner'), true);
});

test('tracker table: dates nowrap, Owner toggled, one visible row action plus a More menu with labels', () => {
  const js = read('app.js'); const css = read('style.css'); const html = read('index.html');
  assert.match(html, /<table class="tracker">/);
  assert.match(html, /<th scope="col" class="c-owner">Owner<\/th>/);
  assert.match(js, /classList\.toggle\('no-owner', !anyHas\(list, 'owner'\)\)/);
  assert.match(js, /<td class="nw">\$\{esc\(i\.last/);
  assert.match(js, /<td class="nw">\$\{esc\(due/);
  assert.match(js, /<summary aria-label="More actions for \$\{esc\(i\.id\)\}">More<\/summary>/);
  for (const a of ['hist', 'sticker', 'edit', 'del']) assert.match(js, new RegExp(`class="menu">[\\s\\S]*data-act="${a}"`));
  assert.match(js, /e\.key === 'Escape'/);
  assert.match(css, /\.nw \{ white-space: nowrap; \}/);
  assert.match(css, /\.no-owner \.c-owner \{ display: none; \}/);
});

test('import: paste reads without the button (paste + debounced input), Import button sticky', () => {
  const js = read('app.js'); const css = read('style.css'); const html = read('index.html');
  assert.match(js, /\$\('#paste'\)\.addEventListener\('paste', \(\) => autoRead\(/);
  assert.match(js, /\$\('#paste'\)\.addEventListener\('input', \(e\) => \{ if \(\/\^insertFrom\(Paste\|Drop\)/); // typing does not auto-read (cetico 08:47)
  assert.match(js, /parseCSV\(text\)\.length < 2\) return/);
  assert.match(html, /id="paste-go"/); // the button stays as a fallback
  assert.match(html, /<p class="map-actions"><button type="button" id="import-go" class="primary">Import<\/button>/);
  assert.match(css, /\.map-actions \{ position: sticky; bottom: 0;/);
});
