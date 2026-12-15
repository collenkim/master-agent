# 실제 개발 호스트 연결

master-agent는 live 목표의 준비된 작업을 code-agent 관리 실행으로 배정하고 실행 회차와 상태를 저장한다. CLI에서 `--control`이 필요한 명령은 [통신 계약의 명령](code-agent-control.md#명령)을 따른다. 대시보드와 요청 실행기는 같은 관리 실행 계약을 사용한다. 연결과 host 선택은 [code-agent 통신 계약 연동](code-agent-control.md)을 따른다.

## 실행 계약

1. 프로젝트와 작업에 `code-agent:managed`, `code-agent:claude`, `code-agent:codex` 중 일치하는 실행 기능을 등록한다. 목표의 mode는 live여야 한다.
2. 대상 프로젝트를 code-agent에 제어 연결하고 지원되는 개발 호스트를 설치한다. master-agent가 실제 프로젝트의 호스트 설정을 자동으로 바꾸지 않는다.
3. code-agent 상태의 stateVersion과 master 목표 revision을 전달한다. master는 계획 근거·선행 작업·프로젝트 잠금을 검사하고 판단·입력 해시·실행 시도·대상 작업 ID를 트랜잭션으로 저장한다.
4. code-agent가 상태·작업·임대를 한 잠금 안에서 대조해 실행을 접수한다. 프롬프트는 주입된 호스트 지침과 `code-agent flow advance --json`의 절차를 따른다.
5. 실행 ID·세션·결과 요약·출력 해시와 실행 후 상태의 투영을 저장한다. 호출·관측 오류 원문은 DB와 모델 프롬프트에 넣지 않는다. 오류 코드와 스택 첫 줄은 요청 로그와 서버 진단 채널에만 남긴다.

## 배정과 계속 실행

```powershell
master-agent project observe <프로젝트ID>
master-agent mission show <목표ID>
master-agent mission dispatch <목표ID> <계획작업ID> --revision <목표버전> --expect-state <code-agent상태버전> --control
master-agent mission continue <목표ID> <시도ID> --revision <목표버전> --expect-state <현재code-agent상태버전> --control [--revision-decision <수정요청판단ID> --reason <보완지시>]
master-agent mission drive <목표ID> --control --provider claude
```

code-agent CLI는 자동 탐색한다. 별도 설치는 `--cli <code-agent CLI 경로>`를 지정한다. 개발 호스트 실행 파일과 세션 관리는 code-agent가 담당한다.

빈 프로젝트에는 `MA-<UUID>` 작업 ID를 발급한다. 기존 작업을 연결할 때는 `--work <code-agent작업ID>`를 지정하고 작업 내용과 계획의 일치를 확인한다. 다른 작업·미완료 접수·열린 동의나 질문·다른 세션 임대가 있으면 새 배정을 거부한다.

같은 목표·프로젝트의 새 작업은 의존 관계와 무관하게 마지막 인계 기준 위에서 시작한다. 커밋 연결 검사와 같은 작업의 기준 재주입 금지는 [작업 연결 계약](code-agent-control.md#같은-목표프로젝트의-작업-연결과-task-브랜치)을 따른다.

위임 판단이 계획 또는 반영 수정을 요청했고 바로 이어진 보완 회차가 새 동의 준비 전에 멈췄다면 `mission continue`에 `--revision-decision`과 `--reason`을 함께 지정할 수 있다. 이전 위임 판단 ID와 추가 지시를 기록하고 같은 작업·세션에서 한 회차만 더 준비한다. 열린 동의나 질문, 미해결 사람 검토가 있으면 사용할 수 없다. 보완 후 새 동의와 반영 전 검증 절차를 거친다. 배정 입력이 2만 자를 넘으면 JSON 들여쓰기를 제거해 다시 길이를 잰다. 여전히 초과하면 계약을 생략하지 않고 `handoff-context-limit`으로 중단한다.

계획 작업이 agent-knowledge 참조를 쓰면 시도를 만들기 전에 code-agent `hello`의 지식 인계 공지를 읽고(enabled면 근거 세대 임대도 연장한다) 공통 계약의 송신 결정으로 인계를 정한다. 참조는 새 실행 접수에만 싣고 계속 실행에는 보내지 않는다. 필수 참조를 보낼 수 없으면 시도를 만들지 않고 그 작업만 막는다. 필수 참조를 보낸 시도는 접수를 확인하지 못했거나 code-agent 진행 게이트가 통과시키지 않으면 `blocked`로 두고 계속 실행·검증·인계를 막는다. 상세는 [agent-knowledge 연결](agent-knowledge.md#배정과-code-agent-인계)을 따른다.

계속 실행은 같은 작업과 기록된 세션을 사용한다. 질문·승인은 [공통 요청함](dashboard-interactions.md) 또는 기존 code-agent 호스트에서 처리한다. `mission clarify`는 계획 분석 질문용이다. 실제 작업이 시작된 뒤 새 계획으로 실행 시도를 덮을 수 없다.

결과 기록과 계속 실행의 임대 검사는 같은 소유권 기준을 쓴다. `held`·`idle` 임대는 실제 관리 실행의 호스트와 세션이 모두 같아야 한다. 호스트는 현재 결과(재개 시 직전 회차 결과)의 `control.hostKind`, 저장된 시도의 `executionHost` 순서로 찾고, 둘 다 없는 저장 기록만 `claude`로 본다. 세션은 그 결과의 `sessionId`다. 프로젝트 기능 표지나 임대 자체의 호스트·`self` 값으로 실행 소유자를 추정하지 않는다. 같은 Codex·Claude 실행의 계획 동의 대기는 `waiting-decision`으로 유지하며, 동의 처리 후 같은 시도·세션으로 재개한다. 다른 호스트 또는 세션의 `held`·`idle` 임대는 결과를 `unknown`으로 기록하고 재개 검사는 `remote-busy`로 거부한다.

`none`·`released`·`other-work`는 임대 검사에서 진행을 막지 않는다. `other-work`는 현재 작업 밖의 임대 기록이며 code-agent가 다음 진행 명령에서 넘겨받는다. 이 예외가 현재 작업 ID 검사를 생략하지는 않는다. 관측한 작업이 배정된 작업과 다르면 결과는 `unknown`, 재개는 `remote-not-ready`이며, 읽을 수 없거나 상태가 누락된 임대도 소유한 것으로 인정하지 않는다. 이 계약은 `tests/live.test.mjs`에서 결과 기록과 재개 검사 양쪽으로 검증한다.

## 상태와 잠금

| 작업 상태 | 의미 | 후속 동작 |
| --- | --- | --- |
| running | 관리 실행을 접수했거나 관측 중 | 응답 대기 또는 reattach |
| waiting-decision | 열린 동의·확인할 질문 존재 | 응답 뒤 현재 상태로 continue |
| blocked | 실행·재승인·재계획 조건 미충족 | 저장한 회차의 상태와 이유 확인 |
| awaiting-verification | 실행이 반환되고 해당 작업이 ready | 독립 검증 또는 같은 작업 계속 |
| verifying | 독립 검증 명령 실행 중 | 결과 대기 |
| verification-failed | 검증 실패 확인 | 명시적 수정·재검증 또는 근거 기반 복구 |
| verified | 파일 범위·테스트·승인 대조 통과 | 외부 작업 종료 후 handoff |
| succeeded | 검증된 로컬 산출물 인계 완료 | 잠금 해제·후행 작업 진행 |
| unknown | 실행 여부나 소유권 불명 | 부작용 확인; 자동 재실행 금지 |

검증과 인계가 끝날 때까지 프로젝트 잠금을 유지한다. 호스트 문장이나 종료 코드만으로 작업을 succeeded로 바꾸지 않는다. `pause`는 새 배정과 다음 검증 명령의 시작을 멈춘다. 실제 실행 정지는 `mission stop`을 사용한다. master 재시작 뒤에는 `mission reattach`로 저장한 실행에 다시 붙는다. 실행을 확인할 수 없으면 `mission unknown`으로 미확인을 기록하며 잠금은 유지한다. 목표 취소 조건과 잠금 해제는 [오케스트레이션](orchestration.md)을 따른다.

호스트의 정상 코드 변경은 초기 근거와 달라질 수 있다. 계속 실행은 동일 계획·카탈로그·작업·세션을 대조한다. 정책·계약 등 다른 근거 변경은 계속 실행을 막는다. 검증·인계는 [실제 검증과 자동 진행](live-verification.md), 실패 후 조치는 [복구](recovery.md)와 [재계획](replanning.md)을 따른다.
