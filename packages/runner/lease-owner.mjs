// 결과가 호스트를 생략하면 저장된 실행 호스트를 사용한다. 둘 다 없는 과거 기록만 기존 Claude 계약을 따른다.
export function leaseOwner(result, attempt) {
  return { host: result?.control?.hostKind ?? attempt?.executionHost ?? 'claude', session: result?.sessionId };
}

export function matchesSession(owner, host, session) {
  return ['claude', 'codex'].includes(owner.host) && typeof owner.session === 'string' && owner.session.length > 0 &&
    owner.host === host && owner.session === session;
}
