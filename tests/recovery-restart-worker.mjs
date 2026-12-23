import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../packages/storage/store.mjs';
import { continueRequest, runRequest } from '../packages/orchestrator/requests.mjs';
import { createInteractions } from '../packages/dashboard/interactions.mjs';
import { verificationHost } from './verification-fixture.mjs';

export function runnerOptions(root, states, stop) {
  const host = verificationHost(states);
  const { execute, inspect } = host;
  host.inspect = async (...args) => {
    const remote = await inspect(...args);
    if (stop === 'inspected') process.exit(73);
    return remote;
  };
  host.execute = async (ticket, options) => {
    assert.equal(ticket.sessionId, 'fixture-session');
    const result = await execute(ticket, options);
    appendFileSync(join(root, 'applications.txt'), ticket.id + '\n');
    if (stop === 'applied') process.exit(73);
    return result;
  };
  const provider = { name: 'fixture', async generate({ context }) {
    assert.equal(context.supplemental, '2로 수정');
    return { data: { schemaVersion: 1, action: 'repair', category: 'implementation',
      summary: '값 수정', cause: '검증 오류', references: [context.failure.id],
      alternatives: ['수정', '조사'], steps: [{ instruction: '2로 수정', paths: ['source.mjs'], references: [context.failure.id] }],
      question: '', recommendation: '', uncertainties: [] } };
  } };
  return { host, provider, workflow: { async run() { return { blockers: [] }; } } };
}

// 부모가 만든 임시 DB에만 접속한다. 종료 코드는 의도한 중단과 예외를 구분한다.
if (process.argv[2] === '--restart-child') {
  const { root, id, body, states, stop } = JSON.parse(readFileSync(0, 'utf8'));
  assert.equal(dirname(realpathSync.native(root)), realpathSync.native(tmpdir()));
  assert.ok(basename(root).startsWith('master-agent-test-'));
  assert.equal(realpathSync.native(join(root, 'state.db')), join(root, 'state.db'));
  const store = new Store(join(root, 'state.db'));
  await createInteractions(store).respond(body);
  if (stop === 'queued') process.exit(73);
  continueRequest(store, id, store.need('target-request', id).revision);
  const put = store.put.bind(store);
  store.put = (kind, value, revision) => {
    const saved = put(kind, value, revision);
    if (stop === 'returned' && kind === 'recovery-run' && value.state === 'returned') process.exit(73);
    return saved;
  };
  await runRequest(store, id, runnerOptions(root, states, stop));
  throw new Error('지정한 중단 위치에 도달하지 못했습니다.');
}
