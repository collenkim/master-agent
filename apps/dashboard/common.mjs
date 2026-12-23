export const $ = id => document.getElementById(id);

const causes = new Map([
  ['recovery-answer-unconfirmed', '복구 답변의 적용 여부가 불명확합니다. 재전송 전에 시도·답변·검토 기록을 대조하세요.'],
  ['verification-failed', '독립 검증에 실패했습니다. 검사 결과와 수정 대상을 확인하세요.'],
  ['verification-recipe-required', '검증 항목이 없습니다. 검증 설정을 확인하세요.'],
  ['project-lock-missing', '실행 잠금을 찾지 못했습니다. 기존 실행 상태를 확인하세요.'],
  ['delegation-failed', '승인 처리가 중단됐습니다. 거절 사유와 처리 기록을 확인하세요.'],
  ['project-knowledge-changed', '프로젝트 근거가 바뀌었습니다. 원본과 계획을 다시 대조하세요.'],
  ['recovery-held', '복구가 보류됐습니다. 검토 기록을 확인하세요.'],
]);

function actionFor(task) {
  if (task.status === 'human-input') return '공통 요청함에서 질문과 응답 대상을 확인하세요.';
  if (task.status === 'blocked') {
    const details = String(task.reason ?? '').split(',').map(code => {
      if (code.startsWith('dependency:')) return '선행 작업 ' + code.slice(11) + '의 완료를 기다립니다.';
      if (code.startsWith('project-busy:')) return '프로젝트 ' + code.slice(13) + '에서 다른 작업이 진행 중입니다.';
      return causes.get(code);
    }).filter(Boolean);
    return details.join(' ') || task.guidance || '아래 작업별 사유와 최근 기록을 확인하세요.';
  }
  return null;
}

export function missionSummary(tasks, projects) {
  const groups = new Map();
  const names = new Map(projects.map(p => [p.id, p.name]));
  let attention = 0;
  for (const task of tasks) {
    if (!groups.has(task.projectId)) groups.set(task.projectId, { done: 0, total: 0, actions: [], other: new Map() });
    const group = groups.get(task.projectId);
    group.total++;
    const action = actionFor(task);
    if (action) {
      group.actions.push({ task, action });
      attention++;
    } else if (task.status === 'completed') group.done++;
    else group.other.set(task.status, (group.other.get(task.status) ?? 0) + 1);
  }
  if (!groups.size) return { summary: '', panel: '' };
  const cards = [...groups].sort((a, b) => b[1].actions.length - a[1].actions.length).map(([id, group]) => {
    const pending = [...group.other].map(([key, count]) => esc(labels[key] ?? key) + ' ' + count).join(' · ');
    const actions = group.actions.map(({ task, action }) =>
      `<li><b>${esc(task.taskId)}</b> · ${esc(labels[task.status])}<br>${esc(action)}</li>`).join('');
    return `<article class="project-progress${actions ? ' attention' : ''}">
      <strong>${esc(names.get(id) ?? id)}</strong>${names.get(id) && names.get(id) !== id ? ` · ${esc(id)}` : ''}
      <div>완료 ${group.done} / ${group.total}${pending ? ' · ' + pending : ''}</div>
      ${actions ? '<ul>' + actions + '</ul>' : ''}</article>`;
  });
  return { summary: ` · 프로젝트 ${groups.size}개${attention ? ' · 확인할 작업 ' + attention + '건' : ''}`,
    panel: `<section class="project-progress-list" aria-label="프로젝트별 진행과 조치">${cards.join('')}</section>` };
}
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const date = value => value ? new Date(value).toLocaleString('ko-KR') : '기록 없음';

export const labels = {
  "completed": "완료",
  "cancelled": "취소",
  "paused": "일시 정지",
  "running": "실행 중",
  "approval-processing": "승인 처리 중",
  "approval-pending": "승인 처리 대기",
  "human-input": "사람 답 필요",
  "blocked": "점검 필요",
  "verification-pending": "검증 대기",
  "verifying": "검증 중",
  "handoff-pending": "인계 대기",
  "ready": "진행 가능",
  "waiting": "선행 작업 대기",
  "analyzing": "분석 중",
  "planning": "계획 준비",
  "observed": "조회 성공",
  "unobserved": "미조회",
  "not-installed": "미설치",
  "timeout": "조회 시간 초과",
  "process-error": "조회 실패",
  "invalid-json": "응답 오류",
  "invalid-state": "상태 오류",
  "wrong-project": "프로젝트 불일치",
  "unsupported-version": "지원하지 않는 버전",
  "unobservable": "관측 불가",
  "no-work": "현재 작업 없음",
  "needs-human": "사람 판단 필요",
  "ownership-conflict": "소유권 충돌",
  "replan-required": "재계획 필요",
  "reapproval-required": "재승인 필요",
  "limit-reached": "한도 도달",
  "stale-request": "요청 상태 변경",
  "wait": "대기",
  "setup-required": "실행 준비 필요",
  "queued": "접수·시작 대기",
  "launching": "실행 시작 중",
  "failed": "실패",
  "interrupted": "실행기 중단",
  "skipped": "건너뜀",
  "needs-attention": "결과 확인 필요",
  "open": "응답 대기",
  "pending": "응답 미접수·대기",
  "deferred": "보류",
  "answered": "답변 적용",
  "expired": "만료",
  "closed": "대기 종료·결과 미확인",
  "received": "접수",
  "applied": "적용",
  "not-requested": "재개 요청 없음",
  "requested": "재개 실행기 요청됨",
  "resumed": "기존 처리기 재개 확인",
  "waiting-answers": "다른 답변 대기",
  "manual": "CLI 재개 필요",
  "sending": "전송 중",
  "unknown": "결과 미확인",
  "reopened": "다시 열림",
  "waiting-host": "원래 세션 소비 대기",
  "started": "원래 세션 재개됨"
};
