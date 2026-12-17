#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';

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

function readCSV(path, side) {
  const st = statSync(path, {throwIfNoEntry: false});
  if (!st?.isFile()) throw Error(side + ': expected a readable local file');
  if (st.size > 8 * 1024 * 1024) throw Error(side + ': file exceeds 8 MiB');
  const bytes = readFileSync(path);
  if (bytes.length > 8 * 1024 * 1024) throw Error(side + ': file exceeds 8 MiB');
  return parseCSV(new TextDecoder('utf-8', {fatal: true}).decode(bytes), side);
}

const usage = 'Usage: node ledger-pair.mjs LEFT.csv RIGHT.csv';
if (process.argv[2] === '--help' && process.argv.length === 3) {
  console.log(usage);
} else if (process.argv.length !== 4) {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    const result = reconcile(readCSV(process.argv[2], 'left'), readCSV(process.argv[3], 'right'));
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.entries.length === result.summary.matched ? 0 : 1;
  } catch (error) {
    console.error('ledger-pair: ' + (error.code ? 'could not read an input file' : error.message));
    process.exitCode = 2;
  }
}
