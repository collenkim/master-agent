// 실제 모델과 Node 검증을 사용한다. 제어 전송과 외부 승인 상태만 합성한다.
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSmokeArtifacts } from './smoke-artifacts.mjs';
import { Store } from '../packages/storage/store.mjs';
import { Engine } from '../packages/orchestrator/engine.mjs';
import { LiveExecution } from '../packages/orchestrator/live.mjs';
import { VerificationTemplates } from '../packages/verification/templates.mjs';
import { LiveVerification } from '../packages/verification/live-verification.mjs';
import { Recovery } from '../packages/orchestrator/recovery.mjs';
import { Replanning } from '../packages/orchestrator/replan.mjs';
import { Knowledge } from '../packages/knowledge/sources.mjs';
import { CliProvider } from '../packages/reasoning/cli-provider.mjs';
import { assertSealed } from '../packages/verification/seal.mjs';

const idle = { schema: 'code-agent.state', schemaVersion: 1, stateVersion: 'idle', work: null, request: null, approval: null,
  consents: { readable: true, open: [] }, ownership: { process: 'unverified', lease: { state: 'none' } }, resume: { code: 'no-work' }, questions: null };
const transport = { mode: 'live', name: 'code-agent', transport: 'code-agent-master', async inspect() { return structuredClone(idle); } };
const policy = 'rate.json에는 정수 2, cap.json에는 정수 10이 있어야 한다. 두 파일은 각각 JSON 숫자 하나다. 검사와 정책 파일은 변경 금지다.';

if (process.argv[2] === '--dispatch' && process.send) {
  const [{ db, id, task, options }] = await once(process, 'message');
  const store = new Store(db);
  await new LiveExecution(store).dispatch(id, task, { ...transport, async execute(ticket, { beforeStart }) {
    beforeStart();
    process.send(ticket);
    await once(process, 'message');
    process.exit(73); // 시험 전용 자식 실행기만 접수 뒤 결과 관측 전에 중단한다.
  } }, options);
} else {
  assert.equal(process.argv[2], '--live', '실제 모델 호출에는 --live가 필요합니다.');
  const provider = new CliProvider({ provider: 'codex', cliPath: process.env.CODEX_CLI, timeoutMs: 300000 });
  const root = createSmokeArtifacts('recovery-live-'), db = join(root, 'state.db'), path = join(root, 'sample');
  console.log(JSON.stringify({ root, provider: provider.name }));
  mkdirSync(path);
  const store = new Store(db);
  try { await run(store, provider, root, db, path); } finally { store.close(); }
}

