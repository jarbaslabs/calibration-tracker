// Writes the static download for /calibration/gage-linearity-and-bias-study/. Run: node scripts/build-linearity-template.js
import { writeFileSync } from 'node:fs';
import { linearityXLSX } from '../site/gage-linearity-and-bias-study/linxlsx.js';
writeFileSync(new URL('../site/gage-linearity-and-bias-study/gage-linearity-and-bias-study-template.xlsx', import.meta.url), linearityXLSX());
console.log('written: gage-linearity-and-bias-study-template.xlsx');
