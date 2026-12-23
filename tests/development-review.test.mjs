import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { setup } from './helpers.mjs';
import { ControlHost } from '../packages/runner/control-host.mjs';
import { missionProgress } from '../packages/orchestrator/progress.mjs';

function fixture(t) {
  const { store } = setup(t, { plan: false });
  const host = new ControlHost(store, { cliPath: fileURLToPath(import.meta.url) });
  const mission = { id: 'review-mission', mode: 'live', state: 'blocked', createdAt: '2026-01-01T00:00:00Z',
    plans: [{ version: 2 }], analysisRunId: 'analysis', attempts: [] };
  store.put('target-request', { id: mission.id, execution: { mode: 'both', main: 'claude' } });
  store.put('analysis-run', { id: 'analysis', passes: [{ review: { verdict: 'approve' } }] });
  const tasks = ['A', 'B'].map(id => {
    const ticket = { id: 'attempt-' + id, taskId: id, missionId: mission.id, projectId: 'project-' + id, planVersion: 2,
      codeAgentWorkId: 'work-' + id, invocationId: 'invoke-' + id, startedAt: mission.createdAt, turns: [] };
    mission.attempts.push(ticket);
    host.recordRun(ticket, { runId: 'run-' + id, sessionId: 'session-' + id, state: 'accepted' }, 'cmd-' + id);
    return { id, projectId: ticket.projectId, state: id === 'A' ? 'blocked' : 'succeeded', waitingFor: [], attemptIds: [ticket.id] };
  });
  const run = (id, state, reason) => ({ runId: 'run-' + id, workId: null,
    state: state === 'running' ? 'running' : 'completed',
    links: { missionId: mission.id, taskId: id, attemptId: 'attempt-' + id, invocationId: 'invoke-' + id, planVersion: '2' },
    developmentReview: { version: 1, workId: 'work-' + id, round: 2, attempt: 1, host: 'codex', state, reason,
      detail: 'raw text must never enter storage' } });
  const progress = () => missionProgress(store, mission, tasks, []).tasks;
  return { store, mission, host, run, progress };
}

test('개발 교차 리뷰는 계획과 분리하고 프로젝트별 진행·중지·지적을 구분한다', async t => {
  const { store, host, run, progress, mission } = fixture(t);
  host.pump = async () => {};
  host.client = () => ({ result: async () => ({ run: run('A', 'running'), final: false }) });
  await host.poll({}, 'run-A', mission.attempts[0]);
  assert.equal(progress()[0].developmentReview, 'running');
  host.updateRun('run-A', run('A', 'stopped', 'cross-timeout'), true);
  host.updateRun('run-A', run('A', 'running'), true);
  const delayed = run('A', 'passed');
  delayed.developmentReview.round = 1;
  host.updateRun('run-A', delayed, true);
  host.updateRun('run-B', run('B', 'passed'), true);
  const [a, b] = progress();
  assert.equal(a.planReview, 'approve');
  assert.equal(a.developmentReview, 'stopped');
  assert.deepEqual(a.developmentReviewEvidence, { host: 'codex', round: 2, attempt: 1, state: 'stopped', reason: 'cross-timeout' });
  assert.equal(b.developmentReview, 'passed');
  assert.equal(a.state, 'blocked');
  assert.equal(b.state, 'succeeded');
  assert.doesNotMatch(JSON.stringify(store.need('control-run', 'run-A')), /raw text/);
  mission.attempts[0].invocationId = 'retry';
  assert.equal(progress()[0].developmentReview, 'unreported');
  mission.plans.push({ version: 3 });
  assert.equal(progress()[1].developmentReview, 'unreported');
});

test('다른 배정, 미지원 응답, 중단 이유 누락 시 이전 개발 판정을 표시하지 않는다', t => {
  const { host, run, progress } = fixture(t);
  const report = run('A', 'findings');
  host.updateRun('run-A', report, true);
  assert.equal(progress()[0].developmentReview, 'findings');
  for (const invalid of [
    ...Object.keys(report.links).map(key => ({ ...report, links: { ...report.links, [key]: 'wrong' } })),
    { ...report, workId: 'another' }, { ...report, developmentReview: undefined },
    { ...report, developmentReview: { ...report.developmentReview, version: 2 } },
    run('A', 'stopped'), run('A', 'failed', 'untrusted text'),
  ]) {
    host.updateRun('run-A', invalid, true);
    assert.equal(progress()[0].developmentReview, 'unreported');
  }
  host.updateRun('run-A', run('A', 'interrupted', 'interrupted'), true);
  assert.equal(progress()[0].developmentReview, 'interrupted');
  host.updateRun('run-A', run('B', 'passed'), true);
  assert.equal(progress()[0].developmentReview, 'interrupted');
});
