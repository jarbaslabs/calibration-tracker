// Writes the static downloads for /calibration/log-template/. Run: node scripts/build-log-template.js
import { writeFileSync } from 'node:fs';
import { logCSV, logXLSX } from '../site/log-template/logtemplate.js';
const dir = new URL('../site/log-template/', import.meta.url);
writeFileSync(new URL('calibration-log-template.csv', dir), logCSV());
writeFileSync(new URL('calibration-log-template-semicolon.csv', dir), logCSV({ delimiter: ';' }));
writeFileSync(new URL('calibration-log-template.xlsx', dir), logXLSX());
console.log('written: calibration-log-template.csv, -semicolon.csv, .xlsx');
