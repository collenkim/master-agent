import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ControlClient } from '../packages/code-agent-adapter/control.mjs';
import { recoverTaskBranches } from '../packages/verification/task-branch.mjs';
import { branchFixture } from './task-branch-fixture.mjs';

const dist = resolve(process.env.CODE_AGENT_DIST ?? fileURLToPath(new URL('../../code-agent/dist', import.meta.url)));
const cliPath = join(dist, 'agent/cli.js');
const options = { skip: !existsSync(cliPath) && 'code-agent dist 없음' };

// 임시 Git 저장소만 사용한다. 제어자·완료 실행·반영 영수증은 합성하고 송수신은 실제 CLI로 검사한다.
function fixture(t) {
  const f = branchFixture(t), controller = 'fixture', tokenFile = join(f.root, 'fixture.token');
  for (const name of ['CODE_AGENT_HOME', 'CODE_AGENT_RELEASE_HOME']) {
    const before = process.env[name];
    process.env[name] = join(f.root, name);
    t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
  }
  f.git('config', 'core.logAllRefUpdates', 'true');
  const require = createRequire(import.meta.url);
  const { masterEnable } = require(join(dist, 'agent/master/admin.js'));
  const { withInteraction } = require(join(dist, 'agent/tty.js'));
  const store = require(join(dist, 'agent/master/store.js'));
  withInteraction({ confirm: () => ({ channel: 'tty', verified: true, detail: '시험용 연결' }), ask: () => 'n' },
    () => masterEnable(f.path, { controller, tokenOut: tokenFile }));
  const client = new ControlClient({ cliPath, projectPath: f.path, controller, tokenFile, generation: 1, retries: 0 });
  function delivery(name) {
    const workId = 'MA-' + name, runId = 'run-' + name, sessionId = 'session-' + name, at = new Date().toISOString();
    const dir = join(f.path, '.code-agent', 'approvals', workId);
    mkdirSync(dir, { recursive: true });
    const receipt = { id: 'receipt-' + name, action: 'deliver', status: 'this-commit', createdAt: at,
      preparedSession: { host: 'claude', id: sessionId }, observed: [{ choices: ['반영'] }] };
    writeFileSync(join(dir, 'consents.jsonl'), JSON.stringify(receipt) + '\n');
    f.git('add', '-f', '.code-agent/approvals/' + workId + '/consents.jsonl');
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', name);
    const commit = f.git('rev-parse', 'HEAD');
    const links = { missionId: f.mission.id, taskId: name };
    store.writeWorkBinding(f.path, { workId, controller, runId, runs: [runId], links, boundAt: at });
    store.writeRunRecord(f.path, { version: 1, runId, controller, generation: 1, workId, sessionId, links, state: 'completed',
      commandId: 'submit-' + name, acceptedAt: at, finishedAt: at, updatedAt: at, history: [] });
    return { taskNumber: 'TASK-42', workId, commit };
  }
  return { ...f, client, delivery, receiver: store, live: { client: () => client } };
}

test('실제 수신자가 생성 후 유실된 응답을 재생하고 최신 반영까지만 전진한다', options, async t => {
  const f = fixture(t), a = f.delivery('a');
  f.handoff('a', a.commit);
  const lost = { client: () => ({ async result(type, args) {
    const result = await f.client.result(type, args);
    if (type === 'task-branch') throw Object.assign(new Error('응답 유실'), { code: 'control-unavailable' });
    return result;
  } }) };
  const [first] = await recoverTaskBranches(f.store, f.mission.id, lost);
  assert.equal(first.state, 'pending', first.reason);
  assert.equal(f.git('rev-parse', 'task/TASK-42'), a.commit);
  const [again] = await recoverTaskBranches(f.store, f.mission.id, f.live);
  assert.equal(again.state, 'completed', again.reason);
  assert.equal(again.commandId, first.commandId);
  assert.equal(f.client.lastResponse.replayed, true);
  const b = f.delivery('b');
  f.handoff('b', b.commit);
  const [latest] = await recoverTaskBranches(f.store, f.mission.id, f.live);
  assert.equal(latest.state, 'completed', latest.reason);
  assert.equal(f.git('rev-parse', 'task/TASK-42'), b.commit);
  await assert.rejects(f.client.result('task-branch', { commandId: first.commandId, payload: b }), { controlCode: 'conflict' });
  await assert.rejects(f.client.result('task-branch', { commandId: 'back', payload: a }), { controlCode: 'conflict' });
  assert.equal(f.git('rev-parse', 'task/TASK-42'), b.commit);
});

test('실제 동시 제출과 ref 갱신 직후 중단은 적용 횟수를 늘리지 않는다', options, async t => {
  const f = fixture(t), payload = f.delivery('a'), args = { commandId: 'once', payload };
  const responses = await Promise.all([1, 2].map(() => f.client.request('task-branch', args)));
  assert.equal(responses.filter(r => r.replayed).length, 1);
  const record = f.receiver.readCommand(f.path, 'once');
  f.receiver.writeCommand(f.path, { ...record, status: 'received', response: null });
  assert.equal((await f.client.request('task-branch', args)).replayed, true);
  assert.equal(f.receiver.readCommand(f.path, 'once').status, 'accepted');
  assert.equal(f.git('reflog', 'show', '--format=%H', 'task/TASK-42'), payload.commit);
  const b = f.delivery('b');
  const results = await Promise.allSettled([payload, b].map(p => f.client.result('task-branch', { commandId: 'race-' + p.workId, payload: p })));
  assert.equal(results[1].status, 'fulfilled');
  if (results[0].status === 'rejected') assert.equal(results[0].reason.controlCode, 'conflict');
  assert.equal(f.git('rev-parse', 'task/TASK-42'), b.commit);
});

test('실제 수신자는 세대·입력·작업 근거 불일치와 사용 중인 브랜치를 거부한다', options, async t => {
  const f = fixture(t), a = f.delivery('a'), b = f.delivery('b');
  const reject = (commandId, payload, controlCode) => assert.rejects(f.client.result('task-branch', { commandId, payload }), { controlCode });
  f.client.generation = 2;
  await reject('stale', a, 'fenced');
  f.client.generation = 1;
  await reject('ref', { ...a, taskNumber: '../master' }, 'invalid-request');
  await reject('suffix', { ...a, taskNumber: 'bad.lock' }, 'invalid-request');
  await reject('short', { ...a, commit: a.commit.slice(0, 7) }, 'invalid-request');
  await reject('unknown', { ...a, workId: 'unbound' }, 'scope-exceeded');
  await reject('wrong', { ...a, commit: b.commit }, 'invalid-state');
  assert.equal(f.git('branch', '--list', 'task/*'), '');
  f.git('branch', 'task/TASK-42', a.commit);
  f.git('worktree', 'add', '-q', join(f.root, 'other'), 'task/TASK-42');
  await reject('checked-out', b, 'conflict');
  assert.equal(f.git('rev-parse', 'task/TASK-42'), a.commit);
  f.git('symbolic-ref', 'refs/heads/task/alias', 'refs/heads/task/TASK-42');
  await reject('alias', { ...b, taskNumber: 'alias' }, 'conflict');
  assert.equal(f.git('rev-parse', 'task/TASK-42'), a.commit);
  assert.equal(f.git('rev-parse', 'HEAD'), b.commit);
});
