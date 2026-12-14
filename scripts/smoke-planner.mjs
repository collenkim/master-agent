import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import assert from 'node:assert/strict';
import { Store } from '../packages/storage/store.mjs';
import { Engine } from '../packages/orchestrator/engine.mjs';
import { Knowledge } from '../packages/knowledge/sources.mjs';
import { Planner } from '../packages/reasoning/planner.mjs';
import { CliProvider } from '../packages/reasoning/cli-provider.mjs';
import { createSmokeArtifacts } from './smoke-artifacts.mjs';

const { values } = parseArgs({ options: { provider: { type: 'string' }, 'ai-cli': { type: 'string' }, model: { type: 'string' } } });
const provider = new CliProvider({ provider: values.provider, cliPath: values['ai-cli'], model: values.model });
const root = createSmokeArtifacts('ai-smoke-'), project = join(root, 'project');
mkdirSync(project, { recursive: true });
const policy = [
  '# 소계 기능 정책',
  '이 프로젝트는 invoice 도메인의 소계 계산을 담당한다. 현재 subtotal 함수는 음수를 허용하는 결함이 있다.',
  '유한한 수인 가격과 수량 중 하나라도 음수이면 RangeError를 던진다. 둘 다 0 이상이면 곱을 반환한다.',
  'simulation은 모의 실행 기능이다. 이 예제에서는 실제 실행용 계약을 등록하지 않는다.',
  '모의 검증 범위는 subtotal.mjs 하나다. negative-input 검증 결과는 subtotal-check로 기록한다.',
  '입력 (-1, 2), (2, -1), (-1, -1)은 RangeError, (0, 2)는 0, (2, 3)은 6이어야 한다.',
].join('\n') + '\n';
const code = 'export function subtotal(price, quantity) { return price * quantity; }\n';
writeFileSync(join(project, 'POLICY.md'), policy); writeFileSync(join(project, 'subtotal.mjs'), code);
const store = new Store(join(root, 'state.db'));
try {
  const engine = new Engine(store), knowledge = new Knowledge(store);
  engine.catalog.register({ id: 'invoice', name: '소계 계산 예제', path: project, domains: ['invoice'], capabilities: ['simulation'],
    constraints: ['실제 파일 수정 금지: 계획 생성만', '구현 작업의 allowedChanges에는 설명 없이 정확한 상대 경로 subtotal.mjs 하나만 넣는다. 검증 작업은 읽기 전용이다.'],
    currentPlans: [], references: ['fixture-policy@1'] });
  knowledge.collect('invoice', { schemaVersion: 1, sources: [{ path: 'POLICY.md', kind: 'policy' }, { path: 'subtotal.mjs', kind: 'code' }] }, 1);
  const m = engine.create({ goal: 'subtotal.mjs의 소계 함수가 가격 또는 수량이 음수이면 RangeError를 던지도록 수정하고 정책의 예시로 모의 검증하는 계획을 세워줘. 실제 실행은 범위 밖이다.', requestKey: 'smoke', mode: 'simulation',
    scope: { projectIds: ['invoice'], groupIds: [] }, criteria: [{ id: 'negative-input', description: '가격 또는 수량이 음수이면 RangeError를 던지고 0 이상이면 기존 곱을 유지한다.' }] });
  console.log(JSON.stringify({ stage: 'analyzing', provider: provider.name, missionId: m.id, database: join(root, 'state.db') }));
  const result = await new Planner(store).analyze(m.id, provider, { expectedRevision: m.revision });
  assert.equal(result.mission.state, 'planned', JSON.stringify({ status: result.analysis.status, error: result.analysis.error, issues: result.analysis.result?.issues }));
  const tasks = result.analysis.result.plan.tasks;
  assert.ok(tasks.some(t => t.kind === 'implementation' && t.criteria.includes('negative-input') && t.allowedChanges.includes('subtotal.mjs')));
  assert.ok(tasks.every(t => t.allowedChanges.every(path => t.kind === 'implementation' && path === 'subtotal.mjs')));
  assert.ok(tasks.some(t => ['verification', 'integration'].includes(t.kind) && t.criteria.includes('negative-input') && t.outputs.includes('subtotal-check')));
  assert.equal(readFileSync(join(project, 'POLICY.md'), 'utf8'), policy);
  assert.equal(readFileSync(join(project, 'subtotal.mjs'), 'utf8'), code);
  const report = { passed: true, provider: provider.name, requestedModel: provider.model, missionId: m.id, analysisId: result.analysis.id,
    status: result.mission.state, passes: result.analysis.passes.length, taskCount: result.mission.tasks.length, projectUnchanged: true,
    database: join(root, 'state.db'), plan: result.analysis.result.plan };
  writeFileSync(join(root, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, plan: undefined }));
} finally { store.close(); }
