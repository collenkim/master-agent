import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as planning from '../../agent-planning/dist/src/index.js';
import * as review from '../../agent-review/dist/src/index.js';
import { subjectHash } from '../../code-agent/packages/worker-contracts/dist/src/index.js';
import { verifiedBundle } from '../packages/knowledge/evidence.mjs';
import { assertSealed } from '../packages/verification/seal.mjs';
import { childEnv } from '../packages/runner/process.mjs';

// 완료된 할인 작업을 다시 검토한다. 외부 워커의 초안은 운영 수신·승인으로 기록하지 않는다.
assert.equal(process.env.CODE_AGENT_LIVE_EVAL, '1', '실제 모델 시험은 명시적으로 켜십시오.');
const root = resolve(process.argv[2]);
const host = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const config = JSON.parse(readFileSync(join(root, 'experiment.json'), 'utf8'));
assert.equal(config.scenarioVersion, 6);
assert.equal(resolve(config.root), root);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const short = bytes => 'sha256:' + sha(bytes).slice(0, 16);
const taskId = 'discount', projectId = 'price-core';
const db = new DatabaseSync(join(root, 'state.db'), { readOnly: true });
const comparison = new DatabaseSync(join(root, 'enabled.db'), { readOnly: true });
const read = database => (kind, id) => JSON.parse(database.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind, id).body);
function inputs() {
  const main = read(db), get = read(comparison);
  const mission = main('mission', config.missionId);
  const plan = mission.plans.at(-1);
  assert.equal(plan.analysisId, config.planning.analysisId);
  const task = plan.proposal.tasks.find(t => t.id === taskId && t.projectId === projectId);
  const state = mission.tasks.find(t => t.id === taskId);
  assert.equal(state.state, 'succeeded');
  const evidence = main('evidence', state.evidenceIds.at(-1));
  assertSealed(evidence);
  const attempt = mission.attempts.find(a => a.id === evidence.attemptId && a.state === 'succeeded' && a.taskId === taskId);
  assert.equal(evidence.missionId, mission.id);
  assert.equal(evidence.planVersion, plan.version);
  assert.equal(evidence.projectId, projectId);
  assert.equal(attempt.verificationRunId, evidence.verificationRunId);
  const verified = main('verification-run', attempt.verificationRunId);
  assertSealed(verified);
  assert.equal(verified.attemptId, attempt.id);
  assert.equal(verified.state, 'verified');
  assert.deepEqual(verified.checks, evidence.checks);
  assert.ok(verified.checks.length && verified.checks.every(c => c.passed && c.exitCode === 0));
  const analysis = get('analysis-run', config.planning.enabledAnalysisId);
  const compared = get('mission', analysis.missionId);
  assert.equal(compared.goal, mission.goal);
  assert.deepEqual(compared.criteria, mission.criteria);
  const bundle = verifiedBundle({ get }, analysis.knowledge.bundleId, analysis.knowledge.bundleHash);
  const refs = analysis.result.plan.tasks.find(t => t.id === taskId && t.projectId === projectId).knowledgeRefs;
  const docs = refs.map(ref => bundle.knowledge.items.find(i => i.ref === ref && i.forProject === projectId));
  assert.ok(docs.length && docs.every(d => d && !d.excerptTruncated && sha(d.excerpt) === d.itemSha256));
  return { task, docs, evidence, attempt, verified, criterion: mission.criteria.find(c => c.id === taskId) };
}
const { task, docs, evidence, attempt, verified, criterion } = (() => {
  try { return inputs(); } finally { db.close(); comparison.close(); }
})();
const commit = evidence.delivery.commit;
assert.match(commit, /^[0-9a-f]{40}$/);
function blob(path) {
  const bytes = execFileSync('git', ['-C', join(root, projectId), 'cat-file', 'blob', commit + ':' + path],
    { windowsHide: true, stdio: 'pipe', env: childEnv(), timeout: 30000 });
  assert.equal(sha(bytes), verified.after.files.find(f => f.path === path)?.digest);
  assert.equal(sha(bytes), evidence.tree.files.find(f => f.path === path)?.digest);
  return bytes;
}
const work = mkdtempSync(join(root, 'worker-audit-'));
const save = (name, value) => writeFileSync(join(work, name), JSON.stringify(value, null, 2), { flag: 'wx' });
const upstream = { missionId: config.missionId, taskId, attemptId: attempt.id, planVersion: evidence.planVersion };
const binding = subject => ({ owner: 'code-agent', workId: attempt.codeAgentWorkId, target: 'doc/work/' + attempt.codeAgentWorkId,
  cycle: 1, requirementRevision: 1, taskId: 'audit-' + subject.kind, dispatchId: randomUUID(), attempt: 1, subject, upstream });
