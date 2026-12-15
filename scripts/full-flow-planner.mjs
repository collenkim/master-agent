import { assertSealed } from '../packages/verification/seal.mjs';
import { VerificationTemplates } from '../packages/verification/templates.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Planner } from '../packages/reasoning/planner.mjs';
import { setBinding, SHADOW_KIND, KnowledgeRetrieval } from '../packages/knowledge/retrieval.mjs';
import { Store } from '../packages/storage/store.mjs';
import { Engine } from '../packages/orchestrator/engine.mjs';
import { Knowledge } from '../packages/knowledge/sources.mjs';

// 모델의 계획을 그대로 사용한다. 명령·변경 경로·검사 매핑은 시험 운영자가 고정한다.
export function validateFlowPlan(tasks, recipes) {
  assert.equal(tasks.length, recipes.length);
  for (const recipe of recipes) {
    const task = tasks.find(t => t.id === recipe.id);
    assert.ok(task, recipe.id);
    for (const key of ['projectId', 'kind', 'domain']) assert.equal(task[key], recipe[key], recipe.id + '.' + key);
    for (const key of ['allowedChanges', 'outputs', 'criteria', 'dependsOn', 'requiredCapabilities']) {
      assert.deepEqual([...task[key]].sort(), [...recipe[key]].sort(), recipe.id + '.' + key);
    }
    assert.ok(recipe.exclusions.every(path => task.exclusions.includes(path)), recipe.id + '.exclusions');
  }
}

export function flowGoal(goal, recipes, templates) {
  return [goal, '이 분석 단계는 계획 생성까지다. 후속 실행은 등록된 검증 계약과 위임 절차에 따라 구현·검증·로컬 반영까지 진행한다. 각 함수의 실행용 검증 계약은 verificationTemplates에 등록되어 있다. 다음은 시험 운영자가 확정한 인터페이스다. 각 작업에 node --test 및 해당 함수의 독립 검사(node checks/<id>.cjs, 결제는 세 함수 모두)를 사용한다. 업무 분해와 검증 계획을 작성하고 각 작업 goal에 해당 완료 조건의 입력·반환·예외와 경계값을 빠짐없이 포함한다.',
    '작업 ID는 검사 대상 함수명 그대로, 산출물은 각 ID에 -check를 붙인 하나다. requiredCapabilities는 code-agent:claude다. 각 구현은 해당 완료 조건만, 결제 통합은 모든 완료 조건을 담당한다. 구현은 서로 독립적이다.',
    '각 작업 verification과 개발 계획서(plan.json의 conventions)에 다음 master 확인 항목을 남긴다. 반영 동의 판단 전에 검사별 ID·종료 코드·결과 해시와 산출물 연결을 기록하고 로컬 커밋 후 동일 검사를 재실행하여 커밋과 결과를 대조한다. 외부 검사는 master만 실행하며 제품 테스트로 옮기지 않는다. 실행 전 통과를 기록하지 않는다.',
    ...templates.map(({ recipe }) => recipe.taskId + ' 검사 ' + recipe.checks.map(c => c.id).join(', ') +
      ' / 산출물 ' + recipe.artifacts.map(a => a.name + ' ← ' + a.checkId).join(', ')),
    'total은 함수인 원소도 TypeError로 거부하고 테스트한다. 로컬 반영과 원격 금지는 계획의 확인 항목으로 보존하며 수락 기준은 실행 가능한 테스트로 대조한다.',
    '모든 작업에서 다음 파일은 exclusions에 개별 경로로 넣는다. ' + recipes[0].exclusions.join(', '),
    ...recipes.map(t => t.projectId + ' ' + t.domain + ' ' + t.kind + ' ' + t.id + ' 허용 파일(allowedChanges에 아래 경로만 정확히 사용) ' + t.allowedChanges.join(', ')),
    'invoice-app 검증은 기존 prepare(node scripts/link-price-core.cjs)가 격리 트리의 무시 경로 node_modules/price-core를 같은 시험의 price-core로 연결한다. 두 작업 verification에 이 동작과 원본 변경 금지를 명시한다. 작업 ID와 산출물은 discount/discount-check, total/total-check, checkout/checkout-check다. 제공된 정책 근거를 확인하고 knowledge.items가 전달되는 비교 실행에서는 작업마다 해당 프로젝트 검증 문서의 ref를 knowledgeRefs에 하나 이상 인용한다. 확정 정책으로 승격하지 않고 업무 기준과 대조하는 참고 근거로만 사용한다. 없으면 지식 인용을 만들지 않는다.'].join('\n');
}

