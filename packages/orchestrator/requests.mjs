import { logHostError } from '../runner/diagnostics.mjs';
import { childEnv } from '../runner/process.mjs';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, closeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine } from './engine.mjs';
import { LiveWorkflow } from './drive.mjs';
import { ControlHost } from '../runner/control-host.mjs';
import { hostSelection, mainHost, reasoningFor } from '../reasoning/hosts.mjs';
import { Planner } from '../reasoning/planner.mjs';
import { Recovery } from './recovery.mjs';
import { VerificationTemplates } from '../verification/templates.mjs';
import { findCodeAgent } from '../code-agent-adapter/discovery.mjs';
import { prepareRequest, preparationCodes } from './preparation.mjs';
import { DomainError, requireThat, string, strings, now } from '../domain/contracts.mjs';
import { leaseActive, localProcessAlive, HEARTBEAT_MS } from './lease.mjs';

const requestLeased = record => ['running', 'launching'].includes(record.state) || record.state === 'queued' && Boolean(record.pid);
const requestActive = record => requestLeased(record) && leaseActive({ ...record, heartbeatAt: record.heartbeatAt ?? record.updatedAt });

function reclaimRequest(store, record, reason) {
  const engine = new Engine(store), mission = store.need('mission', record.id);
  const d = engine.decision(mission, 'reset-request', { actor: reason === 'expired' ? 'rule-engine' : 'operator',
    reason: reason === 'expired' ? '만료된 요청 실행 임대를 회수합니다.' : '운영자가 요청 실행 임대를 초기화했습니다.',
    evidence: [`request:${record.id}@${record.revision}`], alternatives: ['현재 임대 유지', '임대 회수 후 같은 요청 재개'], nextAction: 'run-request',
    verification: '요청 버전·heartbeat TTL·같은 호스트의 프로세스 생존 대조', previousOwner: record.owner ?? null });
  store.event(record.id, 'request-lease-reclaimed', { decisionId: d.id, reason });
}

export function resetRequest(store, id, expectedRevision, { confirm = false } = {}) {
  requireThat(confirm === true, 'invalid-input', '--confirm이 필요합니다.');
  return store.transaction(() => {
    const record = store.need('target-request', id);
    requireThat(record.revision === expectedRevision, 'stale-state', '요청 상태가 변경되었습니다. 다시 조회하세요.');
    requireThat(!['succeeded', 'simulation-complete', 'cancelled'].includes(store.need('mission', id).state), 'invalid-state', '종료된 목표입니다.');
    requireThat(!localProcessAlive(record.pid, record.host), 'request-busy', '같은 호스트에서 살아 있는 요청 실행기는 초기화할 수 없습니다.');
    reclaimRequest(store, record, 'operator-reset');
    return store.put('target-request', { ...record, state: 'queued', launchId: null, owner: null, pid: null, host: null,
      heartbeatAt: null, startedAt: null, error: null, updatedAt: now() }, record.revision);
  });
}

export function requestStatus(record) {
  if (requestLeased(record) && !requestActive(record)) return { ...record, state: 'interrupted' };
  return record;
}

/**
 * host 를 고르면 이번 요청의 code-agent 개발 host와 master 계획·판단 AI가 같은 선택을 따른다(both 는 주 host + 교차 검증).
 * host 없이 접수한 요청은 개발에 프로젝트 실행 방식을, 계획·판단에 provider(기본 claude)를 쓴다.
 */