function artifact(id, kind, bytes) {
  const path = id + '.txt';
  writeFileSync(join(work, path), bytes, { flag: 'wx' });
  return { id, kind, path, projectId, revision: commit, sha256: sha(bytes) };
}
function policy(request, worker) {
  const inputs = request.artifacts.map(({ path, revision }) => ({ path, revision, type: 'file' }));
  return { schema: 'agent-worker.artifact-policy', schemaVersion: 1, requestHash: worker.requestHash(request),
    limits: { maxFileBytes: 131072, maxTotalBytes: 524288 }, projects: [{ root: work, projectId, inputs, outputs: [] }] };
}
const requirements = artifact('requirements', 'requirements', criterion.description.split('. ').join('.\n'));
const plan = artifact('plan', 'plan', task.goal + '\n' + task.verification);
const request = { schema: 'agent-planning.request', schemaVersion: 2, requestId: randomUUID(), projectId, phase: 'requirements',
  binding: binding({ kind: 'planning', phase: 'requirements', sourceInputHash: short(criterion.description), planHash: null }),
  sourceRequest: criterion.description, scope: { include: task.allowedChanges, exclude: task.exclusions, preserve: [] },
  artifacts: [requirements, ...docs.map((d, i) => artifact('reference-' + i, 'policy', d.excerpt))] };
const access = policy(request, planning);
const result = await planning.execute(request, access, host);
planning.verifyExecution(request, result, access);
save('planning.json', { request, result });
assert.ok(result.modelCalled && result.draft.status === 'ready');
const subject = { kind: 'implementation-review', round: 1, openedAt: new Date().toISOString(), treeHash: 'sha256:' + evidence.tree.digest.slice(0, 16),
  planHash: short(task.goal + '\n' + task.verification), manifestHash: short(blob('code-agent.json')), baseCommit: attempt.baseline.head };
const artifacts = [requirements, plan, artifact('acceptance', 'requirements', JSON.stringify(result.draft.requirements, null, 2)),
  artifact('implementation', 'code', blob('src/discount.js')), artifact('tests', 'test-spec', blob('tests/discount.test.js'))];
const check = { schema: 'agent-review.request', schemaVersion: 2, requestId: randomUUID(), projectId, kind: 'implementation',
  binding: binding(subject), subjectHash: subjectHash(subject), criteria: [criterion], artifacts };
const checks = verified.checks.map(c => {
  const check = attempt.recipe.checks.find(item => item.id === c.id);
  return { id: c.id, criterionIds: c.criterionIds, status: 'PASS', command: [check.executable, ...check.args].join(' '),
    summary: c.output.slice(0, 4096) || 'exitCode=0' };
});
artifacts.push(artifact('verification', 'verification', JSON.stringify({ schema: 'agent-review.verification', schemaVersion: 1,
  subjectHash: check.subjectHash, inputHash: review.verificationInputHash(check), checks })));
const reviewAccess = policy(check, review);
const assessment = await review.execute(check, reviewAccess, host);
assert.equal(review.verifyAssessment(check, assessment.assessment, reviewAccess).assessmentHash, assessment.assessmentHash);
save('review.json', { request: check, assessment });
const report = { work, upstream, commit, references: docs.map(d => d.ref), checks: checks.map(c => c.id),
  planning: result.draft.status, review: assessment.result.status, passed: assessment.modelCalled && assessment.result.status === 'no-findings' };
save('report.json', report);
console.log(JSON.stringify(report));
if (!report.passed) process.exitCode = 1;
