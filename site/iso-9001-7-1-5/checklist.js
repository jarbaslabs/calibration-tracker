// ISO 9001 7.1.5 calibration checklist: items and pure logic (no DOM).
// Wording is our own plain-English summary, not the text of the standard.

export const STORAGE_KEY = 'jl-iso-7-1-5-checklist-v1';

// tool: where the evidence lives. href is relative to this page.
export const ITEMS = [
  { id: 'list', group: 'Identify', text: 'Every instrument used to accept product or process has a unique ID and is on one list.',
    evidence: 'Master list of gages and instruments', tool: { label: 'Tracker: ID + Description columns', href: '../' } },
  { id: 'label', group: 'Identify', text: 'Each instrument shows its calibration status (sticker or tag with ID and due date) so anyone can see it is fit to use.',
    evidence: 'Status label on the instrument', tool: { label: 'Calibration sticker generator', href: '../sticker-generator/' } },
  { id: 'interval', group: 'Plan', text: 'Each instrument has a defined calibration or verification interval (or "before each use"), and the reason for it is written down.',
    evidence: 'Interval per instrument; rule for how intervals are set', tool: { label: 'Due date calculator', href: '../due-date-calculator/' } },
  { id: 'due', group: 'Plan', text: 'The next due date is known for every instrument and nothing overdue is still in use.',
    evidence: 'Due list showing overdue / due soon', tool: { label: 'Tracker: Last calibration + Interval = next due', href: '../' } },
  { id: 'traceable', group: 'Calibrate', text: 'Calibrations trace back to national or international measurement standards (for example through an accredited lab).',
    evidence: 'Certificates that state traceability', tool: { label: 'Log template: Certificate no. column', href: '../log-template/' } },
  { id: 'nostandard', group: 'Calibrate', text: 'Where no such standard exists, the basis used for calibration or verification is documented.',
    evidence: 'Written method for in-house checks', tool: { label: 'Log template: Calibrated by column', href: '../log-template/' } },
  { id: 'records', group: 'Records', text: 'Calibration records and certificates are kept and can be found by instrument ID.',
    evidence: 'Calibration log + certificate folder', tool: { label: 'Calibration log template', href: '../log-template/' } },
  { id: 'asfound', group: 'Records', text: 'Each record shows the as-found and as-left result, the date and who did it.',
    evidence: 'As found / As left in the log', tool: { label: 'Log template: As found / As left', href: '../log-template/' } },
  { id: 'protect', group: 'Protect', text: 'Instruments are protected from adjustments, damage or wear that would make results wrong (seals, storage, handling).',
    evidence: 'Tamper seals, storage rules, location', tool: { label: 'Tracker: Location column', href: '../' } },
  { id: 'oot', group: 'Out of tolerance', text: 'There is a way to handle an instrument found out of tolerance: take it out of use and tag it.',
    evidence: 'Procedure or form for nonconforming gages', tool: { label: 'Sticker generator: DO NOT USE label', href: '../sticker-generator/' } },
  { id: 'impact', group: 'Out of tolerance', text: 'When one is found out, you check whether earlier results (parts measured since the last good calibration) are still valid.',
    evidence: 'Impact review record', tool: { label: 'Log template: As found column', href: '../log-template/' } },
  { id: 'action', group: 'Out of tolerance', text: 'You act on what the review finds (recall, re-inspect, tell the customer if needed) and record it.',
    evidence: 'Corrective action / NCR record', tool: { label: 'Log template: As left column (add the NCR number)', href: '../log-template/' } },
  { id: 'fit', group: 'Fit for purpose', text: 'Each instrument is suitable for the measurement it is used for (range and resolution match the tolerance).',
    evidence: 'Range / resolution in the description', tool: { label: 'Tracker: Description column', href: '../' } },
  { id: 'owner', group: 'Fit for purpose', text: 'Someone is responsible for the calibration program and the due list is reviewed regularly.',
    evidence: 'Named owner; review cadence', tool: { label: 'Tracker: Owner column', href: '../' } },
];

export function emptyState() { return {}; }

export function parseState(raw) {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    const out = {};
    for (const it of ITEMS) if (o[it.id] === true) out[it.id] = true;
    return out;
  } catch { return {}; }
}

export function serializeState(state) {
  const out = {};
  for (const it of ITEMS) if (state[it.id]) out[it.id] = true;
  return JSON.stringify(out);
}

export function toggle(state, id) {
  if (!ITEMS.some((it) => it.id === id)) return { ...state };
  const next = { ...state };
  if (next[id]) delete next[id]; else next[id] = true;
  return next;
}

export function progress(state) {
  const done = ITEMS.filter((it) => state[it.id]).length;
  const total = ITEMS.length;
  return { done, total, percent: Math.round((done / total) * 100) };
}

export function groups() {
  const order = [];
  for (const it of ITEMS) if (!order.includes(it.group)) order.push(it.group);
  return order.map((g) => ({ name: g, items: ITEMS.filter((it) => it.group === g) }));
}

const PAGE = 'https://jarbaslabs.dev/calibration/';

function absolute(href) {
  return href === '../' ? PAGE : PAGE + href.replace(/^\.\.\//, '');
}

export function toMarkdown(state, date = '') {
  const p = progress(state);
  const lines = [`# ISO 9001 7.1.5 calibration checklist${date ? ` (${date})` : ''}`, '',
    `Progress: ${p.done}/${p.total} (${p.percent}%)`, ''];
  for (const g of groups()) {
    lines.push(`## ${g.name}`, '');
    for (const it of g.items)
      lines.push(`- [${state[it.id] ? 'x' : ' '}] ${it.text} Evidence: ${it.evidence}. Tool: [${it.tool.label}](${absolute(it.tool.href)})`);
    lines.push('');
  }
  lines.push('General guide by Jarbas Labs, not certification advice. ' + PAGE + 'iso-9001-7-1-5/');
  return lines.join('\n') + '\n';
}

export function toText(state, date = '') {
  const p = progress(state);
  const lines = [`ISO 9001 7.1.5 calibration checklist${date ? ` (${date})` : ''}`,
    `Progress: ${p.done}/${p.total} (${p.percent}%)`, ''];
  for (const g of groups()) {
    lines.push(g.name.toUpperCase());
    for (const it of g.items) lines.push(`[${state[it.id] ? 'X' : ' '}] ${it.text}`, `    Evidence: ${it.evidence}`);
    lines.push('');
  }
  lines.push('General guide by Jarbas Labs, not certification advice.');
  return lines.join('\n') + '\n';
}
