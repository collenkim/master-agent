import { isDeepStrictEqual } from 'node:util';
import * as planning from '../../../agent-planning/dist/src/index.js';
import * as review from '../../../agent-review/dist/src/index.js';
import { incompatible } from './doctor.mjs';

const unique = list => [...new Set(list)];
const text = value => typeof value === 'string' && value.length > 0 && value.length <= 512 && value.trim() === value;
const check = (ok, code) => { if (!ok) throw new TraceError(code); };
export class TraceError extends Error {}

// 최근 소비 이후에도 이전 계획은 당시 소비한 값의 영향을 받는다.
function records(report) {
  check(report?.schema === 'project-docs.consumers' && report.schemaVersion === 1 &&
    ['PASS', 'NOT_RUN'].includes(report.status) && Array.isArray(report.history), 'consumers-contract');
  const byRun = new Map();
  for (const row of report.history) {
    check(row && [row.project, row.consumer, row.run, row.doc, row.field].every(text) &&
      typeof row.latest === 'boolean' && ['SAME', 'CHANGED', 'REMOVED', 'UNKNOWN'].includes(row.state),
    'consumption-invalid');
    check(!byRun.has(row.run), 'duplicate-consumption');
    byRun.set(row.run, row);
  }
  return byRun;
}

function related(plan, request) {
  const a = plan.binding, b = request.binding;
  return plan.projectId === request.projectId && a.workId === b.workId && a.target === b.target &&
    a.cycle === b.cycle && a.requirementRevision === b.requirementRevision && isDeepStrictEqual(a.upstream, b.upstream);
}

function failed(response, request) {
  if (response?.status !== 'error') return null;
  check((response.requestId === undefined || response.requestId === request.requestId) &&
    (response.projectId === undefined || response.projectId === request.projectId), 'error-binding');
  const code = typeof response.code === 'string' && /^[a-z][a-z0-9-]{0,79}$/.test(response.code)
    ? response.code : 'worker-error';
  const issue = response.taskIssue;
  if (issue && ['duplicate-owner', 'dependency-order', 'stage-order', 'task-coverage'].includes(issue.kind)
    && typeof issue.taskId === 'string' && /^T[1-9]\d*$/.test(issue.taskId)) {
    return { code, taskIssue: { kind: issue.kind, taskId: issue.taskId } };
  }
  return { code };
}

function stage(request, response, worker) {
  const { projectId, requestId, binding } = request;
  const identity = { projectId, requestId, workId: binding.workId, dispatchId: binding.dispatchId,
    attempt: binding.attempt, upstream: binding.upstream };
  if (response == null) return { ...identity, status: 'NOT_RUN', code: 'response-missing' };
  const failure = failed(response, request);
  if (failure) return { ...identity, status: 'FAIL', correlation: response.requestId ? 'request-id' : 'caller', ...failure };
  try {
    if (worker === planning) {
      const saved = planning.readPlanTrace(request, response);
      return { ...identity, ...saved };
    }
    const result = review.validateResult(request, response.result ?? response);
    return { ...identity, status: result.status, resultId: result.resultId,
      findings: result.findings.map(f => ({ id: f.id, severity: f.severity, criterionIds: f.criterionIds })),
      questions: result.questions.map(q => q.id) };
  } catch {
    return { ...identity, status: 'FAIL', code: worker === planning ? 'plan-trace-invalid' : 'review-result-invalid' };
  }
}

function targets(requirement, reviews) {
  const acceptance = requirement.acceptance.map(a => a.id);
  const tasks = requirement.acceptance.flatMap(a => a.tasks);
  return {
    acceptance, tasks: unique(tasks.map(t => t.id)), tests: unique(tasks.flatMap(t => t.tests.map(tc => tc.id))),
    reviews: reviews.map(({ request }) => {
      const criteria = request.criteria.map(c => c.id).filter(id => acceptance.includes(id));
      // 리뷰 기준이 별도 체계이면 임의로 대응시키지 않고 연결된 리뷰 전체를 확인한다.
      return { requestId: request.requestId, kind: request.kind, scope: criteria.length ? 'criteria' : 'review', criteria };
    }),
  };
}


