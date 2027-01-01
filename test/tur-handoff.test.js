import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHandoff, handoffMessage, analyze, fmt } from '../site/tur-calculator/tur.js';
import { turLink, analyze as uncAnalyze, EXAMPLE_ROWS, EXAMPLE_SETTINGS } from '../site/measurement-uncertainty-calculator/uncertainty.js';

test('uncertainty result links to TUR with U, k and units; TUR reads them back', () => {
  const r = uncAnalyze(EXAMPLE_ROWS, EXAMPLE_SETTINGS);
  assert.ok(r.ok);
  const link = turLink(r);
  assert.match(link, /^\.\.\/tur-calculator\/#U=[\d.e-]+&k=[\d.]+/);
  const h = parseHandoff(link.slice(link.indexOf('#')));
  assert.equal(Number(h.unc), r.reported);
  assert.equal(Number(h.k), Number(r.k.toFixed(4)));
  assert.equal(h.units, String(r.units || '').slice(0, 20));
  // the filled values compute in the TUR calculator
  const t = analyze({ tolMode: 'sym', nominal: '10', tol: String(r.reported * 5), uMode: 'U', unc: h.unc, k: h.k, target: '4', gbMethod: 'ilac', r: '1' });
  assert.ok(t.ok, t.error);
});

test('turLink falls back to the plain link without a usable result', () => {
  assert.equal(turLink(null), '../tur-calculator/');
  assert.equal(turLink({ reported: 0, k: 2 }), '../tur-calculator/');
  assert.equal(turLink({ reported: NaN, k: 2 }), '../tur-calculator/');
});

test('parseHandoff accepts plain positive decimals only', () => {
  assert.deepEqual(parseHandoff('#U=0.012&k=2.03'), { unc: '0.012', k: '2.03', units: '' });
  assert.deepEqual(parseHandoff('#U=1.2e-5&k=2&units=mm'), { unc: '1.2e-5', k: '2', units: 'mm' });
  assert.equal(parseHandoff('#U=1.2e-5&k=2&units=%C2%B5m').units, 'µm');
  for (const h of ['', '#', '#U=0.01', '#k=2', '#U=-1&k=2', '#U=0&k=2', '#U=abc&k=2', '#U=0.01&k=0', '#U=0.01&k=99',
    '#U==1%2B1&k=2', '#U=1,5&k=2', '#U=%20 1&k=2', '#U=Infinity&k=2', '#U=1e999&k=2', '#U=0x10&k=2', '#import=abc',
    '#U=' + '1'.repeat(300) + '&k=2', null, undefined, 5]) {
    assert.equal(parseHandoff(h), null, String(h).slice(0, 40));
  }
});

test('parseHandoff strips markup and control characters from units and caps them at 20', () => {
  assert.equal(parseHandoff('#U=1&k=2&units=' + encodeURIComponent('<img src=x onerror=alert(1)>')).units, 'img srcx onerroraler');
  assert.equal(parseHandoff('#U=1&k=2&units=' + encodeURIComponent('mm‮evil​"\'=')).units, 'mmevil');
  assert.ok(parseHandoff('#U=1&k=2&units=' + 'm'.repeat(100)).units.length <= 20);
});

test('TUR page wires the hand-off through input values and clears the hash', () => {
  const page = readFileSync(new URL('../site/tur-calculator/page.js', import.meta.url), 'utf8');
  assert.match(page, /parseHandoff\(location\.hash\)/);
  assert.match(page, /history\.replaceState/);
  assert.doesNotMatch(page, /innerHTML|insertAdjacentHTML|outerHTML/);
  const unc = readFileSync(new URL('../site/measurement-uncertainty-calculator/page.js', import.meta.url), 'utf8');
  assert.match(unc, /a\.href = turLink\(r\)/);
});

test('hand-off message shows k as the uncertainty page does and does not name the source', () => {
  const r = uncAnalyze(EXAMPLE_ROWS, EXAMPLE_SETTINGS);
  const link = turLink(r);
  const h = parseHandoff(link.slice(link.indexOf('#')));
  const m = handoffMessage(h);
  assert.ok(m.includes(`k = ${fmt(r.k, 4)} `), m); // same rounding as 'U = ... (k = fmt(k, 4))' on the uncertainty page
  assert.ok(m.includes(`U = ${fmt(r.reported)} `), m);
  assert.match(m, /from the link/);
  assert.doesNotMatch(m, /uncertainty calculator/);
  assert.equal(handoffMessage({ unc: '0.0011', k: '2.1097' }), 'U = 0.0011 and k = 2.11 filled in from the link. Enter the tolerance and press Calculate.');
});
