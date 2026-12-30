# Calibration Tracker (by Jarbas Labs)

Free gage calibration tracking in the browser. No signup, unlimited instruments, data in localStorage.
Live: https://jarbaslabs.dev/calibration/

Tools on the site:
- Calibration tracker: https://jarbaslabs.dev/calibration/
- Due date calculator: https://jarbaslabs.dev/calibration/due-date-calculator/
- Calibration sticker generator: https://jarbaslabs.dev/calibration/sticker-generator/
- Excel due date formula: https://jarbaslabs.dev/calibration/excel-due-date-formula/
- Calibration log template (Excel + CSV): https://jarbaslabs.dev/calibration/log-template/

## Files
- `site/index.html`, `site/style.css`: the page (tool + explainer + FAQ, JSON-LD SoftwareApplication price 0).
- `site/calib.js`: pure logic (CSV parse, column mapping, dates, intervals, status buckets, CSV/ICS export). No DOM.
- `site/app.js`: page wiring (import, mapping UI, table, dialogs, localStorage).
- `site/calibration-log-template.csv`: downloadable template, also the "sample data".
- `site/sitemap-entry.xml`: the line to add to the main jarbaslabs.dev sitemap.
- `test/calib.test.js`: node:test tests for calib.js.
- `site/sticker-generator/`: SEO page /calibration/sticker-generator/ (printable calibration labels). `sticker.js` = pure logic (batch CSV, due date, auto color, escaping), imports `../calib.js`; `ui.js` = page wiring; `sticker.css` = label sizes in real units + `@media print`. Tests: `test/sticker.test.js`.
- `site/due-date-calculator/` (index.html, due.js logic, page.js wiring): SEO page https://jarbaslabs.dev/calibration/due-date-calculator/ (single due date with month-end, reminder, grace, .ics; batch paste to table + CSV). Tests: `test/due-date.test.js`.
- `site/excel-due-date-formula/` (index.html, formula.js logic, page.js wiring): SEO page https://jarbaslabs.dev/calibration/excel-due-date-formula/ (EDATE/days/weeks/status/days-left formulas with copy buttons, generator for your own columns, conditional formatting steps, example CSV with live formulas built in the browser). Tests: `test/excel-formula.test.js`.

- `site/log-template/` (index.html, logtemplate.js): SEO page https://jarbaslabs.dev/calibration/log-template/ with direct downloads: `calibration-log-template.xlsx` (real OOXML, written by our own zip-store writer: EDATE next due by unit, Overdue/Due in 30/OK status, red/amber conditional formatting, unit drop-down, frozen header, filter, 199 rows), `calibration-log-template.csv` and `-semicolon.csv` (European Excel, `;` inside formulas too). The files are static, built by `node scripts/build-log-template.js`; rerun it after editing logtemplate.js (a test fails if they drift). Tests: `test/log-template.test.js`.

## Run
    npm test                      # node 20+, no dependencies
    npx serve site  (or: python3 -m http.server -d site 8080)   # ES modules need http://, not file://

## Analytics
Pages ship with a placeholder snippet for Cloudflare Web Analytics (cookieless). Replace `TOKEN` with your own or remove it.

## License
MIT. Copyright (c) 2026 Jarbas Labs.
