import { requireThat } from '../domain/contracts.mjs';
import { assertSealed } from './seal.mjs';

// 출력 원문이나 환경 정보는 전달하지 않는다. 재준비 때 인용해도 새 판단 전 재검증이 필요하다.
export function decisionEvidence(store, missionId, attempt) {
  const run = store.need('verification-run', attempt.verificationRunId);
  assertSealed(run);
  requireThat(run.state === 'verified' && run.missionId === missionId && run.attemptId === attempt.id,
    'invalid-evidence', '현재 시도의 독립 검증 결과가 아닙니다.');
  return { run, summary: { runId: run.id, state: run.state, finishedAt: run.finishedAt,
    checks: run.checks.map(({ id, passed, exitCode, outputHash, diagnosticHash }) => ({ id, passed, exitCode, outputHash, diagnosticHash })),
    artifacts: run.artifacts.map(({ name, checkId, path, digest }) => ({ name, checkId, path, digest })) } };
}
