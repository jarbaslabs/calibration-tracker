// Pure logic for the Excel formula page: builds formulas for a given sheet layout. No DOM.

const COL = /^[A-Z]{1,3}$/;

export function colNum(c) {
  return [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
}

export function normalizeCol(c) {
  const v = String(c ?? '').trim().toUpperCase();
  return COL.test(v) && colNum(v) <= 16384 ? v : null;
}

// layout: { last, interval, due, status, left, unitCol, row, unit, soon, lastRow }
// unit: 'months' | 'years' | 'days' | 'weeks' | 'column' (unit text in unitCol)
export function buildFormulas(layout = {}) {
  const errors = [];
  const col = (k, def) => {
    const v = normalizeCol(layout[k] ?? def);
    if (!v || colNum(v) > 16384) errors.push(`Column "${layout[k]}" is not a column letter (A to XFD).`);
    return v;
  };
  const L = col('last', 'C'), I = col('interval', 'D'), E = col('due', 'E'), S = col('status', 'F'), T = col('left', 'G');
  const unit = layout.unit || 'months';
  const U = unit === 'column' ? col('unitCol', 'H') : null;
  const row = Number(layout.row ?? 2);
  if (!Number.isInteger(row) || row < 1 || row > 1048576) errors.push('Start row must be a whole number from 1.');
  const soon = Number(layout.soon ?? 30);
  if (!Number.isInteger(soon) || soon < 0) errors.push('"Due soon" days must be a whole number, 0 or more.');
  const lastRow = Number(layout.lastRow ?? 500);
  if (!['months', 'years', 'days', 'weeks', 'column'].includes(unit)) errors.push(`Unknown unit "${unit}".`);
  if (errors.length) return { errors };

  const l = `${L}${row}`, i = `${I}${row}`, e = `${E}${row}`;
  let due;
  if (unit === 'months') due = `=EDATE(${l},${i})`;
  else if (unit === 'years') due = `=EDATE(${l},${i}*12)`;
  else if (unit === 'days') due = `=${l}+${i}`;
  else if (unit === 'weeks') due = `=${l}+${i}*7`;
  else {
    const u = `${U}${row}`;
    due = `=IF(LEFT(${u})="d",${l}+${i},IF(LEFT(${u})="w",${l}+${i}*7,IF(LEFT(${u})="y",EDATE(${l},${i}*12),EDATE(${l},${i}))))`;
  }
  const status = `=IF(${e}<TODAY(),"OVERDUE",IF(${e}-TODAY()<=${soon},"DUE SOON","OK"))`;
  const left = `=${e}-TODAY()`;
  const end = Math.max(row, Number.isInteger(lastRow) ? lastRow : 500);
  const right = [L, I, E, S, T, U].filter(Boolean).sort((a, b) => colNum(b) - colNum(a))[0];
  const range = `$A$${row}:$${right}$${end}`;
  const cf = {
    range,
    overdue: `=AND($${E}${row}<>"",$${E}${row}<TODAY())`,
    soon: `=AND($${E}${row}<>"",$${E}${row}>=TODAY(),$${E}${row}-TODAY()<=${soon})`,
  };
  return { errors: [], due, status, left, cf, cells: { due: e, status: `${S}${row}`, left: `${T}${row}` } };
}

// Example CSV with live formulas (Excel and Google Sheets evaluate cells starting with =).
// Layout: A ID, B Description, C Last calibration, D Interval (months), E Due date, F Status, G Days left.
export const SAMPLE = [
  ['CAL-001', 'Digital caliper 0-150 mm', '2026-01-15', 12],
  ['CAL-002', 'Outside micrometer 0-25 mm', '2026-06-30', 6],
  ['CAL-003', 'Torque wrench 20-100 Nm', '2025-11-01', 12],
  ['CAL-004', 'Pressure gauge 0-10 bar', '2026-02-28', 12],
  ['CAL-005', 'Pin gauge set', '2026-03-31', 11],
];

function csvCell(v) {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exampleCSV(rows = SAMPLE, soon = 30) {
  const out = [['ID', 'Description', 'Last calibration', 'Interval (months)', 'Due date', 'Status', 'Days left']];
  rows.forEach((r, k) => {
    const f = buildFormulas({ row: k + 2, soon });
    out.push([r[0], r[1], r[2], r[3], f.due, f.status, f.left]);
  });
  return out.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
