// Writes the static download for /calibration/type-1-gage-study/. Run: node scripts/build-type1-template.js
import { writeFileSync } from 'node:fs';
import { type1XLSX } from '../site/type-1-gage-study/type1xlsx.js';
writeFileSync(new URL('../site/type-1-gage-study/type-1-gage-study-template.xlsx', import.meta.url), type1XLSX());
console.log('written: type-1-gage-study-template.xlsx');