export function acceptRequest(store, { targetType, targetId, goal, taskNumber, criteria, requestKey = randomUUID(), groupRevision, host, provider, model, templates = [] }) {
  requireThat(['project', 'group'].includes(targetType), 'invalid-input', '프로젝트 또는 그룹을 선택하세요.');
  string(targetId, 'targetId'); string(goal, 'goal');
  requireThat(host === undefined || provider === undefined, 'invalid-input', 'host를 고르면 계획·판단도 그 host가 맡습니다. provider를 함께 지정하지 마세요.');
  const execution = host === undefined ? null : hostSelection(host);
  provider = execution ? mainHost(execution) : provider ?? 'claude';
  requireThat(['claude', 'codex'].includes(provider), 'invalid-provider', '계획·판단 provider는 claude 또는 codex입니다.');
  requireThat(Array.isArray(templates), 'invalid-input', '검증 템플릿은 배열이어야 합니다.');
  requireThat(model === undefined || typeof model === 'string', 'invalid-input', '모델 이름은 문자열이어야 합니다.');
  const input = { mode: 'live', goal, requestKey, criteria: criteria ?? [{ id: 'request', description: goal }],
    ...(taskNumber === undefined ? {} : { taskNumber }),
    scope: { projectIds: targetType === 'project' ? [targetId] : [], groupIds: targetType === 'group' ? [targetId] : [] },
    requestOptions: { ...(execution ? { host: execution } : { provider }), model: model ?? null, templates, groupRevision: groupRevision ?? null } };
  return store.transaction(() => {
    const duplicate = store.db.prepare('SELECT mission_id FROM requests WHERE key=?').get(requestKey);
    if (!duplicate && targetType === 'group' && groupRevision !== undefined) {
      requireThat(new Engine(store).catalog.activeGroup(targetId).revision === groupRevision, 'stale-state', '그룹 구성이 변경되었습니다. 대상을 다시 확인하세요.');
    }
    const mission = new Engine(store).create(input, { inTransaction: true });
    const previous = store.get('target-request', mission.id);
    if (previous) return { request: requestStatus(previous), created: false };
    const request = store.put('target-request', { id: mission.id, targetType, targetId, goal, execution, provider, model: model ?? null,
      ...(taskNumber === undefined ? {} : { taskNumber }),
      templates: structuredClone(templates), templatesRegistered: false, projectIds: mission.scope.projectIds,
      groupRevision: mission.scope.groups[0]?.revision ?? null, state: 'queued', createdAt: now(), updatedAt: now(), blockers: [] });
    return { request, created: true };
  });
}

export function continueRequest(store, id, expectedRevision, { inTransaction = false } = {}) {
  const apply = () => {
    const record = store.need('target-request', id);
    requireThat(record.revision === expectedRevision, 'stale-state', '요청 상태가 변경되었습니다. 다시 조회하세요.');
    requireThat(!store.list('interaction-command').some(c => c.missionId === id && c.resume?.state === 'launching'), 'request-busy', '답변 제출에서 기존 요청의 재개를 접수 중입니다. 중복 재개할 수 없습니다.');
    requireThat(!['succeeded', 'cancelled'].includes(store.need('mission', id).state), 'invalid-state', '종료된 목표입니다.');
    requireThat(!requestActive(record), 'request-busy', '요청 실행기 임대가 아직 유효합니다.');
    if (requestLeased(record)) reclaimRequest(store, record, 'expired');
    return store.put('target-request', { ...record, state: 'queued', launchId: null, pid: null, host: null, owner: null, heartbeatAt: null, startedAt: null, error: null, updatedAt: now() }, record.revision);
  };
  return inTransaction ? apply() : store.transaction(apply);
}

