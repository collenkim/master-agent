import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { execFileSync } from 'node:child_process';
import { dependencyBundle, predecessorContracts } from '../packages/verification/handoff-contracts.mjs';
import { assertSealed } from '../packages/verification/seal.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const roles = ['analysis', 'explore', 'synthesis', 'design', 'plan', 'critic'];

// The fixture exports v1 contracts. Every role consumes all four claims of both documents.
export function checkHandoff(handoff, expected, verifiedBundleHash, committedBundleHash, claimDigest) {
  const { contracts, assignments, problems, bundleHash } = handoff;
  const refs = contracts.map(({ id, repository, path, commit, sha256, claims }) => ({
    id, repository, path, commit, sha256, claims: claims.map(({ key, text }) => ({ key, text })),
  }));
  const sourceMatches = isDeepStrictEqual(refs, expected) && contracts.every(c => c.claims.every(
    claim => claim.kind === 'other' && claim.availability === 'provided' && !claim.requirements?.length && !claim.section));
  const parts = contracts.flatMap(c => c.claims.map(claim => [`${c.id}/${claim.key}`, claimDigest(c, claim)]));
  const expectedContractHash = `sha256:${digest(JSON.stringify(parts)).slice(0, 16)}`;
  const claims = Object.fromEntries(parts.map(([key, hash]) => [key, hash.slice(0, 16)]));
  const passed = !problems.length && sourceMatches && contracts.length === 2 && Object.keys(claims).length === 8 &&
    verifiedBundleHash === bundleHash && committedBundleHash === bundleHash &&
    roles.every(role => assignments.some(a => a.taskId === role && a.status === 'completed')) &&
    assignments.every(a => a.contractHash === expectedContractHash && isDeepStrictEqual(a.claims, claims) &&
      (a.fileHash === undefined || a.fileHash === bundleHash));
  return { sourceMatches, verifiedBundleHash, committedBundleHash, expectedContractHash, claimCount: parts.length, passed };
}

export function verifyCheckout(store, consumer, project, relative, handoff, claimDigest) {
  if (!consumer.verificationRunId || !consumer.deliveryRunId) return { passed: false };
  const mission = store.need('mission', consumer.missionId);
  const task = mission.plans.at(-1).proposal.tasks.find(t => t.id === 'checkout');
  const expected = dependencyBundle(predecessorContracts(store, mission, task));
  const verification = store.need('verification-run', consumer.verificationRunId);
  const delivery = store.need('delivery-run', consumer.deliveryRunId);
  assertSealed(verification);
  assertSealed(delivery);
  if (![verification, delivery].every(r => r.state === 'verified' && r.missionId === mission.id && r.attemptId === consumer.id) ||
      delivery.verificationRunId !== verification.id) return { passed: false };
  const verified = verification.after.files.find(f => f.path === relative)?.digest;
  const committed = execFileSync('git', ['-C', project.path, 'cat-file', 'blob', `${delivery.details.commit}:${relative}`],
    { windowsHide: true, stdio: 'pipe', timeout: 30000 });
  return checkHandoff(handoff, expected?.contracts, verified, digest(committed), claimDigest);
}
