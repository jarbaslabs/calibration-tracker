// Agent door: open the tracker with a list already filled in, from a link like
//   https://jarbaslabs.dev/calibration/#import=<CSV as base64url, UTF-8>
// The fragment never reaches a server. Pure functions, no DOM: used by app.js and node:test.
// The decoded CSV goes through the SAME path as pasted text (parseCSV -> mapping preview -> importRows on click),
// so it gets the same formula, clip and escape protections, and nothing is saved until the user clicks Import.

/** Most CSV text we accept from a link, after decoding (200 KB). */
export const MAX_IMPORT_BYTES = 200 * 1024;
// base64 is 4 chars per 3 bytes; a little slack for padding. Checked before decoding so a huge link costs nothing.
const MAX_ENCODED = Math.ceil(MAX_IMPORT_BYTES / 3) * 4 + 4;
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** UTF-8 text -> base64url (no padding). What an agent does to build the link. */
export function encodeImport(csv) {
  const bytes = new TextEncoder().encode(String(csv ?? ''));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The full link for a CSV. */
export const importLink = (csv, base = 'https://jarbaslabs.dev/calibration/') => `${base}#import=${encodeImport(csv)}`;

/** The raw value of import= in a location.hash ("#import=..." or "#a=1&import=..."), or null if absent. */
export function importParam(hash) {
  const h = String(hash ?? '').replace(/^#/, '');
  if (!h) return null;
  const part = h.split('&').find((p) => p.startsWith('import='));
  return part === undefined ? null : part.slice('import='.length);
}

/**
 * Decode the import= value of a URL fragment.
 * Returns null when there is no import= in the hash, {csv} on success, or {error} with a plain-English message.
 * Accepts base64url (preferred) or, when the value is not pure base64url, percent-encoded plain CSV.
 */
export function decodeImportHash(hash) {
  const raw = importParam(hash);
  if (raw === null) return null;
  if (!raw) return { error: 'The link has #import= but no data after it.' };
  if (raw.length > MAX_ENCODED * 3) return { error: tooBig() };
  let bytes;
  if (B64URL.test(raw)) {
    if (raw.length > MAX_ENCODED) return { error: tooBig() };
    const body = raw.replace(/=+$/, '');
    if (body.length % 4 === 1) return { error: bad() };
    let bin;
    try { bin = atob(body.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (body.length % 4)) % 4)); } catch { return { error: bad() }; }
    bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } else {
    // Plain CSV, percent-encoded (e.g. encodeURIComponent). Anything a base64 decoder rejects ends up here.
    let text;
    try { text = decodeURIComponent(raw); } catch { return { error: bad() }; }
    bytes = new TextEncoder().encode(text);
  }
  if (bytes.length > MAX_IMPORT_BYTES) return { error: tooBig() };
  let csv;
  try { csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return { error: bad() }; }
  csv = csv.replace(/^﻿/, '');
  if (!csv.trim()) return { error: 'The link has #import= but the list in it is empty.' };
  return { csv };
}

const bad = () => 'Could not read the list in this link: #import= must be CSV text encoded as base64url (UTF-8). Nothing was imported.';
const tooBig = () => `The list in this link is too big (over ${MAX_IMPORT_BYTES / 1024} KB). Save it as a CSV file and use Choose file instead. Nothing was imported.`;

/** The URL with the import= part removed from the fragment (other fragment parts kept). */
export function stripImport(href) {
  const i = String(href).indexOf('#');
  if (i < 0) return String(href);
  const rest = String(href).slice(i + 1).split('&').filter((p) => !p.startsWith('import=')).join('&');
  return String(href).slice(0, i) + (rest ? `#${rest}` : '');
}
