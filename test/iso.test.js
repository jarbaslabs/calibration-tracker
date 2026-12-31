import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { ITEMS, groups, parseState, serializeState, toggle, progress, toMarkdown, toText } from '../site/iso-9001-7-1-5/checklist.js';

const dir = new URL('../site/iso-9001-7-1-5/', import.meta.url);
const html = readFileSync(new URL('index.html', dir), 'utf8');
const TOOLS = ['../', '../sticker-generator/', '../due-date-calculator/', '../log-template/'];

test('items cover what auditors ask and point at a real tool', () => {
  const ids = ITEMS.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, 'unique ids');
  for (const need of ['list', 'label', 'interval', 'traceable', 'nostandard', 'protect', 'oot', 'impact', 'action', 'records'])
    assert.ok(ids.includes(need), need);
  for (const it of ITEMS) {
    assert.ok(TOOLS.includes(it.tool.href), it.id + ' ' + it.tool.href);
    assert.ok(existsSync(new URL(it.tool.href + 'index.html', dir)), it.tool.href);
    assert.ok(it.text.length > 20 && it.evidence && it.tool.label);
  }
  assert.equal(ITEMS.find((i) => i.id === 'label').tool.href, '../sticker-generator/');
  assert.equal(ITEMS.find((i) => i.id === 'interval').tool.href, '../due-date-calculator/');
  assert.equal(ITEMS.find((i) => i.id === 'records').tool.href, '../log-template/');
  assert.equal(groups().flatMap((g) => g.items).length, ITEMS.length);
});

test('toggle, progress and saved state round-trip', () => {
  let s = {};
  assert.deepEqual(progress(s), { done: 0, total: ITEMS.length, percent: 0 });
  s = toggle(s, 'label'); s = toggle(s, 'interval');
  assert.equal(progress(s).done, 2);
  s = toggle(s, 'label');
  assert.deepEqual(s, { interval: true });
  assert.deepEqual(toggle(s, 'nope'), s);
  const back = parseState(serializeState(s));
  assert.deepEqual(back, { interval: true });
  for (const bad of [null, '', '{', '[]', '"x"', '{"interval":"yes","evil":true}']) assert.deepEqual(parseState(bad), {}, String(bad));
  let all = {}; for (const it of ITEMS) all = toggle(all, it.id);
  assert.equal(progress(all).percent, 100);
});

test('markdown and text exports', () => {
  const s = toggle({}, 'traceable');
  const md = toMarkdown(s, '2026-12-31');
  assert.ok(md.startsWith('# ISO 9001 7.1.5 calibration checklist (2026-12-31)'));
  assert.ok(md.includes(`Progress: 1/${ITEMS.length}`));
  assert.equal((md.match(/^- \[x\]/gm) || []).length, 1);
  assert.equal((md.match(/^- \[ \]/gm) || []).length, ITEMS.length - 1);
  assert.ok(md.includes('](https://jarbaslabs.dev/calibration/sticker-generator/)'));
  assert.ok(md.includes('](https://jarbaslabs.dev/calibration/)'));
  assert.ok(md.includes('not certification advice'));
  const txt = toText(s);
  assert.equal((txt.match(/^\[X\]/gm) || []).length, 1);
  assert.ok(txt.includes('OUT OF TOLERANCE'));
});

test('page: keyword title/H1, canonical, valid FAQ schema, links, analytics', () => {
  assert.match(html, /<title>ISO 9001 Clause 7\.1\.5 Calibration Requirements: Checklist \| Jarbas Labs<\/title>/);
  assert.match(html, /<h1>ISO 9001 7\.1\.5 calibration checklist<\/h1>/);
  assert.ok(html.includes('<link rel="canonical" href="https://jarbaslabs.dev/calibration/iso-9001-7-1-5/">'));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const faq = ld['@graph'].find((x) => x['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 5 && faq.mainEntity.length <= 7);
  assert.equal((html.match(/<details>/g) || []).length, faq.mainEntity.length);
  for (const q of faq.mainEntity) {
    assert.equal(q['@type'], 'Question');
    assert.ok(html.includes(`<summary>${q.name}</summary>`), q.name);
  }
  assert.ok(ld['@graph'].some((x) => x['@type'] === 'WebApplication'));
  for (const href of TOOLS.concat('../excel-due-date-formula/')) assert.ok(html.includes(`href="${href}"`), href);
  assert.ok(html.includes('src="page.js"'));
  assert.ok(html.includes('cloudflareinsights'));
  assert.match(html, /not certification advice/i);
  assert.ok(html.includes(`max="${ITEMS.length}"`) && html.includes(`0 of ${ITEMS.length} done`));
});

test('linked from the other pages and in the sitemap', () => {
  for (const p of ['../site/index.html', '../site/due-date-calculator/index.html', '../site/sticker-generator/index.html', '../site/excel-due-date-formula/index.html', '../site/log-template/index.html'])
    assert.ok(/href="(\.\.\/)?iso-9001-7-1-5\/"/.test(readFileSync(new URL(p, import.meta.url), 'utf8')), p);
  assert.ok(readFileSync(new URL('../site/sitemap-entry.xml', import.meta.url), 'utf8').includes('https://jarbaslabs.dev/calibration/iso-9001-7-1-5/'));
});

test('no leaks: local paths or e-mail addresses', () => {
  for (const f of ['index.html', 'checklist.js', 'page.js']) {
    const s = readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(s, /\/Users\/|\/home\/[a-z]/, f);
    assert.doesNotMatch(s, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/, f);
  }
});
