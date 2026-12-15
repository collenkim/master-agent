# 검증 기준과 재현 방법

현재 구현의 검사 방법과 확인 범위를 정리한다. 기능과 후속 작업은 [구현 현황](implementation.md)을 따른다.

## AI 계획과 다섯 프로젝트 연동

2026-12-15 Windows·Node.js 24에서 합성 저장소와 격리된 설정 경로를 사용했다. 아래 표는 앞선 시험의 기록이다. 수정 지침으로 다시 실행한 결과는 [별도 격리 시험](#수정-지침으로-진행한-별도-격리-시험)에 구분했다.

| 범위 | 확인 결과 |
| --- | --- |
| 계획·계약·검색 | `tests/full-flow-planner.test.mjs`, `tests/full-flow-contracts.test.mjs`, `tests/knowledge-real-cli.test.mjs`, `tests/smoke.test.mjs`에서 검증 계약 불일치 거부, 실제 CLI의 vector·hybrid 직접 일치와 참조 고정, 실행 전제를 확인했다. |
| 위임·인계 | `tests/control.test.mjs`의 반영 동의·프롬프트·통합 진행·보류 관련 5건 통과. 모의 호스트로 검사 순서와 사람 보류를 확인했다. `tests/full-flow-planner.test.mjs`의 순서 검사도 실제 할인 증거와 별도 오류 사례에서 확인했다. |
| 복구·재계획 | `tests/recovery.test.mjs`, `tests/replan.test.mjs`, `tests/delivery-reconcile.test.mjs`, `tests/request-host.test.mjs` 통과. 재부착·다른 호스트 및 세션 격리 검사는 임시 CLI와 모의 호스트를 사용했다. |
| 대시보드 | `tests/dashboard.test.mjs`의 결정 요약·민감 정보 제외 검사 통과. `scripts/smoke-dashboard-groups.mjs`와 `scripts/smoke-dashboard-request-host.mjs`에서 그룹 필터·표시 항목 일괄 선택·결정 표시·재실행 없는 위치 이동과 1440·390·320px 화면을 확인했다. 각 검사에 사용자별 AgentBrowserRuntime의 독립 Linux Chromium 세션을 사용했다. |
| 외부 워커 | 첫 시험에서 검증된 할인 커밋과 두 검사, 같은 목표의 enabled 지식 참조를 대조했다. Claude Sonnet의 agent-planning 요구 초안은 ready, agent-review의 구현 재검토는 no-findings였다. 별도 사후 검사이며 운영 배정이나 승인 상태를 바꾸지 않는다. |

시나리오 6은 Codex가 합성 목표를 계획하고 위임 판단을 맡으며 Claude가 개발한다. 초기 정책 확인·제어 활성화·권한 부여의 TTY만 모의 처리한다. 작업 ID, 허용 파일, 산출물 연결과 검증 명령은 시험 운영자가 정한다. 계획을 고정안으로 대체하지 않는다. 같은 목표를 `enabled.db`에서 분석해 참고 자료 4개와 세 작업의 인용을 확인했다. `state.db`에서는 shadow 모드로 두 프로젝트의 정책 문서 일치를 비교하고 이 계획만 실행했다.

첫 시험에서 할인 작업은 수정 요청 후 승인과 반영을 마쳤다. 합계 작업은 판단 시간 초과로 보류됐다. 두 번째 시험에서 합계 작업은 반영 전 검사와 반영 뒤 재검사의 구분이 불명확해 사람 검토로 넘어갔다. 두 보류 기록은 유지했다. 워커 안내를 실제 검증 순서에 맞추고 보고서에서 봉인된 확인 기록·영수증에 연결된 위임 판단·커밋 후 재검사를 시간순으로 대조한다.

수정 후 새 시험에서 할인과 합계 작업의 요구사항이 승인됐고 두 작업이 병렬로 진행됐다. 할인은 반영 전후 검사 두 건씩과 로컬 커밋까지 확인했다. 합계는 사용자 결정에 따라 기존 분석·영향 조사 문서를 보존하고 설계부터 재실행했다. 함수형 원소의 TypeError를 TC-8에, 산출물 확인을 TC-24에 연결하고 로컬 반영과 원격 금지를 계획 확인 항목으로 분리했다. 독립 검토에서 기존 차단 지적 두 건이 해소됐다.

이전 시험은 합계 계획에서 독립 검사와 결과 기록이 빠져 사람 검토로 전환됐다. 그 시험의 합계 구현과 결제 통합은 NOT_RUN이다. 당시 `operator-design-feedback`은 설계 보완 결정으로 보존했다.

### 수정 지침으로 진행한 별도 격리 시험

같은 FLOW-1 목표에서 통합 작업이 다른 프로젝트의 소스 ID를 인용해 첫 계획 검증이 실패했다. 프로젝트별 인용과 선행 의존성을 분리하도록 안내를 고친 뒤 같은 목표를 재분석했다. 세 작업의 검사 ID와 산출물 연결은 등록한 검증 계약에서 가져온다. 이번 변경에 대한 모의·계약 검사는 계획 3건, 검증 계약과 순서 5건, 위임 제어 6건이 통과했다.

할인과 합계는 사용자의 보완 지시에 따라 분석부터 문서를 정정했다. 합계는 상속된 인덱스가 있는 빈 자리도 `Object.hasOwn`으로 거부하며 함수 원소와 함께 TypeError로 검증했다. 계획에 `total-independent`, `total-project-tests`, `total-check`를 명시했다. 첫 반영 판단에서 누락된 종료 코드·해시·산출물 연결을 실제 검증 기록에서 제공했다. 동의 문서가 바뀌어 남은 이전 미응답 요청 한 건은 기존 동의 모듈의 대상 변경 검사로 닫았다. 새 요청은 다시 검증하고 위임 판단을 받았다. 할인 `7661ef9`와 합계 `a49e466`는 각각 로컬 커밋 전후 두 검사씩 통과했다.

결제는 분석부터 다시 작성해 기존 R7과 변경 경로 제약을 계획 확인 항목으로 분리했다. TC-21과 TC-22에서 상속 인덱스와 함수 원소를 합계·결제에 각각 대입했다. 계획 승인 뒤 두 실제 모듈을 호출하도록 구현했다. `checkout-independent`, `discount-independent`, `total-independent`, `checkout-project-tests`가 결제 로컬 커밋 `ee9f1f9` 전후에 각각 통과했고 `checkout-check`는 반영 전 `checkout-independent` 출력 해시와 일치했다. 선행 계약과 추가 지시를 합친 입력은 JSON 들여쓰기만 줄여 전송했다. 내용 보존과 2만 자 초과 거부 검사 2건도 통과했다.

**시나리오 6 통과.** 목표 `1e610ec5-ea5d-4ec7-ae07-b5cec2310cb8`의 `report.json`에서 세 작업 완료, 두 TASK 브랜치, 병렬 실행, 계약 인계, 검사·승인 순서를 확인했다. 같은 시험에서 분석과 동의 준비를 수동으로 재개했고, 계획·반영 승인은 위임 판단으로 처리했다. 별도 대조 결과는 이 시험 폴더의 `check-results.json`에 남겼다. 두 저장소의 작업 트리는 깨끗했고 결제 커밋의 부모는 합계 커밋이었다.

운영 프로젝트 변경과 실제 호스트 간 실행권 이전은 NOT_RUN이다. 운영 전환에는 별도의 대상과 승인이 필요하다.

### 실제 모델 복구와 실행기 재부착

2026-12-15 Windows·Node.js 24에서 `node scripts/smoke-recovery-live.mjs --live`로 목표 `c39d36c4-a129-4ef4-8667-0c9da64c7942`를 완료했다. 실행 전에 `CODEX_CLI`를 Codex 실행 파일의 절대 경로로, `MASTER_AGENT_SMOKE_ROOT`를 시험 전용 임시 폴더로 지정한다. 실제 모델 사용료가 발생한다. 결과는 해당 폴더 아래 `recovery-live-*`의 `report.json`과 `state.db`에 남는다.

- Codex가 범위 내 오류의 원인을 분석하고 수정할 정수를 반환했다. 시험 호스트는 허용된 JSON 파일에만 그 정수를 기록했다. 읽기 전용 작업에서 다른 파일의 오류가 발견되자 재계획을 제안했다. 기존 작업 종료 전 전환은 거부됐다.
- 종료 확인 후 검사기 본문과 등록 계약을 사용해 계획 2를 활성화했다. 첫 수정은 보존됐다. 별도 실행기 프로세스가 접수 직후 종료 코드 73으로 끝났고, 남아 있던 모델 작업에 같은 실행 ID로 재부착했다. 반환은 한 번만 기록됐으며 두 번째 재부착은 거부됐다.
- Node 검사의 실제 종료 코드는 시간순으로 1, 0, 1, 0, 0이었다. 두 실패는 의도한 결함과 일치했다. 최종 두 파일과 봉인된 검사·반환 기록을 대조했다. 복구 회귀 13건과 위임·프롬프트·인계 검사 8건도 통과했다.

외부 호스트 전송·승인·외부 검사 상태에는 대역을 사용했다. 실제 외부 개발 호스트와 연결한 중단·재부착은 NOT_RUN이다.

### 시나리오 6 재현

다섯 저장소를 같은 상위 경로에 두고 각 CLI와 워커를 빌드한다. `CLAUDE_CLI`, `CODEX_CLI`, `CODE_AGENT_CLI`는 실제 실행 파일 경로로 지정하고 시험 전용 `MASTER_AGENT_SMOKE_ROOT`, `CODE_AGENT_HOME`, `CODE_AGENT_RELEASE_HOME`을 쓴다. 실제 모델 사용료가 발생한다. 아래 명령은 master-agent 루트에서 실행하며 `<root>`는 준비 결과의 폴더다.

```text
node scripts/smoke-full-flow.mjs setup --ai-plan
node scripts/smoke-full-flow.mjs drive <root>
node scripts/smoke-full-flow.mjs report <root>
```

실행 종료와 전체 성공은 구분한다. `report.json`의 `passed`가 참이려면 세 작업과 두 프로젝트의 TASK 브랜치, 병렬 구간, 의존 계약 인계, 판단 기록, 계획 연결과 검사 순서가 모두 확인되어야 한다. 사람이 확인해야 할 항목은 `state.db`에 남고 임의로 재승인하지 않는다.

할인 작업이 성공한 뒤 별도 호스트 설정과 `CODE_AGENT_LIVE_EVAL=1`로 `node scripts/smoke-flow-workers.mjs <root> <host.json>`을 실행한다. 두 DB는 읽기 전용으로 열며 결과를 `worker-audit-*/report.json`에 저장한다. 시험 폴더는 아래 보존 정책을 따르므로 장기 운영 이력과 구분한다.

## 이전 회귀 검사

Windows·Node.js 24.19.0과 아래 로컬 빌드에서 얻은 결과다. 필수 검사 결과만 기록하며 선택 실행은 아래 재현 절차에서 구분한다.

| 검사 | 결과 | 재현 |
| --- | --- | --- |
| 전체 자동 회귀 | 596건 통과, 실패·건너뜀 0 | `npm.cmd test` |
| 구문·문서 링크·앵커 | JavaScript 159개·Markdown 20개 통과 | `npm.cmd run check` |
| 린트 | 미사용 변수·import와 미정의 이름 검사 통과 | `npm.cmd run lint` |
| 변경 공백 검사 | 통과 | `git diff --check` |
| 실제 3개 프로젝트 지식 인계 | 10건 통과(전체 자동 회귀에 포함) | `node --test tests/knowledge-integration.test.mjs` |

실제 지식 인계 시험에 쓴 저장소 기준은 다음과 같다. 계획 AI와 관리 실행 호스트는 고정 대역이며 실제 모델을 부르지 않는다.

| 저장소 | 기준 |
| --- | --- |
| master-agent | `217f37f` 작업 트리 |
| agent-knowledge | `1d1fdba` 로컬 빌드(커밋과 같은 산출물, 생산자 응답 형식 1·2, 세대 임대) |
| code-agent | `7ef02d0` 로컬 빌드(커밋과 같은 산출물, 필수 근거 진행 게이트 포함) |

회귀 시험은 격리된 임시 프로젝트에서 수행한다. 모델·개발 호스트는 모의 응답이며 파일·Git·SQLite·자식 프로세스와 code-agent 통신은 실제 실행한다. 외부 빌드가 필요한 시험은 빌드가 없으면 건너뛰므로 skipped 수를 함께 확인한다. PC 신뢰 시험은 사용자 홈의 경로를 조회하므로 해당 읽기 권한이 있는 환경에서 실행한다. 브라우저·실제 모델 smoke와 원격 CI는 위 결과에 포함하지 않는다.

### TASK 브랜치와 실행 호스트

2026-12-14 변경 범위에서 다음 검사를 실행했다. 위의 전체 회귀 기록과 실행 범위가 다르다.

| 검사 | 결과 |
| --- | --- |
| `node --test tests/delivery-reconcile.test.mjs tests/task-branch.test.mjs` | 33개 통과. 합성 실행 기록, 실제 Git 커밋, 대역 수신자의 브랜치 복구 |
| `node --test tests/live.test.mjs tests/verification.test.mjs` | 133개 통과. 호스트·세션별 임대, 배정·검증·인계 |
| `node --test --test-name-pattern="전체 흐름의 Codex\|smoke-full-flow" tests/smoke.test.mjs` | 2개 통과. 실행 경로 누락·셸 래퍼 거부 |
| 변경한 JavaScript 8개 파일 ESLint | 통과 |

2026-12-14~15 후속 검증은 격리된 임시 프로젝트에서 진행했다.

| 검사 | 결과 |
| --- | --- |
| `node --test tests/task-branch-integration.test.mjs` | 3개 통과, 생략 0개. 실제 CLI와 Git을 사용했다. |
| `node scripts/smoke-planner.mjs` | Codex와 Claude 각각 통과. 소계 정책에 따라 구현·검증 작업을 계획했고 원본 파일을 유지했다. |
| `node scripts/smoke-full-flow.mjs setup --codex-judge` 이후 `drive`와 `report` | 통과. 고정 계획으로 두 프로젝트의 독립 작업이 병렬 실행됐다. 세 작업에서 위임 판단 9건 적용, 독립 검사 8건 통과, 로컬 반영 3건 완료. 두 `task/FLOW-1`이 최종 커밋과 일치했다. |
| `node --test tests/full-flow-contracts.test.mjs tests/control.test.mjs tests/smoke.test.mjs` | 28개 통과, 생략 0개. 판단 근거·권한·계약 누락과 불일치·실행 조건을 검사했다. 변경한 JavaScript 6개 파일의 ESLint도 통과했다. |

Claude 2.1.346이 개발하고 Codex 0.177.4가 위임 판단을 맡았다. 초기 문서 확인·제어 활성화·권한 부여의 TTY 입력은 모의 처리했다. 첫 실행은 판단 근거가 부족해 사람 확인 대기 상태로 보존했다. 판단 자료를 보완한 새 실행에서 세 작업이 완료됐다. 이 고정 계획 결과와 이번 [AI 계획 검사](#ai-계획과-다섯-프로젝트-연동)는 별도 실행이다.

시나리오 5의 보고서는 선행 작업의 봉인된 증거에서 계약 두 건을 다시 구성한다. 계획 역할 여섯 개의 각 배정에 대해 계약 항목 여덟 개의 해시와 종합 해시를 검사한다. 계약 파일 전체의 SHA-256은 독립 검증 시점의 파일과 반영 커밋 양쪽에 대조한다. 최초 보고서가 배정별 해시와 파일 전체 해시를 직접 비교해 실패한 뒤, 같은 실행 증거에 수정한 보고서 검사만 다시 적용해 통과를 확인했다.

통합 시험은 `CODE_AGENT_DIST` 또는 `../code-agent/dist`의 실제 CLI와 임시 Git 저장소를 사용한다. 연결·실행 기록과 영수증은 합성한다. 생성·전진, 응답 유실·동시 제출·중단 복구, 잘못된 세대·작업·커밋 및 사용 중인 브랜치 거부를 확인한다. 빌드가 없어 생략한 경우 통과로 세지 않는다. 미지원 수신자에게는 실제 작업 브랜치를 안내한다.

## 자동 회귀의 확인 범위

| 범위 | 주요 시험 |
| --- | --- |
| 계획·근거·검증 계약 | 소스 ID·인용·범위·계획 검증, 근거 변경 감지, 조건별 검사·산출물·반영 증거 결속, code-agent 계약 등록과 drift 알림 |
| 실행·복구 | 취소 후 잠금 해제·TASK 재사용, 실행 중 취소 거부, 재계획 트리 변경 감지·재동기화, 실패·중단 복구 |
| 저장·임대 | v1→v2 데이터 보존, 오래된 임대 회수·생존 프로세스 보호, 종료 체크포인트 삭제, 분석·실행 회차의 저장 크기 제한 |
| 관리 통신·위임 | 원자적 접수·중복 거부·이벤트·재부착·정지·인계, 위임 출처·권한·영수증 대조, relay 전송 실패 마감 |
| 관리 실행 소유권 | 실제 호스트·세션 대조, Codex·Claude 동의 대기·재개, 다른 작업 격리, 임대 상태·호스트 누락 호환 |
| 작업 연결 | 의존 관계 없는 동일 프로젝트 연결, 배열·커밋 시각과 다른 인계 순서, 모든 선행 커밋 포함, 목표·프로젝트 격리, 재시도·이어가기 기준 재주입 금지, 연결 단절 시 무상태 거부 |
| task 브랜치·PR | 생성·전진·미지원·conflict·invalid-state, 인계 저장 직후 중단·재시작, 응답 유실과 동일 ID 재전송, 이전 요청 후퇴 방지, 실제 ref·TASK 없음·local-files 판정 |
| 대시보드·조회 | 200개 목표·2만 이벤트 조회, 읽기 전용 GET·페이지·필드 투영, 설치 지문 재사용·변경 감지, 설치 없는 경로의 연동 조회 생략 |
| PR 조회 일치 | CLI·대시보드의 동일 메시지·브랜치 상태, Git·DB·분석 완료 상태 무변경, 이벤트 정리 뒤 인계 순서 보존 |
| HTTP·입력 보호 | 인증·Host/Origin·cross-site 거부, 비도메인 오류의 고정 500 응답, 원격 숫자·답변 타입 검증 |
| 요청함·타임라인 | 응답 중복·버전 대조, 재기동 후 sending 결과 확인, gap 계약 위반 거부와 커서 복구 |
| 프로세스·파일 | 호스트 표지 제거·프로세스 트리 종료, 손상 외부 JSON, npm Claude JS 진입점 탐색 |
| agent-knowledge 연결 | off·연결 해제의 생산자 무호출·입력 무변경, shadow 입력·상태 동일성, 범위·세대·해시·폐기·경로 검증과 항목 거부, 적중·필수 자료만·빈 결과·장애·시간 초과 구분, 예산·설정 해시, 봉인 묶음 보존·해제·변조, 배정 전 묶음·원본 확인과 다른 작업 진행, 생산자 형식 2 협의·세대 임대, 공통 계약 정본 사례(송신 결정 19건·수신 33건), 실제 인계·접수 영수증·작업 고정·게이트 판정·한 번의 재검증, 보낼 수 없는 필수 근거의 작업별 보류 |
| 모듈·개발 도구 | 범위·진행·재계획 보호·위임·명령·seal·복구 스키마·카탈로그, 문서 앵커·smoke 보존 정책 |

시험 파일은 `tests/*.test.mjs`이며 `node --test`로 실행한다. 브라우저와 실제 모델 smoke의 실행 전제는 [개발 검사와 선택 실행](../README.md#개발-검사와-선택-실행)을 따른다.

agent-knowledge 연결은 `knowledge-retrieval.test.mjs`·`knowledge-v2.test.mjs`(대역 생산자, 형식 2 협의·임대), `knowledge-handoff.test.mjs`(인계 규칙과 공통 계약 정본 사례 복사본 `tests/fixtures/agent-knowledge-handoff-cases.json`), `knowledge-dispatch.test.mjs`(모의 code-agent 통신), `knowledge-real-cli.test.mjs`(실제 agent-knowledge CLI로 임시 Git 저장소의 색인·검색·재색인, 세대 정리 뒤 로컬 묶음 검증, 임대의 고정 세대 보호, 원본이 바뀐 확정 항목 거부), `knowledge-integration.test.mjs`가 확인한다. 마지막 시험은 master-agent를 호스트로 실제 agent-knowledge CLI(임시 DB·설정)·실제 code-agent CLI(임시 홈·등록·저장소)·실제 통신 계약으로 분석·임대·배정·접수·작업 고정·게이트 검증·재검증·거부·호환·수명을 확인한다. code-agent 빌드(`CODE_AGENT_DIST`, 기본 `../code-agent/dist` — 진행 게이트와 가짜 호스트 포함)나 agent-knowledge 빌드(`AGENT_KNOWLEDGE_DIST`, 기본 `../agent-knowledge/dist`)·`config/retrieval.yaml`이 하나라도 없으면 건너뛴다. 관리 실행 호스트는 code-agent의 가짜 호스트이고 계획 AI는 고정 응답(대역)이므로 실제 모델을 부르지 않으며 계획 품질은 검증하지 않는다. `KNOWLEDGE_INTEGRATION_RECORD=<파일>`을 주면 실제 hello·submit `knowledge`·접수 영수증·임대 기록을 그 파일에 남긴다.

작업 연결·브랜치 복구·PR 조회는 `project-history.test.mjs`, `task-branch.test.mjs`, `pull-request.test.mjs`가 확인한다. 관리 실행·임대·위임은 `live.test.mjs`·`control.test.mjs`, 실제 code-agent CLI의 접수·페어링·PC 신뢰는 `code-agent-control.test.mjs`가 확인한다.

## 선택 실행

`npm run smoke:browser`, `npm run smoke:code-agent`, `npm run smoke:model`로 종류별 시나리오를 순서대로 실행한다. `-- --list`를 붙이면 실제 실행 없이 목록을 확인한다. code-agent 공개 지원 조회는 `node scripts/smoke-interactions-live.mjs --support-only`를 사용한다.

설치·적용 시험인 `scripts/smoke-dashboard-updates.mjs`는 code-agent 소스의 격리 사본, 로컬 bare remote, 전용 키·릴리스 저장소와 프로젝트를 사용한다. `CODE_AGENT_SOURCE`의 기본값은 `../code-agent`다. 네트워크 다운로드와 받은 소스의 설치·빌드 스크립트를 실행하므로 계약 fixture 시험과 구분한다.

실제 모델 시험은 사용량이 발생한다. 앞선 답 문맥과 전체 흐름은 `CLAUDE_CLI`를 지정한 뒤 아래 명령으로 재현한다. 기본 전체 흐름은 고정 master 계획으로 시작하며 `setup`이 출력한 격리 root를 같은 OS 사용자로 사용한다.

```powershell
node scripts/smoke-answer-context.mjs
node scripts/smoke-full-flow.mjs setup
node scripts/smoke-full-flow.mjs drive <root>
node scripts/smoke-full-flow.mjs status <root>
node scripts/smoke-full-flow.mjs report <root>
```

Claude가 개발을 실행하고 Codex가 위임 판단을 담당하게 하려면 `CODEX_CLI`도 지정하고 준비 단계에서 `node scripts/smoke-full-flow.mjs setup --codex-judge`를 사용한다. 기본 판단 호스트는 Claude다. 고정 계획 시나리오(5)는 기존 완료 조건에 더해 판단 결과가 있고 두 프로젝트의 `task/FLOW-1`이 각 최종 반영 커밋과 일치해야 통과한다. 초기 master 계획은 고정하며 모델이 직접 만든 자유 목표 계획은 별도로 검증한다.

검증 상태나 완료 조건을 수동으로 바꿔 성공시키지 않는다. 미반환·미확인 실행은 성공이나 중복 실행으로 바꾸지 않는다.

## smoke 산출물 보존

브라우저·모델·요청함 smoke는 종류별 최신 3개 실행 폴더를 기본으로 보존한다. 기본 위치는 실행 작업 폴더의 `.master-agent/`이며 `MASTER_AGENT_SMOKE_ROOT`로 바꾼다. 결과·격리 fixture·브라우저 화면은 같은 실행 폴더에 둔다. `smoke-code-agent.mjs`는 임시 시험 폴더를 종료 시 삭제한다.

공유 헬퍼의 소유 표지가 있는 폴더만 정리한다. 실행 중이거나 다른 호스트에 속한 폴더, 외부 실행 결과가 미확인인 폴더는 보존하므로 일시적으로 3개를 넘을 수 있다. 전체 흐름의 `drive`는 외부 실행 전에 보존 표지를 남기고 시도·제어 실행의 종료를 확인한 뒤 해제한다. 비정상 종료하면 같은 폴더로 조회·재개한 뒤 정리한다. 링크와 소유 표지가 없는 폴더는 자동 삭제하지 않는다.