/** A durable worker survives the dashboard closing. It uses the existing LangGraph and gates. */
export async function runRequest(store, id, { cliPath, host, provider, workflow, prepare = prepareRequest, launchId } = {}) {
  const owner = randomUUID();
  const record = store.transaction(() => {
    const current = store.need('target-request', id);
    const expired = requestLeased(current) && !requestActive(current);
    const claimedLaunch = current.state === 'launching' && typeof launchId === 'string' && current.launchId === launchId;
    requireThat(launchId === undefined || claimedLaunch, 'request-busy', '요청 실행 예약이 변경되었습니다. 이전 실행기를 시작하지 않습니다.');
    requireThat(claimedLaunch || current.state === 'queued' || ['running', 'launching'].includes(current.state) && expired, 'request-busy', '대기 중이거나 임대가 만료된 요청만 실행할 수 있습니다.');
    requireThat(claimedLaunch || !requestActive(current) || current.state === 'queued' && current.pid === process.pid && current.host === hostname(), 'request-busy', '요청 실행기 임대가 아직 유효합니다.');
    requireThat(!['succeeded', 'simulation-complete', 'cancelled'].includes(store.need('mission', id).state), 'invalid-state', '종료된 목표입니다.');
    if (expired) reclaimRequest(store, current, 'expired');
    return store.put('target-request', { ...current, state: 'running', owner, launchId: null, pid: process.pid, host: hostname(), startedAt: now(), heartbeatAt: now(), updatedAt: now() }, current.revision);
  });
  let heartbeatError;
  const timer = setInterval(() => {
    try {
      store.transaction(() => {
        const current = store.need('target-request', id);
        requireThat(current.owner === owner, 'request-busy', '요청 실행 소유자가 변경되었습니다.');
        if (current.state === 'running') store.put('target-request', { ...current, heartbeatAt: now() }, current.revision);
      });
    } catch (error) { heartbeatError = error; }
  }, HEARTBEAT_MS);
  timer.unref();
  const finish = (patch, beforeSave) => store.transaction(() => {
    const current = store.need('target-request', id);
    requireThat(current.owner === owner, 'request-busy', '요청 실행 소유자가 변경되었습니다.');
    if (current.state === 'cancelled') return current;
    requireThat(!heartbeatError, 'request-busy', '요청 실행 임대 갱신에 실패했습니다.');
    beforeSave?.();
    return store.put('target-request', { ...current, ...patch, heartbeatAt: now(), updatedAt: now() }, current.revision);
  });
  const recordPreparation = preparation => {
    store.transaction(() => {
      const engine = new Engine(store), m = store.need('mission', id);
      if (m.state === 'cancelled') return;
      m.preparation = preparation;
      if (preparation.state === 'waiting') m.reason = preparation.issues.map(i => `${i.projectName ?? i.projectId}: ${i.message}`).join('\n');
      else if (!m.plans.length && !m.planningHold) m.reason = '준비 점검을 마쳤습니다. 실행 계획을 생성합니다.';
      engine.save(m, 'request-preparation-checked', { state: preparation.state, codes: preparation.issues.map(i => i.code) });
    });
    return finish({ preparation, ...(preparation.state === 'waiting' ? { state: 'waiting', blockers: preparation.blockers ?? preparation.issues.map(i => `${i.projectId}:${i.code}`), error: null } : { error: null, blockers: [] }) });
  };
  try {
    if (!record.templatesRegistered) {
      finish({ templatesRegistered: true }, () => {
        strings(record.templates.map(template => template?.id), 'template.id');
        const templates = new VerificationTemplates(store);
        for (const template of record.templates) templates.register(id, template, store.need('mission', id).revision, { requestBatch: true });
      });
    }
    const executionHost = host ?? new ControlHost(store, { cliPath: findCodeAgent(cliPath) });
    if (!host) {
      const preparation = await prepare(store, record, { cliPath: executionHost.cliPath });
      const saved = recordPreparation(preparation);
      if (preparation.state === 'waiting') return saved;
    }
    const reasoning = provider ?? reasoningFor(record);
    for (const answer of store.need('mission', id).recoveryAnswers ?? []) {
      if (answer.state === 'reviewed') continue;
      requireThat(['queued', 'inspecting', 'reviewing', 'failed'].includes(answer.state), 'invalid-state', '알 수 없는 복구 답변 상태입니다.');
      const engine = new Engine(store);
      if (['reviewing', 'failed'].includes(answer.state)) {
        const run = answer.reviewRunId && store.get('recovery-run', answer.reviewRunId);
        const matches = run && run.missionId === id && run.attemptId === answer.attemptId &&
          run.answerCommandId === answer.commandId && run.sourceVerificationRunId === answer.verificationRunId;
        if (matches && ['returned', 'held'].includes(run.state)) {
          store.transaction(() => {
            const current = store.need('mission', id);
            const item = current.recoveryAnswers.find(r => r.commandId === answer.commandId);
            requireThat(item?.reviewRunId === run.id, 'stale-question', '복구 답변의 실행 기록이 변경되었습니다.');
            item.state = 'reviewed';
            engine.save(current, 'recovery-answer-reconciled', { commandId: item.commandId, runId: run.id });
          });
          continue;
        }
        if (!matches || run.executedAt || !['interrupted', 'blocked'].includes(run.state)) {
          return finish({ state: 'waiting', blockers: ['recovery-answer-unconfirmed'], error: {
            code: 'recovery-answer-unconfirmed', message: '복구 답변의 적용 여부를 확인할 수 없습니다. mission show에서 시도와 복구 이력을 대조하세요.',
            commandId: answer.commandId, runId: answer.reviewRunId ?? answer.runId } });
        }
      }
      store.transaction(() => {
        const m = store.need('mission', id), a = m.attempts.find(a => a.id === answer.attemptId);
        requireThat(a?.recoveryRunId === answer.runId && a.verificationRunId === answer.verificationRunId && !a.recoveryBusy, 'stale-question', '복구 답변의 대상이 변경되었습니다.');
        const item = m.recoveryAnswers.find(r => r.commandId === answer.commandId);
        item.state = 'inspecting';
        delete item.error;
        delete item.reviewRunId;
        engine.save(m, 'recovery-answer-reviewing', { commandId: answer.commandId });
      });
      try {
        const m = store.need('mission', id), a = m.attempts.find(a => a.id === answer.attemptId);
        const project = store.need('project', a.projectId);
        const remote = await executionHost.inspect(project, undefined, a.turns.at(-1)?.result?.sessionId);
        await new Recovery(store).recover(id, a.id, executionHost, reasoning, { expectedRevision: m.revision, expectedState: remote.stateVersion, context: answer.answer, answerCommandId: answer.commandId });
        store.transaction(() => {
          const current = store.need('mission', id);
          current.recoveryAnswers.find(r => r.commandId === answer.commandId).state = 'reviewed';
          engine.save(current, 'recovery-answer-reviewed', { commandId: answer.commandId });
        });
      } catch (error) {
        store.transaction(() => {
          const current = store.need('mission', id), item = current.recoveryAnswers.find(r => r.commandId === answer.commandId);
          item.state = item.reviewRunId ? 'failed' : 'queued'; item.error = error.code ?? 'recovery-error';
          engine.save(current, 'recovery-answer-failed', { commandId: answer.commandId });
        });
        throw error;
      }
    }
    const before = store.need('mission', id);
    if (before.planningHold && ['blocked', 'waiting-decision'].includes(before.state)) {
      const planner = new Planner(store);
      if (planner.repairClassification(id, before.revision)) return finish({ state: 'waiting', blockers: ['human-input'], error: null });
      const analysis = store.get('analysis-run', before.analysisRunId);
      if (['needs-context', 'needs-human'].includes(analysis?.status) && analysis.result.issues.some(i =>
        !(before.clarifications ?? []).some(a => a.analysisId === analysis.id && a.issueId === i.id))) {
        return finish({ state: 'waiting', blockers: ['human-input'], error: null });
      }
      await planner.analyze(id, reasoning, { expectedRevision: before.revision });
    }
    const result = await (workflow ?? new LiveWorkflow(store)).run(id, executionHost, reasoning);
    const mission = store.need('mission', id);
    const verificationIssues = (result.blockers ?? []).filter(code => code.endsWith(':missing-verification-recipe')).map(code => {
      const taskId = code.slice(0, -':missing-verification-recipe'.length);
      const task = mission.plans.at(-1)?.proposal.tasks.find(t => t.id === taskId);
      return { projectId: task?.projectId ?? record.projectIds[0], code: 'missing-verification-recipe', message: `${taskId}: 독립 검증 계약이 필요합니다.`,
        guidance: `완료 조건·파일 범위·검사 명령을 지정한 검증 계약을 등록하세요.\nmaster-agent mission verification ${id} <검증 계약 JSON 파일> --revision <최신 목표 버전> --db <현재 대시보드 DB>\n기존 템플릿은 mission verification-template으로 등록할 수 있습니다. 등록 후 같은 요청을 재점검하세요.` };
    });
    if (verificationIssues.length) return recordPreparation({ state: 'waiting', checkedAt: now(), checks: [], issues: verificationIssues, blockers: result.blockers });
    return finish({ state: mission.state === 'succeeded' ? 'completed' : mission.state === 'cancelled' ? 'cancelled' : 'waiting',
      blockers: result.blockers ?? [], error: null });
  } catch (error) {
    if (!host && preparationCodes.has(error.code)) return recordPreparation({ checkedAt: now(), state: 'waiting', checks: [], issues: [{
      projectId: record.projectIds[0], code: error.code, message: error.message, guidance: '설치·근거·제어 연결을 확인한 뒤 같은 요청에서 준비 상태를 다시 확인하세요.' }] });
    logHostError(store, id, error, 'request-error');
    return finish({ state: 'failed', error: { code: error.code ?? 'internal-error',
      message: error instanceof DomainError ? error.message : '요청 실행 중 오류가 발생했습니다. 로컬 요청 로그를 확인하세요.' },
    blockers: [error.code ?? 'internal-error'] });
  } finally { clearInterval(timer); }
}

