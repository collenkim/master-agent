import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { checkHandoff } from '../scripts/full-flow-contracts.mjs';

const hash = input => createHash('sha256').update(input).digest('hex');
const claimDigest = (c, claim) => hash(c.id + claim.text);

function fixture() {
  const expected = ['discount', 'total'].map(id => ({
    id, repository: id, path: id + '.md', commit: hash(id).slice(0, 40), sha256: hash(id),
    claims: ['symbol', 'inputs', 'returns', 'errors'].map(key => ({ key, text: key + ': ' + id })),
  }));
  const contracts = expected.map(c => ({ ...c, claims: c.claims.map(claim => ({ ...claim, kind: 'other', availability: 'provided' })) }));
  const parts = expected.flatMap(c => c.claims.map(item => [c.id + '/' + item.key, claimDigest(c, item)]));
  const contractHash = 'sha256:' + hash(JSON.stringify(parts)).slice(0, 16);
  const claims = Object.fromEntries(parts.map(([key, value]) => [key, value.slice(0, 16)]));
  const assignments = ['analysis', 'explore', 'synthesis', 'design', 'plan', 'critic'].map(taskId =>
    ({ taskId, status: 'completed', contractHash, claims: { ...claims } }));
  const handoff = { contracts, assignments, problems: [], bundleHash: hash('bundle') };
  return { handoff, check: (verified = hash('bundle'), committed = hash('bundle')) =>
    checkHandoff(handoff, expected, verified, committed, claimDigest).passed };
}

test('checkout binds the file to verification and delivery independently of assignment hashes', () => {
  const { handoff, check } = fixture();
  assert.equal(check(), true);
  assert.equal(check(hash('changed')), false);
  assert.equal(check(undefined, hash('changed')), false);
  handoff.contracts[0].commit = '0'.repeat(40);
  assert.equal(check(), false);
});

test('checkout rejects missing roles, stale claims, extra failed attempts with wrong inputs and invalid documents', () => {
  for (const change of [
    h => h.assignments.pop(),
    h => { h.assignments[0].status = 'failed'; },
    h => { delete h.assignments[1].claims['discount/errors']; },
    h => { h.assignments[2].claims['total/inputs'] = 'stale'; },
    h => { h.assignments[3].contractHash = h.bundleHash; },
    h => h.assignments.push({ ...h.assignments[0], status: 'failed', claims: {} }),
    h => { h.contracts[0].claims[0].text = 'different'; },
    h => h.problems.push('invalid'),
  ]) {
    const { handoff, check } = fixture();
    change(handoff);
    assert.equal(check(), false, String(change));
  }
});
