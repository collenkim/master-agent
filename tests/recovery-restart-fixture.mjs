import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verificationFixture } from './verification-fixture.mjs';
import { runnerOptions } from './recovery-restart-worker.mjs';
import { createInteractions } from '../packages/dashboard/interactions.mjs';
import { Recovery } from '../packages/orchestrator/recovery.mjs';
import { continueRequest, resetRequest, runRequest } from '../packages/orchestrator/requests.mjs';

async function prepare(t) {
  const f = verificationFixture(t), { store, mission: { id } } = f;
  const other = await f.dispatch('edit-two');
  await f.verify(other);
  await f.release(other);
  const attempt = await f.dispatch('edit-one');
  writeFileSync(join(f.projects[0].path, 'source.mjs'), 'export const value = 3;\n');
  await f.verify(attempt);
  f.states.one.resume = { code: 'ready' };
  await new Recovery(store).recover(id, attempt.id, f.host, { name: 'fixture', async generate({ context }) {
    return { data: { schemaVersion: 1, action: 'needs-context', category: 'unknown', summary: '확정 값 필요',
      cause: '값 미정', references: [context.failure.id], alternatives: ['2로 수정', '보류'], steps: [],
      question: '확정 값은?', recommendation: '2로 수정', uncertainties: ['값 확인'] } };
  } }, f.options('one'));
  store.put('target-request', { id, state: 'waiting', templatesRegistered: true, templates: [],
    goal: '복구 확인', targetId: 'one', targetType: 'project', projectIds: ['one', 'two'], provider: 'claude', createdAt: new Date().toISOString() });
  const inbox = createInteractions(store);
  inbox.observeMaster();
  const item = inbox.snapshot().items.find(i => i.handler === 'recovery');
  const body = { id: item.id, revision: item.revision, contentHash: item.contentHash, context: item.context,
    commandId: randomUUID(), action: 'answer', optionIds: [item.options[0].id], custom: '', resume: false };
  return { ...f, id, body, attempt };
}

export async function restart(t, stop) {
  const f = await prepare(t);
  const { root, states, body, id, attempt, store } = f;
  const child = spawnSync(process.execPath, [fileURLToPath(new URL('./recovery-restart-worker.mjs', import.meta.url)), '--restart-child'],
    { input: JSON.stringify({ root, states, body, id, stop }), encoding: 'utf8', windowsHide: true, timeout: 20000 });
  assert.equal(child.status, 73, child.error?.message ?? child.stderr);
  const answer = () => store.need('mission', id).recoveryAnswers[0];
  assert.equal(answer().commandId, body.commandId);
  assert.equal(answer().state, { queued: 'queued', inspected: 'inspecting', applied: 'reviewing', returned: 'reviewing' }[stop]);
  const request = () => store.need('target-request', id);
  if (stop === 'queued') continueRequest(store, id, request().revision);
  else resetRequest(store, id, request().revision, { confirm: true });
  const resume = () => runRequest(store, id, runnerOptions(root, states));
  const result = await resume();
  assert.equal(result.state, 'waiting', JSON.stringify(result.error));
  if (stop === 'applied') {
    assert.deepEqual(result.blockers, ['recovery-answer-unconfirmed']);
    assert.equal(result.error.commandId, body.commandId);
    assert.equal(answer().state, 'reviewing');
  } else {
    assert.equal(answer().state, 'reviewed');
    assert.equal(store.need('recovery-run', answer().reviewRunId).state, 'returned');
  }
  await createInteractions(store).respond(body);
  continueRequest(store, id, request().revision);
  const again = await resume();
  assert.deepEqual(again.blockers, result.blockers);
  assert.equal(readFileSync(join(root, 'applications.txt'), 'utf8'), attempt.id + '\n');
  assert.equal(store.need('mission', id).recoveryAnswers.length, 1);
  const tasks = f.engine.describe(id).progress.tasks;
  assert.equal(tasks.find(x => x.taskId === 'edit-two').status, 'completed');
  const current = tasks.find(x => x.taskId === 'edit-one');
  assert.equal(current.recoveryAnswer, answer().state);
  if (stop === 'applied') {
    assert.equal(current.nextAction, 'reconcile-recovery');
    assert.ok(current.guidance.includes(body.commandId));
  }
  return f;
}
