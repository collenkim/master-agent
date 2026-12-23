// 형제 저장소의 빌드가 필요한 명시적 통합 검사. 입력은 임시 저장소와 합성 문서뿐이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { doctor, incompatible } from '../packages/integration/doctor.mjs';
import { traceRequests } from '../packages/integration/trace.mjs';
import { knowledgeFixture } from '../../agent-knowledge/dist/tests/helpers.js';
import { searchV2, verifyReferences, getItemV2 } from '../../agent-knowledge/dist/src/index.js';
import { publicationFixture } from '../../agent-planning/dist/tests/planning-fixture.js';
import * as planning from '../../agent-planning/dist/src/index.js';
import * as review from '../../agent-review/dist/src/index.js';

const workspace = resolve(import.meta.dirname, '../..');
const cli = join(import.meta.dirname, 'integration.mjs');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, JSON.stringify(value));
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
for (const key of Object.keys(env)) {
  if (key === 'NODE_TEST_CONTEXT' || key.startsWith('PROJECT_DOCS_') ||
      ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'].includes(key)) delete env[key];
}
function temporary(t) {
  const root = mkdtempSync(join(tmpdir(), 'master-integration-'));
  t.after(() => {
    assert.equal(dirname(root), resolve(tmpdir()));
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}
function run(cwd, program, ...args) {
  return execFileSync(program, args, { cwd, env, encoding: 'utf8', windowsHide: true }).trim();
}
function traceFile(root, input, exit, ...args) {
  const file = join(root, 'input.json');
  write(file, input);
  const r = spawnSync(process.execPath, [cli, 'trace', file, ...args], { cwd: root, env, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, exit, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /PRIVATE|사용자가 자신의 주문|검증된 문서/);
  return JSON.parse(r.stdout);
}

test('필수 계약과 지원 버전을 확인하고 다른 도구의 정상 결과로 누락을 덮지 않는다', t => {
  const result = doctor();
  assert.equal(result.status, 'PASS', JSON.stringify(result.checks));
  assert.equal(result.checks.length, 5);
  assert.deepEqual(incompatible('agent-planning', { ...planning.capabilities, resultVersions: [1] }), ['resultVersions.v2']);
  assert.deepEqual(incompatible('agent-review', { ...review.capabilities, codeAgentScopes: ['plan-review'] }), ['implementation-review']);
  assert.deepEqual(incompatible('project-template-framework', { schema: 'project-docs.capabilities', schemaVersion: 1 }), ['consumers.v1']);
  assert.ok(incompatible('agent-knowledge', { schema: 'agent-knowledge.capabilities', schemaVersion: 1 }).includes('search.v2'));
  const root = temporary(t);
  const dir = join(root, 'agent-review');
  mkdirSync(dir);
  write(join(dir, 'package.json'), { name: 'agent-review', dependencies: {}, engines: { node: '>=24' } });
  const missing = doctor(['agent-review', 'agent-planning'], root);
  assert.equal(missing.status, 'FAIL');
  assert.deepEqual(missing.checks.map(c => c.code), ['build', 'checkout']);
  assert.throws(() => doctor(['../invalid']), /usage/);
});

function example(t, runId) {
  const { request, draft, inputPolicy } = publicationFixture(t);
  const response = planning.verifyDraft(request, draft, inputPolicy);
  const example = name => json(join(workspace, 'agent-review/examples/v2', name + '.json'));
  const req = example('request'), result = example('result');
  req.criteria = [{ id: 'AC-R1-1', description: '본인의 주문 취소 조건' }];
  result.checkedCriteria = ['AC-R1-1'];
  result.inputHash = review.requestHash(req);
  const links = [{ run: runId, requirement: 'R1' }];
  const history = [{ project: 'policy', consumer: request.projectId, doc: 'Cancel', field: 'rule.ownerOnly',
    run: runId, latest: true, state: 'SAME' }];
  return { schema: 'master-agent.integration-input', schemaVersion: 1,
    consumers: { schema: 'project-docs.consumers', schemaVersion: 1, status: 'PASS', history },
    plans: [{ request, response, links }], reviews: [{ planRequestId: request.requestId, request: req, response: result }] };
}

test('요청별 실패와 누락은 원인만 남기고 타 프로젝트·시도·결과의 혼입을 거부한다', t => {
  const root = temporary(t);
  const data = example(t, 'run-1');
  const [plan] = data.plans, [r] = data.reviews;
  assert.equal(traceFile(root, data, 0, r.request.requestId).status, 'UNCHANGED');
  assert.equal(traceFile(root, data, 2, 'missing').code, 'request-not-found');
  const change = mutate => { const copy = structuredClone(data); mutate(copy); return copy; };
  assert.equal(traceFile(root, change(d => d.reviews[0].request.binding.upstream.attemptId = 'other'), 2).code, 'review-binding');
  assert.equal(traceFile(root, change(d => d.consumers.history[0].consumer = 'other'), 2).code, 'consumer-mismatch');
  assert.equal(traceFile(root, change(d => d.plans.push(plan)), 2).code, 'duplicate-request');
  assert.equal(traceFile(root, change(d => d.consumers.schemaVersion++), 2).code, 'consumers-contract');
  const wrong = traceRequests(change(d => d.reviews[0].response.requestId = 'another'));
  assert.equal(wrong.chains[0].reviews[0].code, 'review-result-invalid');
  assert.equal(traceRequests(change(d => d.plans[0].links[0].run = 'unknown')).status, 'INCOMPLETE');
  assert.equal(traceRequests(change(d => d.consumers.history[0].state = 'UNKNOWN')).status, 'INCOMPLETE');
  assert.equal(traceRequests(change(d => d.plans[0].response.trace = [])).status, 'INCOMPLETE');
  const taskIssue = { kind: 'duplicate-owner', taskId: 'T2' };
  plan.response = { status: 'error', code: 'planning-reference-invalid', taskIssue, message: 'PRIVATE' };
  r.response = null;
  const failed = traceFile(root, data, 1, plan.request.binding.upstream.missionId);
  assert.equal(failed.status, 'INCOMPLETE');
  assert.deepEqual(failed.chains[0].plan.taskIssue, taskIssue);
  assert.equal(failed.chains[0].plan.code, 'planning-reference-invalid');
  assert.equal(failed.chains[0].plan.correlation, 'caller');
  assert.equal(failed.chains[0].reviews[0].status, 'NOT_RUN');
  plan.response.requestId = 'wrong-id';
  assert.equal(traceFile(root, data, 2).code, 'error-binding');
});

test('누락된 연결을 명시하고 독립된 재검증 대상과 조회 범위를 보존한다', t => {
  const data = example(t, 'original');
  const first = data.consumers.history[0];
  first.state = 'CHANGED';
  data.consumers.history.push({ ...first, consumer: 'other', run: 'other-run' });
  const full = traceRequests(data);
  assert.equal(full.status, 'INCOMPLETE');
  assert.equal(full.reverify.length, 1);
  assert.equal(full.issues[0].code, 'unlinked-consumption');
  assert.equal(traceRequests(data, data.plans[0].request.requestId).status, 'REVERIFY');
  const r = data.reviews[0];
  r.request.criteria[0].id = 'independent';
  r.response.checkedCriteria = ['independent'];
  r.response.inputHash = review.requestHash(r.request);
  const scoped = traceRequests(data, r.request.requestId);
  assert.equal(scoped.status, 'REVERIFY');
  assert.equal(scoped.reverify[0].reviews[0].scope, 'review');
  assert.deepEqual(scoped.reverify[0].reviews[0].criteria, []);
});

// 서명된 전달 이력 → 검색 근거 → 계획·리뷰 → 정책 변경 이후에도 남은 이전 계획.
test('소유자 정책이 바뀌면 이전 전달값에 연결된 작업과 테스트, 리뷰를 찾는다', t => {
  const root = temporary(t);
  const cwd = join(root, 'design-docs');
  const docs = (...args) => JSON.parse(run(args[0] === 'init' ? root : cwd, process.execPath,
    join(workspace, 'project-template-framework/cli.cjs'), ...args));
  docs('init', 'design-docs', '--profile', 'basic');
  const config = join(cwd, 'docs.yaml');
  write(config, { ...json(config), ruleFields: ['ownerOnly'] });
  mkdirSync(join(cwd, 'src/policy'), { recursive: true });
  const consume = ownerOnly => {
    write(join(cwd, 'src/policy/Cancel.json'), { id: 'Cancel', kind: 'policy', domain: 'orders',
      title: '주문 취소', purpose: '주문 취소 권한', owner: 'fixture', status: 'approved', refs: [], rule: { ownerOnly } });
    run(cwd, 'git', 'add', '--', '.');
    run(cwd, 'git', '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'policy ' + ownerOnly);
    const artifact = docs('build').id;
    assert.equal(docs('verify', '--artifact', artifact).status, 'PASS');
    return docs('consume', '--artifact', artifact, '--consumer', 'sample-project', '--doc', 'Cancel', '--field', 'rule.ownerOnly');
  };
  const first = consume(true);
  assert.equal(first.value, true);
  const k = knowledgeFixture(t, [{ id: 'sample-project', files: {
    'docs/basis.md': '# 근거\n\n정책 전달 ' + first.record.run + '\n',
    'docs/owner.md': '### `CANCEL` 주문취소권한\n- 상태: 확정\n- 근거: docs/basis.md\n\n본인 주문만 취소한다. ' + first.record.run + '\n',
  } }]);
  k.index();
  const scope = { projects: ['sample-project'] };
  const query = { profile: 'master', scope, responseVersion: 2 };
  const { items } = searchV2(k.context, { ...query, query: '주문취소권한', filters: { statuses: ['confirmed_policy'] } });
  assert.deepEqual(items.map(row => row.key), ['CANCEL']);
  const [{ ref, id }] = items;
  const [check] = verifyReferences(k.context, { profile: 'master', scope, references: [ref] }).results;
  assert.equal(check.reference.verdict, 'intact');
  assert.equal(check.current.knowledge.confirmed, true);
  const { item } = getItemV2(k.context, { ...query, id, expect: { itemSha256: ref.itemSha256 } });
  assert.ok(item.content.includes(first.record.run));
  const data = example(t, first.record.run);
  data.consumers = docs('consumers');
  assert.equal(traceFile(root, data, 0).status, 'UNCHANGED');
  const next = consume(false);
  assert.notEqual(next.record.run, first.record.run);
  data.consumers = docs('consumers');
  assert.equal(data.consumers.impact.decision, 'UNCHANGED');
  const changed = traceFile(root, data, 1);
  assert.equal(changed.status, 'REVERIFY');
  assert.equal(changed.reverify.length, 1);
  const [target] = changed.reverify;
  assert.equal(target.run, first.record.run);
  assert.equal(target.latest, false);
  assert.equal(target.state, 'CHANGED');
  assert.deepEqual(target.tasks, ['T1']);
  assert.deepEqual(target.tests, ['TC-1']);
  assert.deepEqual(target.reviews[0].criteria, ['AC-R1-1']);
  assert.equal(target.reviews[0].requestId, data.reviews[0].request.requestId);
  assert.deepEqual(traceFile(root, data, 1), changed);
  data.consumers.history.find(row => row.run === first.record.run).state = 'REMOVED';
  assert.equal(traceRequests(data).reverify[0].state, 'REMOVED');
});
