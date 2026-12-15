import { sealOf } from '../packages/verification/seal.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryOrder, validateFlowPlan } from '../scripts/full-flow-planner.mjs';

const approved = [{ id: 'checkout', projectId: 'invoice-app', domain: 'invoice', kind: 'integration', dependsOn: ['discount', 'total'],
  requiredCapabilities: ['code-agent:claude'], allowedChanges: ['src/checkout.js'], exclusions: ['package.json'], criteria: ['checkout'], outputs: ['checkout-check'] }];

test('AI 계획은 프로젝트, 변경 범위, 의존성, 검증 조건과 산출물을 바꿀 수 없다', () => {
  const [task] = structuredClone(approved);
  task.dependsOn.reverse();
  validateFlowPlan([task], approved);
  for (const field of Object.keys(task)) {
    const changed = { ...task, [field]: Array.isArray(task[field]) ? [] : 'different' };
    assert.throws(() => validateFlowPlan([changed], approved), assert.AssertionError, field);
  }
  assert.throws(() => validateFlowPlan([{ ...task, allowedChanges: ['src/checkout.js', 'package.json'] }], approved));
  assert.throws(() => validateFlowPlan([task, task], approved));
});

test('반영 전후에 같은 검사를 통과하고 둘 사이에 동의가 있어야 한다', () => {
  const common = { missionId: 'm', attemptId: 'a' };
  const at = n => new Date(n * 1000).toISOString();
  const seal = data => ({ ...data, seal: sealOf(data) });
  const checks = [{ id: 'test', passed: true, exitCode: 0 }];
  const rows = {
    before: seal({ ...common, id: 'before', state: 'verified', checks, finishedAt: at(1) }),
    approval: { ...common, id: 'approval', action: 'deliver', verdict: 'approve', target: 'r', state: 'applied', recordedAt: at(2), finishedAt: at(3) },
    after: seal({ ...common, id: 'after', state: 'verified', checks, verificationRunId: 'before', startedAt: at(4), finishedAt: at(5),
      details: { commit: 'sha', receipt: { id: 'r', delegation: { decisionId: 'approval' } } }, after: { head: 'sha', digest: 'tree' } }),
  };
  const evidence = seal({ ...common, taskId: 't', checks, at: at(6), verificationRunId: 'before', delivery: { runId: 'after', commit: 'sha' }, tree: { digest: 'tree' } });
  const order = () => deliveryOrder((kind, id) => rows[id], evidence);
  assert.equal(order().approval, 'approval');
  rows.approval.recordedAt = at(0);
  assert.throws(order);
  rows.approval.recordedAt = at(2);
  rows.after = seal({ ...rows.after, checks: [] });
  assert.throws(order);
});