export async function launchRequest(store, id, { dbPath, cliPath } = {}) {
  requireThat(/^[0-9a-f-]{36}$/.test(id), 'invalid-input', '요청 ID 형식이 잘못됐습니다.');
  const launchId = randomUUID(), database = resolve(dbPath);
  const args = [fileURLToPath(new URL('../../apps/cli/main.mjs', import.meta.url)), 'request', 'run', id,
    '--db', database, '--launch-id', launchId];
  if (cliPath) args.push('--cli', cliPath);
  store.transaction(() => {
    const current = store.need('target-request', id), expired = requestLeased(current) && !requestActive(current);
    requireThat(current.state === 'queued' || ['running', 'launching'].includes(current.state) && expired,
      'request-busy', '대기 중이거나 임대가 만료된 요청만 시작할 수 있습니다.');
    requireThat(!requestActive(current), 'request-busy', '요청 실행기가 이미 시작되었습니다.');
    requireThat(!['succeeded', 'simulation-complete', 'cancelled'].includes(store.need('mission', id).state), 'invalid-state', '종료된 목표입니다.');
    if (expired) reclaimRequest(store, current, 'expired');
    store.put('target-request', { ...current, state: 'launching', launchId, owner: null, pid: null,
      host: hostname(), startedAt: now(), heartbeatAt: now(), updatedAt: now() }, current.revision);
  });
  let fd, spawned = false;
  try {
    const logDir = join(dirname(database), 'request-logs');
    mkdirSync(logDir, { recursive: true });
    fd = openSync(join(logDir, `${id}.log`), 'a');
    const child = spawn(process.execPath, args, { cwd: dirname(database), detached: true, shell: false,
      windowsHide: true, env: childEnv(), stdio: ['ignore', fd, fd] });
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
    spawned = true; child.unref();
    store.transaction(() => {
      const current = store.need('target-request', id);
      if (current.state === 'launching' && current.launchId === launchId) store.put('target-request', {
        ...current, pid: child.pid, heartbeatAt: now(), updatedAt: now() }, current.revision);
    });
    return requestStatus(store.need('target-request', id));
  } catch (error) {
    logHostError(store, id, error, 'worker-start-failed');
    if (!spawned) store.transaction(() => {
      const current = store.need('target-request', id);
      if (current.state === 'launching' && current.launchId === launchId) store.put('target-request', { ...current,
        state: 'failed', launchId: null, pid: null, host: null, heartbeatAt: null,
        error: { code: 'worker-start-failed', message: '요청 실행기를 시작하지 못했습니다. 요청 로그를 확인하세요.' }, updatedAt: now() }, current.revision);
    });
    throw error;
  } finally { if (fd !== undefined) closeSync(fd); }
}
