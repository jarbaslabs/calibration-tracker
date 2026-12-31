// Writes the static download for /calibration/gage-rr-excel-template/. Run: node scripts/build-gage-rr-template.js
import { writeFileSync } from 'node:fs';
import { gageXLSX } from '../site/gage-rr-excel-template/gagexlsx.js';
writeFileSync(new URL('../site/gage-rr-excel-template/gage-rr-excel-template.xlsx', import.meta.url), gageXLSX());
console.log('written: gage-rr-excel-template.xlsx');
