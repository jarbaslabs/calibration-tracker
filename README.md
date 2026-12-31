# Calibration Tracker (by Jarbas Labs)

Free gage calibration tracking in the browser. No signup, unlimited instruments, data in localStorage.
Live: https://jarbaslabs.dev/calibration/

Tools on the site:
- Calibration tracker (status, audit trail with As found / As left, history export, "Failed - do not use"): https://jarbaslabs.dev/calibration/
- Due date calculator: https://jarbaslabs.dev/calibration/due-date-calculator/
- Calibration sticker generator: https://jarbaslabs.dev/calibration/sticker-generator/
- Excel due date formula: https://jarbaslabs.dev/calibration/excel-due-date-formula/
- Calibration log template (Excel + CSV): https://jarbaslabs.dev/calibration/log-template/
- Calibration schedule template (12-month grid): https://jarbaslabs.dev/calibration/schedule-template/
- ISO 9001 7.1.5 calibration checklist: https://jarbaslabs.dev/calibration/iso-9001-7-1-5/
- GAGEtrak export importer (.xlsx or CSV, full calibration history per gage): https://jarbaslabs.dev/calibration/gagetrak-alternative/
- Calibration certificate template (internal record, printable): https://jarbaslabs.dev/calibration/certificate-template/

## Files
- `site/index.html`, `site/style.css`: the page (tool + explainer + FAQ, JSON-LD SoftwareApplication price 0).
- `site/calib.js`: pure logic (CSV parse, column mapping, dates, intervals, status buckets, CSV/ICS export). No DOM.
  Status `failed` ("Failed - do not use") wins over the due date when the newest record's As left fails (`isFailResult`: Fail, OOT, Out of tolerance, Reject, NOK, NG, Do not use...). As found alone never counts. Tests: `test/failed.test.js`.
- `site/app.js`: page wiring (import, mapping UI, table, dialogs, localStorage).
- `site/cards.js`: phone view (<= 600 px): one card per instrument with status and days left, instead of a side-scrolling table. Tests: `test/cards.test.js`.
- `site/calibration-log-template.csv`: downloadable template, also the "sample data".
- `site/sitemap-entry.xml`: the line to add to the main jarbaslabs.dev sitemap.
- `test/calib.test.js`: node:test tests for calib.js.
- Audit trail: each instrument keeps `history: [{date, asFound, asLeft, cert, by}]`. Import maps As found / As left / Certificate no. / Calibrated by (and common variants); "Record calibration" takes them as optional fields; "History (n)" shows past records; "Export CSV" adds the latest record's 4 fields, "Export history CSV" has one row per record. `normalizeItem` migrates lists saved by older versions (date-string history, interval as text, "Days"). "Print sticker" (per row, or for the shown rows) hands the list to /sticker-generator/?from=tracker through localStorage key `jl-calibration-sticker-handoff` (read once, then removed). Tests: `test/audit.test.js`.
- `site/sticker-generator/`: SEO page /calibration/sticker-generator/ (printable calibration labels). `sticker.js` = pure logic (batch CSV, due date, auto color, escaping), imports `../calib.js`; `ui.js` = page wiring; `sticker.css` = label sizes in real units + `@media print`. Tests: `test/sticker.test.js`.
- `site/due-date-calculator/` (index.html, due.js logic, page.js wiring): SEO page https://jarbaslabs.dev/calibration/due-date-calculator/ (single due date with month-end, reminder, grace, .ics; batch paste to table + CSV). Tests: `test/due-date.test.js`.
- `site/excel-due-date-formula/` (index.html, formula.js logic, page.js wiring): SEO page https://jarbaslabs.dev/calibration/excel-due-date-formula/ (EDATE/days/weeks/status/days-left formulas with copy buttons, generator for your own columns, conditional formatting steps, example CSV with live formulas built in the browser). Tests: `test/excel-formula.test.js`.

