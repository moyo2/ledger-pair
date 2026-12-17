import {spawnSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const cli = fileURLToPath(new URL('../ledger-pair.mjs', import.meta.url));
const run = (...args) => {
  const result = spawnSync(process.execPath, [cli, ...args], {encoding: 'utf8'});
  if (result.error) throw result.error;
  return result;
};

function fixture(t, left, right) {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-pair-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const a = join(dir, 'a.csv');
  const b = join(dir, 'b.csv');
  writeFileSync(a, left);
  writeFileSync(b, right);
  return [a, b];
}

test('bundled demo exercises all report categories', () => {
  const demo = side => fileURLToPath(new URL('../examples/' + side + '.csv', import.meta.url));
  const r = run(demo('left'), demo('right'));
  assert.equal(r.status, 1);
  assert.equal(r.stderr, '');
  const o = JSON.parse(r.stdout);
  assert.deepEqual(o.summary,{matched:1,unmatched:2,amount_mismatch:1,ambiguous_duplicate:1});
  assert.equal(o.entries[0].left[0].amountMinor,'120050');
  assert.equal(o.entries.find(e=>e.reference==='DEMO-400').left.length,2);
});

test('integer precision, zero, CSV quoting, BOM, CRLF and header order', t => {
  const l = '\uFEFFreference,amount\r\n"ab""c,d",1000000000000000000000.01\r\n001,-0.00\r\n01,0.1\r\n';
  const r = 'amount,reference\n1000000000000000000000.01,"ab""c,d"\n0,001\n0.10,01\n';
  const result = run(...fixture(t,l,r));
  assert.equal(result.status,0);
  const o = JSON.parse(result.stdout);
  assert.deepEqual(o.entries.map(e=>[e.reference,e.left[0].line,e.left[0].amountMinor]),
    [['ab"c,d',2,'100000000000000000000001'],['001',3,'0'],['01',4,'10']]);
});

test('duplicate on a single side outranks unmatched; text references remain distinct', t => {
  const r = run(...fixture(t,'reference,amount\nA,-01.2\nA,-1.20\na,0\n','reference,amount\n'));
  assert.equal(r.status,1);
  const o = JSON.parse(r.stdout);
  assert.deepEqual(o.entries.map(e=>e.status),['ambiguous_duplicate','unmatched']);
  assert.equal(o.entries[0].left[0].amountMinor,'-120');
});

test('input failures return status 2 and no report', t => {
  for (const [body, explanation] of [
    ['A,1.001','amount'], ['A,1e2','amount'], ['"A",','amount'],
    ['"A"junk,12','quoting'], ['"A,12','quoting'], ['A,12,extra','two fields'],
    [Array(1030).fill('A').join('')+',12','line exceeds'],
  ]) {
    const result=run(...fixture(t,'reference,amount\n'+body+'\n','reference,amount\n'));
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
    assert.match(result.stderr,new RegExp('left: line 2: .*'+explanation));
  }
});

test('bad header and invalid UTF-8 fail', t => {
  const r = run(...fixture(t,'photo,amount\n','reference,amount\n'));
  assert.equal(r.status,2);
  assert.match(r.stderr,/expected the two CSV headers/);
  const invalid=Buffer.concat([Buffer.from('reference,amount\n'),Buffer.of(0xff)]);
  assert.equal(run(...fixture(t,invalid,'reference,amount\n')).status,2);
});

test('usage, missing file and help exits', () => {
  assert.equal(run().status,2);
  assert.equal(run(cli+'.missing',cli).status,2);
  const r=run('--help');
  assert.equal(r.status,0);
  assert.match(r.stdout,/Usage/);
});
