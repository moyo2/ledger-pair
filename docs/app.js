'use strict';
// Comparison core mirrors ledger-pair.mjs; keep changes in sync.
function minorUnits(value) {
  const m = /^(-?)([0-9]{1,30})(?:\.([0-9]{1,2}))?$/.exec(value.trim());
  if (!m) throw Error('amount must be a plain decimal with at most 2 fractional digits');
  const digits = (m[2] + (m[3] ?? '').padEnd(2, '0')).replace(/^0+(?=\d)/, '');
  return m[1] && digits !== '0' ? '-' + digits : digits;
}

function parseCSV(input, side) {
  const rowPattern = /^(?:"(?:[^"]|"")*"|[^",]*)(?:,(?:"(?:[^"]|"")*"|[^",]*))*$/;
  const fieldPattern = /(?:^|,)("(?:[^"]|"")*"|[^",]*)/g;
  const parseFields = line => {
    if (!rowPattern.test(line)) throw Error('malformed CSV quoting');
    return Array.from(line.matchAll(fieldPattern), ([, field]) =>
      field.startsWith('"') ? field.slice(1, -1).replace(/""/g, '"') : field);
  };
  const lines = input.replace(/^\uFEFF/, '').split(/\r?\n/);
  const header = lines.shift()?.split(',').map(value => value.trim()) ?? [];
  const referenceIndex = header.indexOf('reference');
  const amountIndex = header.indexOf('amount');
  if (header.length !== 2 || referenceIndex === -1 || amountIndex === -1) {
    throw Error(side + ': expected the two CSV headers reference,amount');
  }
  const groups = new Map();
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === '') continue;
    try {
      if (lines[i].length > 1024) throw Error('CSV line exceeds 1024 characters');
      const fields = parseFields(lines[i]);
      if (fields.length !== 2) throw Error('expected exactly two fields');
      const reference = fields[referenceIndex].trim();
      if (!reference || reference.length > 254 || /[\u0000-\u001f\u007f\uFFFD]/.test(reference)) {
        throw Error('invalid or missing reference');
      }
      const row = {line: i + 2, amountMinor: minorUnits(fields[amountIndex])};
      if (!groups.has(reference)) groups.set(reference, []);
      groups.get(reference).push(row);
    } catch (error) {
      throw Error(side + ': line ' + (i + 2) + ': ' + error.message);
    }
  }
  return groups;
}

function reconcile(left, right) {
  const summary = {matched: 0, unmatched: 0, amount_mismatch: 0, ambiguous_duplicate: 0};
  const entries = [];
  for (const reference of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(reference) ?? [];
    const b = right.get(reference) ?? [];
    let status;
    if (a.length > 1 || b.length > 1) status = 'ambiguous_duplicate';
    else if (!a.length || !b.length) status = 'unmatched';
    else status = a[0].amountMinor === b[0].amountMinor ? 'matched' : 'amount_mismatch';
    summary[status]++;
    entries.push({reference, status, left: a, right: b});
  }
  return {summary, entries};
}


const sample = [
  'reference,amount\nDEMO-100,1200.5\nDEMO-200,899.99\nDEMO-300,-5.00\nDEMO-400,3.00\nDEMO-400,3.00\n',
  'reference,amount\nDEMO-100,1200.50\nDEMO-200,900\nDEMO-400,3.00\nDEMO-500,8.42\n',
];
const labels = {matched: 'Matched', unmatched: 'Unmatched', amount_mismatch: 'Amount mismatch', ambiguous_duplicate: 'Ambiguous duplicate'};
const $ = id => document.getElementById(id);
const left = $('left'), right = $('right'), status = $('result-status'), error = $('error');
const flags = $('flags'), table = $('flag-table'), note = $('flag-note'), summary = $('summary'), result = $('result');
const maxInputBytes = 8 * 1024 * 1024;
const maxExceptionRows = 200;
const maxRowsShownPerSide = 8;

function amountText(minor) {
  const sign = minor.startsWith('-') ? '-' : '';
  const digits = minor.slice(sign.length).padStart(3, '0');
  return sign + digits.slice(0, -2) + '.' + digits.slice(-2);
}

function entriesText(entries) {
  if (!entries.length) return 'Not present';
  const rows = entries.slice(0, maxRowsShownPerSide).map(row =>
    amountText(row.amountMinor) + ' (' + row.line + ')');
  if (entries.length > rows.length) rows.push('+' + (entries.length - rows.length) + ' more');
  return rows.join('\n');
}

function make(tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}

function resetResult() {
  result.hidden = true;
  table.hidden = true;
  flags.replaceChildren();
  summary.replaceChildren();
  note.textContent = '';
  error.textContent = '';
}

function compare() {
  resetResult();
  try {
    const encoder = new TextEncoder();
    const groups = [[left, 'Left CSV'], [right, 'Right CSV']].map(([input, label]) => {
      if (input.value.length > maxInputBytes || encoder.encode(input.value).length > maxInputBytes) {
        throw Error(label + ': input exceeds 8 MiB');
      }
      return parseCSV(input.value, label);
    });
    const report = reconcile(...groups);
    const exceptions = report.entries.length - report.summary.matched;
    for (const [key, count] of Object.entries(report.summary)) {
      const item = make('div');
      item.append(make('dt', labels[key]), make('dd', String(count)));
      summary.append(item);
    }
    let displayed = 0;
    for (const item of report.entries) {
      if (item.status === 'matched') continue;
      if (displayed >= maxExceptionRows) break;
      const tr = make('tr');
      const reference = make('th', item.reference);
      reference.scope = 'row';
      const leftAmounts = make('td', entriesText(item.left));
      const rightAmounts = make('td', entriesText(item.right));
      leftAmounts.className = rightAmounts.className = 'amount';
      tr.append(reference, make('td', labels[item.status]), leftAmounts, rightAmounts);
      flags.append(tr);
      displayed++;
    }
    table.hidden = displayed === 0;
    if (!exceptions) note.textContent = report.entries.length ? 'No references need review.' : 'Both CSVs contain headers only.';
    if (exceptions > displayed) note.textContent = 'Showing first ' + displayed + ' of ' + exceptions + ' flagged references. Use the CLI for a complete report.';
    result.hidden = false;
    status.textContent = report.entries.length + ' references compared. ' + exceptions + ' flagged for review.';
  } catch (issue) {
    status.textContent = 'No report generated.';
    error.textContent = issue.message;
  }
}

$('compare-form').addEventListener('submit', event => {
  event.preventDefault();
  compare();
});
$('sample').addEventListener('click', () => {
  [left.value, right.value] = sample;
  compare();
});
$('clear').addEventListener('click', () => {
  left.value = right.value = '';
  resetResult();
  status.textContent = 'Paste two CSVs or try the sample to begin.';
  left.focus();
});
for (const input of [left,right]) input.addEventListener('input', () => {
  resetResult();
  status.textContent = 'Input changed. Compare again to see the result.';
});