- `site/log-template/` (index.html, logtemplate.js): SEO page https://jarbaslabs.dev/calibration/log-template/ with direct downloads: `calibration-log-template.xlsx` (real OOXML, written by our own zip-store writer: EDATE next due by unit, Overdue/Due in 30/OK status, red/amber conditional formatting, unit drop-down, frozen header, filter, 199 rows), `calibration-log-template.csv` and `-semicolon.csv` (European Excel, `;` inside formulas too). The files are static, built by `node scripts/build-log-template.js`; rerun it after editing logtemplate.js (a test fails if they drift). Tests: `test/log-template.test.js`.
- `site/iso-9001-7-1-5/` (index.html, checklist.js, page.js): SEO page https://jarbaslabs.dev/calibration/iso-9001-7-1-5/ with an interactive ISO 9001 7.1.5 calibration checklist (14 items in our own words, never the standard's text; ticks saved in localStorage; print, Markdown/text download, copy). Each item links to the tracker column or tool that covers it. Tests: `test/iso.test.js`.
- `site/schedule-template/` (index.html, schedule.js logic, page.js wiring): SEO page https://jarbaslabs.dev/calibration/schedule-template/ (paste/CSV/tracker list -> 12-month grid of due dates, overdue column, repeat dates counted from the last calibration, .ics of every due date with stable UIDs, CSV with , or ;, landscape print CSS). Imports `../calib.js`. Tests: `test/schedule.test.js`.
- `site/gagetrak-alternative/` (index.html, gagetrak.js logic, page.js wiring): SEO page https://jarbaslabs.dev/calibration/gagetrak-alternative/ ('Free GAGEtrak Alternative (no install, no signup)'): converts a pasted/opened GAGEtrak-style gage export (headers matched by name: Gage ID/SN, Description, Location, Responsible, Last Calibration Date, Calibration Frequency, Frequency Units, Next Due Date) into the tracker list; derives last date from next due - frequency, or frequency from the two dates; 'Open in the free tracker' merges into localStorage `jl-calibration-v1` by ID and goes to ../; tracker CSV download. Honest price table (sources + date) and what GAGEtrak does that we do not. Also opens .xlsx exports directly in the browser (no dependencies: DecompressionStream, own XML reader, limits against zip bombs and huge sheets; 1900 and 1904 date serials) and turns a calibration HISTORY export (same Gage ID on many rows) into one instrument with its full history (As found / As left / certificate / by). .xls/.mdb/.accdb: save as .xlsx or CSV first. Header names are best guesses: open an issue with your export's headers if a column is missed. Tests: `test/gagetrak.test.js`, `test/gagetrak-import.test.js`, `test/gagetrak-import-security.test.js`.
- Import merge rule (tracker, GAGEtrak importer, certificate): a blank cell in a new import never erases a saved value; edit the instrument to clear a field. Tests: `test/merge-blank.test.js`.
- `site/certificate-template/` (index.html, certificate.css, cert.js logic, page.js wiring): SEO page https://jarbaslabs.dev/calibration/certificate-template/ ('Calibration Certificate Template (free, printable)'): form -> internal certificate preview printed alone via @media print (A4/Letter, fluid); presets (weighing scale, pressure gauge, vernier caliper, micrometer, thermometer, torque wrench, generic) fill typical test points; per-point error and pass/fail (tolerance as value or % of nominal; empty As left = As found); fixed printed footer 'Internal calibration record. Not an accredited calibration certificate.' (static HTML, restored by page.js); CSV with formulaSafe copy; 'Add to tracker' merges one item into localStorage `jl-calibration-v1` (mergeById); draft kept in `jl-calibration-certificate-draft`. Inputs clipped (2000/10000 chars, 50 points). Tests: `test/certificate.test.js`.

## Run
    npm test                      # node 20+, no dependencies
    npx serve site  (or: python3 -m http.server -d site 8080)   # ES modules need http://, not file://

## Analytics
Pages ship with a placeholder snippet for Cloudflare Web Analytics (cookieless). Replace `TOKEN` with your own or remove it.

## License
MIT. Copyright (c) 2026 Jarbas Labs.