// 오프라인 진단만 수행한다. 원본 경로나 호스트, 저장된 명령을 사용하지 않는다.
export function traceRequests(bundle, filter) {
  check(bundle?.schema === 'master-agent.integration-input' && bundle.schemaVersion === 1 &&
    Array.isArray(bundle.plans) && bundle.plans.length && Array.isArray(bundle.reviews), 'input-contract');
  check(!incompatible('agent-planning', planning.capabilities).length &&
    !incompatible('agent-review', review.capabilities).length, 'worker-contract');
  const byRun = records(bundle.consumers);
  const plans = new Map(), ids = new Set();
  const requestOf = (entry, worker) => {
    let request;
    try { request = worker.validateRequest(entry?.request); }
    catch { throw new TraceError('request-invalid'); }
    check(request.schemaVersion === 2, 'request-version');
    check(!ids.has(request.requestId), 'duplicate-request');
    ids.add(request.requestId);
    return request;
  };
  for (const entry of bundle.plans) {
    const request = requestOf(entry, planning);
    check(request.phase === 'plan' && Array.isArray(entry.links), 'plan-input');
    plans.set(request.requestId, { request, entry, reviews: [] });
  }
  for (const entry of bundle.reviews) {
    const request = requestOf(entry, review);
    const plan = plans.get(entry.planRequestId);
    check(plan && related(plan.request, request), 'review-binding');
    plan.reviews.push({ request, response: entry.response });
  }
  const chains = [], issues = [], reverify = [];
  const linked = new Set();
  for (const { request, entry, reviews } of plans.values()) {
    if (filter !== undefined && ![request.requestId, request.binding.upstream?.missionId,
      ...reviews.map(r => r.request.requestId)].includes(filter)) continue;
    const { trace, ...plan } = stage(request, entry.response, planning);
    const results = reviews.map(r => stage(r.request, r.response, review));
    const fields = [];
    chains.push({ plan, reviews: results, fields });
    const problem = (code, requestId = request.requestId) => issues.push({ code, requestId });
    for (const step of [plan, ...results]) {
      if (step.code) problem(step.code, step.requestId);
      else if (['changes-requested', 'needs-context', 'needs-decision'].includes(step.status)) problem(step.status, step.requestId);
    }
    if (!entry.links.length) problem('links-missing');
    const seen = new Set();
    for (const link of entry.links) {
      check(text(link?.run) && text(link.requirement), 'link-invalid');
      const key = JSON.stringify([link.run, link.requirement]);
      check(!seen.has(key), 'duplicate-link');
      seen.add(key);
      const row = byRun.get(link.run);
      if (!row) {
        issues.push({ code: 'consumption-missing', requestId: request.requestId, run: link.run });
        continue;
      }
      check(row.consumer === request.projectId, 'consumer-mismatch');
      linked.add(row.run);
      const field = { project: row.project, doc: row.doc, field: row.field, run: row.run,
        latest: row.latest, state: row.state, requirement: link.requirement };
      fields.push(field);
      if (row.state === 'UNKNOWN') problem('source-unknown');
      if (plan.status !== 'ready') continue;
      const requirement = trace.find(r => r.requirement === link.requirement);
      if (!requirement) { problem('requirement-missing'); continue; }
      if (row.state === 'CHANGED' || row.state === 'REMOVED') {
        reverify.push({ ...field, projectId: request.projectId, planRequestId: request.requestId,
          ...targets(requirement, reviews) });
      }
    }
  }
  check(chains.length, 'request-not-found');
  if (bundle.consumers.status !== 'PASS') issues.push({ code: 'source-incomplete' });
  if (filter === undefined) {
    for (const row of byRun.values()) {
      if (row.latest && row.state !== 'SAME' && !linked.has(row.run)) {
        issues.push({ code: 'unlinked-consumption', projectId: row.consumer, run: row.run });
      }
    }
  }
  const status = issues.length ? 'INCOMPLETE' : reverify.length ? 'REVERIFY' : 'UNCHANGED';
  return { schema: 'master-agent.integration-trace', schemaVersion: 1, status, chains, reverify, issues };
}