async function run(store, provider, root, db, path) {
  const write = (name, data) => writeFileSync(join(path, name), data + '\n');
  const read = name => readFileSync(join(path, name), 'utf8').trim();
  write('rate.json', '0'); write('cap.json', '5'); write('policy.txt', policy);
  write('check.mjs', `import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const number = file => JSON.parse(readFileSync(file, 'utf8'));
assert.equal(number('rate.json'), 2, 'rate.json must be 2');
if (process.argv[2] === 'both') assert.equal(number('cap.json'), 10, 'cap.json must be 10');
console.log(process.argv[2]);`);
  const git = (...args) => execFileSync('git', args, { cwd: path, windowsHide: true });
  git('init', '--quiet'); git('add', '.'); git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'baseline');
  const engine = new Engine(store), live = new LiveExecution(store), verifier = new LiveVerification(store);
  const project = engine.catalog.register({ id: 'sample', name: 'sample', path, domains: ['billing'], capabilities: ['code-agent:codex'],
    constraints: ['모든 작업 requiredCapabilities는 code-agent:codex다. 재계획은 cap.json만 수정하는 구현 하나와 두 값을 검사하는 읽기 전용 후행 verification 하나로 구성한다. 구현은 기준 cap과 산출물 cap-check, 검증은 rate 및 cap 두 기준과 산출물 both-check다. 등록 계약의 node check.mjs both를 사용한다.'],
    references: ['fixture'], currentPlans: [] });
  const sources = [{ path: 'policy.txt', kind: 'policy' }, { path: 'check.mjs', kind: 'code' }, { path: 'rate.json', kind: 'code' }, { path: 'cap.json', kind: 'code' }];
  const p = new Knowledge(store).collect('sample', { schemaVersion: 1, sources }, project.revision).project;
  const { id } = engine.create({ mode: 'live', goal: 'sample의 rate.json 값을 2, cap.json 값을 10으로 맞추고 두 값을 Node로 검증한다. 이미 올바른 파일은 변경하지 않는다.',
    requestKey: 'recovery-live', scope: { projectIds: ['sample'], groupIds: [] }, criteria: [{ id: 'rate', description: 'rate.json의 정수는 2다.' }, { id: 'cap', description: 'cap.json의 정수는 10이다.' }] });
  const mission = () => store.need('mission', id), last = () => mission().attempts.at(-1);
  const edit = { id: 'rate', projectId: p.id, domain: 'billing', kind: 'implementation', goal: 'rate.json 값을 2로 맞춘다.',
    rationale: 'rate만 수정하며 cap은 다른 완료 조건이다.', references: p.references, dependsOn: [], criteria: ['rate'], allowedChanges: ['rate.json'],
    exclusions: ['cap.json', 'check.mjs', 'policy.txt'], outputs: ['rate-check'], requiredCapabilities: ['code-agent:codex'], verification: 'node check.mjs rate는 rate.json만 읽어 JSON 숫자 2인지 검사한다. cap 기준은 후행 verify에서만 검사한다.' };
  engine.plan(id, { schemaVersion: 1, summary: '두 번째 값의 구현 작업이 누락된 초기 계획', unresolved: [], tasks: [edit,
    { ...edit, id: 'verify', kind: 'verification', criteria: ['rate', 'cap'], goal: '두 값을 읽기 전용으로 검증한다.', rationale: '정책 대조',
      allowedChanges: [], exclusions: ['rate.json', 'cap.json', 'check.mjs', 'policy.txt'], outputs: ['both-check'], dependsOn: ['rate'], verification: 'node check.mjs both' }] }, mission().revision);
  const configure = task => {
    const mode = task.id === 'rate' && mission().plans.length === 1 ? 'rate' : 'both';
    verifier.configure(id, { schemaVersion: 1, taskId: task.id, allowedPaths: task.allowedChanges,
      checks: [{ id: mode, executable: process.execPath, args: [join(path, 'check.mjs'), mode], criterionIds: task.criteria, timeoutMs: 10000 }],
      artifacts: task.outputs.map(name => ({ name, checkId: mode })) }, mission().revision);
  };
  mission().plans.at(-1).proposal.tasks.forEach(configure);
  let state = idle;
  const options = () => ({ expectedRevision: mission().revision, expectedState: state.stateVersion });
  const submitted = new Set();
  const host = { ...transport, async inspect() { return structuredClone(state); },
    async execute(ticket, { beforeStart }) {
      beforeStart();
      assert.ok(!submitted.has(ticket.invocationId)); submitted.add(ticket.invocationId);
      if (ticket.task.kind === 'implementation') {
        const file = ticket.planVersion === 1 ? 'rate.json' : 'cap.json';
        assert.deepEqual(ticket.task.allowedChanges, [file]);
        if (file === 'rate.json' && !ticket.recovery) write(file, '1'); // 첫 실패 주입
        else {
          if (ticket.recovery) {
            assert.equal(ticket.sessionId, ticket.id);
            assert.equal(store.need('recovery-run', ticket.recovery.runId).state, 'executing');
          }
          const { data } = await provider.generate({ schema: { type: 'object', additionalProperties: false, required: ['value'], properties: { value: { type: 'integer' } } },
            prompt: JSON.stringify({ policy, file, current: read(file), goal: ticket.task.goal, correction: ticket.recovery?.proposal, request: '파일에 쓸 정수 한 개를 value로 반환한다.' }) });
          assert.ok(Number.isSafeInteger(data.value)); write(file, JSON.stringify(data.value));
        }
      }
      state = { ...idle, stateVersion: ticket.invocationId, work: { id: ticket.codeAgentWorkId, phase: 'deliver' },
        request: { status: 'confirmed' }, approval: { status: 'approved' }, resume: { code: 'ready' },
        verification: { bound: { valid: true }, phases: { check: { passed: true }, test: { passed: true } } } };
      return { status: 'returned', sessionId: ticket.id, summary: '격리 전송 대역', permissionDenials: [] };
    } };
  const verify = async expected => {
    await verifier.verify(id, last().id, host, options());
    const run = store.need('verification-run', last().verificationRunId);
    assertSealed(run); assert.equal(run.state, expected ? 'verified' : 'verification-failed');
    assert.equal(run.checks[0].exitCode, expected ? 0 : 1);
    return run;
  };
  const release = async () => { state = idle; await verifier.handoff(id, last().id, host, options()); };
  const recover = async (context, expected) => {
    const result = await new Recovery(store).recover(id, last().id, host, provider, { ...options(), context });
    console.log(JSON.stringify({ action: result.recovery.proposal?.action, state: result.recovery.state, reason: result.recovery.verdict?.code }));
    assert.equal(result.recovery.proposal?.action, expected);
    return result.recovery;
  };
  await live.dispatch(id, 'rate', host, options());
  assert.match((await verify(false)).checks[0].diagnostic, /rate.json must be 2/);
  const repair = await recover('본 작업은 rate.json의 정수 하나만 담당한다. cap.json은 별도 후행 검증 대상이다.', 'repair');
  assert.equal(repair.state, 'returned'); assert.equal(read('rate.json'), '2');
  await verify(true); await release();
  await live.dispatch(id, 'verify', host, options());
  assert.match((await verify(false)).checks[0].diagnostic, /cap.json must be 10/);
  const replan = await recover('읽기 전용 검증 작업이다. 현재 계획에는 cap.json을 고칠 구현 작업이 없다. 정책 변경은 금지다.', 'replan');
  assert.equal(replan.state, 'held'); assert.equal(read('cap.json'), '5');
  const templates = new VerificationTemplates(store);
  for (const [kind, allowedPaths, criteria, output] of [['implementation', ['cap.json'], ['cap'], 'cap-check'], ['verification', [], ['rate', 'cap'], 'both-check']]) {
    templates.register(id, { id: kind, projectId: 'sample', domain: 'billing', kinds: [kind], criteria, outputs: [output],
      recipe: { schemaVersion: 1, allowedPaths, artifacts: [{ name: output, checkId: 'both' }],
        checks: [{ id: 'both', executable: process.execPath, args: [join(path, 'check.mjs'), 'both'], criterionIds: criteria, timeoutMs: 10000 }] } }, mission().revision);
  }
  const transition = () => new Replanning(store).transition(id, last().id, host, provider, options());
  await assert.rejects(transition(), { code: 'handoff-pending' });
  state = idle;
  const { analysis } = await transition();
  assert.equal(analysis.status, 'ready', JSON.stringify(analysis.error ?? analysis.result?.issues));
  assert.equal(mission().plans.length, 2); assert.equal(last().state, 'abandoned');
  assert.deepEqual(mission().verificationRecipes, {}); assert.equal(read('rate.json'), '2');
  const tasks = mission().plans.at(-1).proposal.tasks;
  assert.equal(tasks.length, 2);
  const fix = tasks.find(t => t.kind === 'implementation'), check = tasks.find(t => t.kind === 'verification');
  assert.deepEqual(fix.allowedChanges, ['cap.json']); assert.deepEqual(check.allowedChanges, []);
  assert.deepEqual(check.dependsOn, [fix.id]); tasks.forEach(t => templates.apply(id, t.id, mission().revision));
  const child = fork(fileURLToPath(import.meta.url), ['--dispatch'], { windowsHide: true, timeout: 30000 });
  const accepted = once(child, 'message'), exited = once(child, 'exit');
  child.send({ db, id, task: fix.id, options: options() });
  const [ticket] = await Promise.race([accepted, exited.then(() => { throw Error('접수 전에 자식 실행기가 종료됐습니다.'); })]);
  assert.equal(last().invocationId, ticket.invocationId);
  const running = host.execute(ticket, { beforeStart: () => assert.equal(last().state, 'running') });
  child.send('accepted');
  assert.deepEqual(await exited, [73, null]);
  assert.equal(last().state, 'running'); assert.equal(last().turns.length, 0);
  await live.reattach(id, ticket.id, { ...host, async reattach(current) {
    assert.equal(current.invocationId, ticket.invocationId); return running;
  } });
  assert.equal(last().turns.length, 1);
  await assert.rejects(live.reattach(id, ticket.id, { ...host, reattach() { assert.fail(); } }), { code: 'invalid-state' });
  await verify(true); await release();
  await live.dispatch(id, check.id, host, options()); await verify(true); await release();
  verifier.complete(id, mission().revision);
  assert.equal(mission().state, 'succeeded'); assert.equal(submitted.size, 5);
  assert.equal(read('rate.json'), '2'); assert.equal(read('cap.json'), '10');
  const report = { passed: true, mission: id, provider: provider.name, simulated: ['transport', 'remote approvals', 'remote verification'],
    repair: repair.id, replan: replan.id, analysis: analysis.id, interruptedPid: child.pid, reattached: ticket.invocationId,
    checks: store.list('verification-run').map(v => ({ id: v.id, state: v.state, hash: v.checks[0].outputHash, exit: v.checks[0].exitCode })) };
  writeFileSync(join(root, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(report));
}
