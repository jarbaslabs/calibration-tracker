// Excel (.xlsx) import for the tracker on /calibration/. Reuses the dependency-free .xlsx reader of the GAGEtrak page
// (zip + DecompressionStream + linear XML scan, with size/row/column caps). Nothing leaves the browser.
import { readXlsx, unsupportedFileMessage, FileError, LIMITS } from './gagetrak-alternative/gagetrak.js';

export { FileError, LIMITS };

const filled = (r) => (r || []).filter((v) => String(v ?? '').trim() !== '').length;

/**
 * Rows ready for the column mapping: header first. Skips title/blank rows above the header (the first row with at
 * least 2 filled cells is the header) and drops empty rows.
 */
export function tableRows(rows) {
  const start = rows.findIndex((r) => filled(r) >= 2);
  if (start < 0) return [];
  return rows.slice(start).filter((r) => filled(r) > 0).map((r) => r.map((v) => String(v ?? '')));
}

/**
 * Bound what the mapping panel draws (seguranca 01/01 00:34): every field's <select> repeats every column, so a
 * hostile CSV/paste of ",,,,..." (millions of columns) or a 1 MB header cell froze the tab. Keeps the first
 * LIMITS.cols columns of every row and clips header cells to 200 characters (data cells are capped by importRows).
 */
export const HEADER_CHARS = 200;
export function clipForMapping(rows) {
  let clipped = false;
  const out = rows.map((r, i) => {
    if (r.length > LIMITS.cols) clipped = true;
    const row = r.length > LIMITS.cols ? r.slice(0, LIMITS.cols) : r;
    return i === 0 ? row.map((v) => String(v ?? '').slice(0, HEADER_CHARS)) : row;
  });
  return { rows: out, clipped };
}

/** True when the bytes are a zip (an .xlsx/.xlsm workbook). */
export const isZip = (bytes) => bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;

/**
 * Read a picked file. Returns {rows} (for .xlsx), {text} (CSV/TXT) or {stop: message} for files we cannot read
 * (old .xls, Access, .xlsb, .ods, damaged, too big). name: file name, bytes: Uint8Array.
 */
export async function readPickedFile(name, bytes) {
  if (bytes.length > LIMITS.fileBytes) return { stop: `This file is larger than ${Math.round(LIMITS.fileBytes / 1048576)} MB. Save only the instrument sheet, or export a CSV.` };
  const stop = unsupportedFileMessage(name, bytes);
  if (stop) return { stop };
  if (isZip(bytes)) {
    try {
      const x = await readXlsx(bytes);
      const rows = tableRows(x.rows);
      if (rows.length < 2) return { stop: `No instrument rows found on the first sheet ("${x.sheet}"). Put the header row and the instruments on the first sheet, or save that sheet as CSV.` };
      return { rows, sheet: x.sheet, notes: x.notes };
    } catch (e) {
      return { stop: e instanceof FileError ? e.message : 'Could not read this workbook. Save it from Excel as CSV UTF-8 and open that, or paste the cells.' };
    }
  }
  return { text: new TextDecoder('utf-8').decode(bytes) };
}
