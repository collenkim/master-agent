import test from 'node:test';
import assert from 'node:assert/strict';
import { missionSummary } from '../apps/dashboard/common.mjs';

test('미해결 작업만 조치 대상으로 구분하고 프로젝트와 작업 이름을 이스케이프한다', () => {
  const view = missionSummary([
    { projectId: 'one', taskId: 'done', status: 'completed' },
    { projectId: 'one', taskId: 'waiting', status: 'approval-processing' },
    { projectId: 'two', taskId: '<ask>', status: 'human-input' },
    { projectId: 'two', taskId: 'other', status: 'blocked', reason: 'unknown', guidance: '<guide>' },
  ], [{ id: 'two', name: '<name>' }]);
  assert.match(view.summary, /프로젝트 2개 · 확인할 작업 2건/);
  assert.match(view.panel, /&lt;name&gt;[\s\S]*&lt;ask&gt;[\s\S]*공통 요청함[\s\S]*&lt;guide&gt;/);
  assert.match(view.panel, /완료 1 \/ 2 · 승인 처리 중 1/);
  assert.doesNotMatch(view.panel, /<(name|ask|guide)>/);
  assert.deepEqual(missionSummary([], []), { summary: '', panel: '' });
});
