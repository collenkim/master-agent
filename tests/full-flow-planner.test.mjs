import { sealOf } from '../packages/verification/seal.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryOrder, flowGoal, validateFlowPlan } from '../scripts/full-flow-planner.mjs';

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

test('합계 계획 입력은 등록된 검사·산출물과 반영 전후의 기록 책임을 보존한다', () => {
  const recipe = { taskId: 'total', checks: [{ id: 'total-independent' }, { id: 'total-project-tests' }],
    artifacts: [{ name: 'total-check', checkId: 'total-independent' }] };
  const goal = flowGoal('합계', approved, [{ recipe }]);
  assert.match(goal, /total 검사 total-independent, total-project-tests .*total-check ← total-independent/);
  assert.match(goal, /반영 동의 판단 전.*종료 코드.*결과 해시.*커밋 후 동일 검사를 재실행/);
  assert.match(goal, /외부 검사는 master만 실행/);
  recipe.checks[0].id = recipe.artifacts[0].checkId = 'other-check';
  assert.match(flowGoal('합계', approved, [{ recipe }]), /total 검사 other-check, total-project-tests .*total-check ← other-check/);
});