export async function planFlow({ root, store, mission, projects, recipes, templates, provider }) {
  const cli = resolve('../agent-knowledge/dist/src/cli/main.js');
  const config = join(root, 'sources.json'), db = join(root, 'knowledge.sqlite');
  writeFileSync(config, JSON.stringify({ schemaVersion: 1, database: { path: db }, sources: projects.map(p => ({
    id: p.id, project: p.id, path: p.path, ref: 'HEAD', include: ['POLICY.md', 'CALCULATION.md'], defaultKind: 'reference',
  })) }));
  execFileSync(process.execPath, [cli, 'index', '--config', config, '--db', db, '--quiet'], { windowsHide: true });
  const env = { MASTER_AGENT_KNOWLEDGE_CLI: cli, MASTER_AGENT_KNOWLEDGE_CONFIG: config, MASTER_AGENT_KNOWLEDGE_DB: db,
    MASTER_AGENT_KNOWLEDGE_RETRIEVAL_CONFIG: resolve('../agent-knowledge/config/retrieval.yaml') };
  const analyze = async (target, m, mode) => {
    for (const p of projects) setBinding(target, p.id, { mode, knowledgeProject: p.id });
    const registry = new VerificationTemplates(target);
    for (const template of templates) m = registry.register(m.id, template, m.revision);
    const planner = new Planner(target, { retrieval: new KnowledgeRetrieval(target, { env }) });
    const { analysis } = await planner.analyze(m.id, provider, { expectedRevision: m.revision });
    assert.equal(analysis.status, 'ready', JSON.stringify([mode, analysis.error, analysis.result?.issues]));
    validateFlowPlan(analysis.result.plan.tasks, recipes);
    return analysis;
  };
  // 비교 실행은 별도 DB에 보관해 배정·판단·검증을 중복 실행하지 않는다.
  const comparison = new Store(join(root, 'enabled.db'));
  let enabled;
  try {
    const engine = new Engine(comparison);
    for (const { id, name, path, domains, capabilities, constraints } of projects) {
      const p = engine.catalog.register({ id, name, path, domains, capabilities, constraints, currentPlans: [], references: ['sample-policy'] });
      new Knowledge(comparison).collect(id, { schemaVersion: 1, sources: [{ path: 'POLICY.md', kind: 'policy' }] }, p.revision);
    }
    const { goal, scope, criteria, taskNumber, mode } = mission;
    enabled = await analyze(comparison, engine.create({ goal, scope: { projectIds: scope.projectIds, groupIds: [] }, criteria, taskNumber, mode, requestKey: 'knowledge-comparison' }), 'enabled');
    assert.ok(enabled.knowledge?.bundleId && enabled.result.plan.tasks.every(t => t.knowledgeRefs?.length));
  } finally { comparison.close(); }
  const analysis = await analyze(store, mission, 'shadow');
  const shadow = store.need(SHADOW_KIND, 'ks:' + analysis.id);
  assert.equal(shadow.outcome, 'compared');
  assert.ok(!analysis.context.knowledge && projects.every(p => shadow.comparison.some(c => c.projectId === p.id && c.citedOverlap.includes('POLICY.md'))));
  return { analysisId: analysis.id, enabledAnalysisId: enabled.id, enabledItems: enabled.knowledge.items,
    citations: enabled.result.plan.tasks.map(t => ({ id: t.id, refs: t.knowledgeRefs })), shadow: shadow.comparison };
}

// 완료 판정과 별도로, 실제 영수증에 연결된 판단을 기준으로 검사 순서를 대조한다.
export function deliveryOrder(get, evidence) {
  assertSealed(evidence);
  const before = get('verification-run', evidence.verificationRunId);
  const after = get('delivery-run', evidence.delivery.runId);
  assertSealed(before);
  assertSealed(after);
  const receipt = after.details.receipt;
  const approval = get('delegation', receipt.delegation.decisionId);
  for (const record of [before, approval, after]) {
    assert.equal(record.missionId, evidence.missionId);
    assert.equal(record.attemptId, evidence.attemptId);
  }
  assert.equal(approval.target, receipt.id);
  assert.equal(approval.action, 'deliver');
  assert.equal(approval.verdict, 'approve');
  assert.equal(approval.state, 'applied');
  assert.equal(after.verificationRunId, before.id);
  assert.equal(after.details.commit, evidence.delivery.commit);
  assert.equal(after.after.head, evidence.delivery.commit);
  assert.equal(after.after.digest, evidence.tree.digest);
  assert.deepEqual(before.checks, evidence.checks);
  assert.deepEqual(after.checks.map(c => c.id), before.checks.map(c => c.id));
  for (const record of [before, after]) {
    assert.equal(record.state, 'verified');
    assert.ok(record.checks.length && record.checks.every(c => c.passed && c.exitCode === 0));
  }
  const times = [before.finishedAt, approval.recordedAt, approval.finishedAt, after.startedAt, after.finishedAt, evidence.at].map(Date.parse);
  assert.ok(times.every((time, index) => Number.isFinite(time) && (!index || time >= times[index - 1])));
  return { taskId: evidence.taskId, verification: before.id, approval: approval.id, delivery: after.id,
    commit: evidence.delivery.commit, checks: before.checks.map(c => c.id) };
}
