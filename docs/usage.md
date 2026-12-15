# 실행 기반 사용법

프로젝트·그룹·목표 관리, 근거 수집·AI 계획, code-agent의 Claude·Codex 관리 실행, 위임 판단·정지·재부착, 독립 검증·반영 대조·통합 완료와 범위 내 복구를 제공한다. 전체 순서는 [README](../README.md), AI 연결은 [AI 계획 생성](ai-planning.md), 호스트 설정 주입·실제 접수·위임은 [code-agent 통신 계약](code-agent-control.md)을 따른다. 모의 실행은 실제 결과와 구분한다.

## 준비와 빠른 실행

설치·Node 버전·기본 검사는 [설치와 빠른 확인](../README.md#설치와-빠른-확인)을 따른다.

```powershell
master-agent demo
```

데모는 `.master-agent/master.db`에 프로젝트 세 개와 고정 계획을 등록하고 구현 모의 작업 세 개 뒤 통합 모의 작업을 수행한다. 프로젝트 디렉터리는 `.master-agent/demo-projects` 아래에 생성한다. 재실행할 때는 별도의 예제 목표를 만든다. 상태 `simulation-complete`는 오케스트레이션 모의 실행 완료이며 실제 주문·환불 기능 구현 완료가 아니다.

```powershell
master-agent mission list
master-agent mission show <목표ID>
master-agent project list
master-agent group list
```

모든 명령은 `--db <경로>`로 저장소를 바꿀 수 있다. 기본 위치와 여러 터미널의 공유 조건은 [설치와 빠른 확인](../README.md#설치와-빠른-확인)을 따른다. 출력은 JSON이며 오류는 표준 오류에 코드와 메시지로 출력한다. `help`는 데이터베이스를 만들지 않는다.

`master-agent mission events prune <목표ID> --revision <버전>`은 종료 후 30일이 지난 목표의 오래된 이벤트를 정리한다. 종료 체크포인트 삭제와 근거·회차 저장 범위는 [기록 보존과 정리](langgraph.md#기록-보존과-정리)를 따른다.

대시보드 실행·재시작·상태 확인·종료와 연결 문제 해결은 [실행과 연결](ui.md#실행과-연결)을 따른다.

## 환경 변수

환경 변수는 master-agent를 시작하는 터미널에서 지정한다. `CODE_AGENT_CLI`보다 명령의 `--cli`가 우선하며 JS 진입점 또는 실행 파일의 절대 경로를 사용한다. 셸 래퍼를 직접 실행하지 않는다.

| 변수 | 용도 | 미지정 시 기본값·동작 | 읽는 파일 |
| --- | --- | --- | --- |
| `CODE_AGENT_CLI` | code-agent CLI 위치를 지정한다. | PATH·npm 전역 설치·사용자 설치 경로에서 자동 탐색한다. | `packages/code-agent-adapter/discovery.mjs`, `scripts/smoke-full-flow.mjs` |
| `CODE_AGENT_HOME` | code-agent의 PC 신뢰·제어 키·사람 채널 저장소를 지정한다. | 사용자 홈 아래 `.code-agent`를 사용한다. 프로젝트 내부 폴더와 다르다. | `packages/code-agent-adapter/discovery.mjs` |
| `CODE_AGENT_DIST` | 계약 시험·세 저장소 지식 연동 시험·PC 신뢰 및 답변 문맥 smoke에 사용할 code-agent 빌드 디렉터리를 지정한다. | 인접 `../code-agent/dist`를 사용한다. 답변 문맥 시험은 `--code-agent-dist`가 우선한다. 지식 연동 시험은 CLI·가짜 호스트·지식 진행 게이트 빌드가 없으면 건너뛴다. | `tests/code-agent-control.test.mjs`, `tests/managed-host.test.mjs`, `tests/handoff-contracts.test.mjs`, `tests/knowledge-integration.test.mjs`, `scripts/smoke-dashboard-trust.mjs`, `scripts/smoke-answer-context.mjs` |
| `AGENT_KNOWLEDGE_DIST` | 실제 agent-knowledge 연동 시험에 사용할 빌드 디렉터리를 지정한다. 생산자 실행에는 전달하지 않는다. | 인접 `../agent-knowledge/dist`를 사용하며 `src/cli/main.js`가 없으면 시험을 건너뛴다. 세 저장소 지식 연동 시험은 agent-knowledge `config/retrieval.yaml`도 필요하다. | `tests/knowledge-real-cli.test.mjs`, `tests/knowledge-integration.test.mjs` |
| `CODE_AGENT_SOURCE` | 업데이트 smoke가 임시 복사할 code-agent 소스 저장소를 지정한다. | `../code-agent`를 사용한다. | `scripts/smoke-dashboard-updates.mjs` |
| `CODE_AGENT_RELEASE_HOME` | 전체 흐름 smoke에서 code-agent 릴리스 저장소 설정을 보존하고 재개 시 복원한다. | master-agent가 별도 기본값을 지정하지 않고 code-agent의 설정을 따른다. 업데이트 smoke는 격리된 임시 위치를 사용한다. | `scripts/smoke-full-flow.mjs`, `scripts/smoke-dashboard-updates.mjs` |
| `CLAUDE_CLI` | 실제 모델 smoke와 smoke 집계에 사용할 Claude 실행 파일 또는 JS 진입점 경로를 지정한다. 셸 래퍼는 직접 지정하지 않는다. 일반 계획 CLI는 `--ai-cli` 또는 자동 탐색을 사용한다. | 모델 smoke 준비·집계에는 필수다. 답변 문맥 시험은 명시한 `--ai-cli`가 우선하며, 준비된 전체 흐름의 조회·실행은 저장된 설정을 사용한다. | `scripts/smoke.mjs`, `scripts/smoke-full-flow.mjs`, `scripts/smoke-answer-context.mjs` |
| `LOCALAPPDATA` | 하위 `AgentBrowserRuntime/state.json`에서 준비된 Linux Chromium 자동화 클라이언트를 찾는다. | 미설치·비활성 시 브라우저 검사를 실행할 수 없다. 로컬 브라우저 대체 실행은 없다. | `scripts/browser.mjs` |
| `MASTER_AGENT_SMOKE_ROOT` | smoke 산출물의 상위 폴더를 지정한다. | 실행 작업 폴더의 `.master-agent`를 사용한다. | `scripts/smoke-artifacts.mjs` |
| `MASTER_AGENT_KNOWLEDGE_CLI`, `MASTER_AGENT_KNOWLEDGE_CONFIG`, `MASTER_AGENT_KNOWLEDGE_DB`, `MASTER_AGENT_KNOWLEDGE_RETRIEVAL_CONFIG`, `MASTER_AGENT_KNOWLEDGE_TIMEOUT_MS` | agent-knowledge CLI·설정·DB·검색 설정·호출 제한 시간을 지정한다. 값의 조건은 [모드와 연결 설정](agent-knowledge.md#모드와-연결-설정)을 따른다. | CLI가 없으면 연결하지 않으며 모든 프로젝트가 agent-knowledge 근거 없이 계획한다. | `packages/knowledge/agent-knowledge.mjs` |

## 서비스 그룹과 단일 프로젝트 요청

`request run <요청ID> [--cli <경로>]`은 `queued` 상태 또는 실행 임대가 만료된 기존 요청을 현재 터미널에서 실행한다. 활성 실행기와 중복 실행하지 않으며 새 목표를 만들지 않는다. 설정·응답 보완 뒤 `waiting`·`failed` 요청을 재개할 때는 `request continue <요청ID> --revision <요청버전>`을 사용한다.

요청 실행기는 프로세스를 시작하기 전에 DB에서 실행 시작을 원자적으로 예약한다. 동시에 같은 요청을 시작해도 하나만 진행하며, 운영자가 초기화한 예약의 이전 실행기가 늦게 도착하면 실행하지 않는다.

웹의 프로젝트 등록·그룹 생성 및 편집은 [대시보드](ui.md#프로젝트와-서비스-그룹)를 따른다. 아래는 같은 카탈로그를 사용하는 CLI와 실제 실행 준비 절차다.

그룹은 서비스 유지보수 범위다. `group create <ID> <이름> --description <범위>`로 만들고 `group add/remove <그룹ID> <프로젝트ID> --revision <그룹버전>`으로 소속을 바꾼다. `group show <ID>`에서 최신 버전을 확인한다. `group save <JSON> [--revision <N>]`로 JSON 하나에서 생성하거나 기대 버전으로 수정할 수도 있으며 JSON은 id, name, description, projectIds다. 빈 그룹 저장은 가능하지만 실행 요청은 거부한다.

```powershell
master-agent group request commerce "주문 취소 오류 수정" --task-number UZRF-392 --criterion "취소 회귀 통과" --host both --main claude --request-key cancel-fix-001
master-agent project request order-api "조회 오류 수정" --task-number UZRF-393 --criterion "조회 회귀 통과" --input request-options.json
master-agent request show <요청ID>
master-agent request run <요청ID>
master-agent mission progress <요청ID>
master-agent request continue <요청ID> --revision <요청버전>
```

`--criterion`은 여러 번 지정할 수 있으며 criterion-1부터 ID를 부여한다. 생략하면 요청 원문을 request 완료 조건으로 보존한다. host 선택은 [요청 host와 교차 검증](ai-planning.md#요청-host와-교차-검증)과 [관리 실행 규칙](code-agent-control.md#역할과-적용-조건)을 따른다. 요청 ID는 목표 ID다. 그룹 구성은 접수 때 고정하며 같은 request-key와 같은 입력은 같은 요청을 반환한다. 동일 키의 다른 내용은 거부한다. `--revision`을 그룹 요청에 주면 접수 전 그룹 버전을 대조한다.

`--input`은 선택 설정 JSON이다. 예를 들어 `{ "taskNumber": "UZRF-392", "criteria": [{ "id": "cancel", "description": "취소 회귀 통과" }], "templates": [] }` 형태이며 검증 템플릿 배열은 [재사용 검증 템플릿](live-verification.md#재사용-검증-템플릿)을 따른다. JSON에 `"host": { "mode": "both", "main": "codex" }`를 넣을 수도 있다. CLI의 --task-number, --criterion, --host, --main, --provider, --model, --request-key, --revision을 함께 주면 해당 옵션이 우선한다. 요청 대상과 원문은 명령의 위치 인자를 사용한다. 대시보드에서도 같은 검증 설정을 전달할 수 있다.

### TASK 번호

선택 TASK 번호는 요청·목표 기록과 AI 계획·프로젝트별 개발 지시에 전달하고 이어 실행에서도 유지한다. 그룹의 하위 작업은 같은 번호를 참조하며 내부 작업·실행 ID를 대체하지 않는다. 형식은 영문·숫자로 시작하는 64자 이하의 영문·숫자·점·밑줄·하이픈이다. 같은 프로젝트의 TASK 번호는 대소문자를 구분하지 않고 고유하다. 다른 프로젝트에서는 같은 번호를 사용할 수 있다. 새 request-key로 같은 프로젝트·번호를 접수하거나 기존 그룹 요청의 일부 프로젝트에 같은 번호를 다시 접수하면 기존 목표 ID를 안내하고 거부한다. 완료한 목표의 번호는 재사용하지 않으며, 취소한 목표의 번호는 새 요청에서 재사용할 수 있다. 같은 request-key와 내용의 재전송은 기존 목표를 반환하고, 같은 키의 번호·내용 변경은 충돌로 거부한다. 후속 보완은 기존 목표의 질문·재계획·이어 실행 절차로 처리한다.

실행 전 준비는 다음과 같다.

1. 각 code-agent 프로젝트를 대시보드의 수동 등록 또는 `project add`로 등록한다. 요청 실행기는 최초 계획 전 표준 문서·빌드 설정을 수집하고, 해당 파일이 없으면 실제 최상위 폴더 목록을 관측한다. 상세 정책·코드는 `project collect`로 별도 지정할 수 있다. 수집 범위와 제한은 [AI 계획](ai-planning.md)을 따른다.
2. 프로젝트 연결과 위임 권한은 [제어 연결(페어링)](code-agent-control.md#제어-연결페어링)을 따른다. 자동 탐색은 설치 경로만 찾으며 제어 권한을 대신 부여하지 않는다.
3. 요청의 완료 조건·작업 범위·검사 명령에 맞는 templates를 전달하거나 계획 후 `mission verification` / `mission verification-template`으로 보완한다.
4. 그룹·단일 요청을 보내면 별도 실행기가 근거·설치·제어 연결을 점검하고 AI 계획·검증 계약 연결·개발·검증·인계를 진행한다. 준비가 부족하면 `waiting`과 `실행 준비 필요`로 표시하며 공통 요청함에서 대상별 조치·보류·재점검을 제공한다. 초기 준비 오류로 실패했던 요청도 같은 요청함에 연결한다. 보완 후 요청함의 재점검 또는 `request continue`로 동일 목표를 이어간다. 업무 분석 질문은 공통 요청함 또는 `mission clarify`, code-agent 질문은 공통 요청함 또는 `mission relay`로 답한다.

대시보드 종료는 접수한 작업을 중지하지 않는다. 실행 중인 작업의 중지는 `mission stop`·`mission pause`를 사용한다. 실행기 로그는 DB 디렉터리의 request-logs에 저장한다. 프로세스가 사라진 요청은 interrupted로 표시하며 자동 재접수하지 않는다. 이어 실행도 그래프 소유권과 프로젝트 잠금을 검사한다.

## 직접 목표와 계획 입력

예제 경로는 현재 작업 디렉터리를 기준으로 해석하므로 저장소 루트에서 실행한다.

```powershell
master-agent project add examples/project.json
master-agent mission create examples/mission.json
master-agent mission plan <목표ID> examples/plan.json --revision 1
master-agent mission step <목표ID> --simulate
master-agent mission show <목표ID>
master-agent mission run <목표ID> --simulate
```

프로젝트 등록은 중복 경로를 거부한다. 직접 목표를 접수할 때도 같은 requestKey와 내용은 기존 목표를 반환하며, 같은 키의 다른 내용은 오류다. 그룹 형식·버전과 접수 대상 고정 규칙은 위의 서비스 그룹 절차와 같다.

계획에는 모든 작업의 프로젝트·도메인·배정 이유·근거·선행 작업·완료 조건·허용 범위·산출물·검증 방법이 필요하다. 등록된 근거 ID에 없는 참조, 도메인 불일치, 미지원 기능, 순환 의존, 후행 검증 누락을 거부한다. 여러 프로젝트 계획에는 전체 작업과 완료 조건을 연결하는 통합 검증 작업이 필요하다.

프로젝트에 currentPlans가 있으면 그 프로젝트의 작업마다 `planAcknowledgements`에 기존 계획을 모두 넣고 `coordination`으로 조정 내용을 설명한다. 규칙 검사는 참조 누락(`plan-conflict`)과 빈 설명만 거부한다. 조정 내용은 AI 분석이 수집된 근거로 판단하며, 기존 계획과 실제 프로젝트 작업의 호환성은 규칙 검사가 판정하지 않는다.

모호함을 나타내는 unresolved가 비어 있지 않으면 계획 활성화를 거부한다. 직접 입력한 계획은 보완하고, AI 분석에서는 검증 오류와 미해결 사항을 모델에 전달해 재검토한다. 일반 정보 부족과 중대한 사람 판단을 구분하며 모든 계획에 사람 승인을 요구하지 않는다.

## 목표 완료 후 PR과 브랜치 정리

```powershell
master-agent mission pr <목표ID>
# 인계 뒤 브랜치 요청이 미처리이면 전용 명령으로 복구하고 다시 조회
master-agent mission task-branch <목표ID> --control
```

목표의 모든 작업 인계가 끝나면 프로젝트마다 **실제로 안내된 브랜치**로 Git 호스트에서 PR을 만들고 표시된 메시지로 squash merge한다. PR 준비 미완료이면 먼저 안내된 원인을 해결한다. master는 로컬 커밋 합치기·push·PR 생성·병합을 수행하지 않는다. 담당자가 조직의 브랜치 게시·병합 절차를 따른다. 브랜치 선택과 메시지 형식은 [목표 단위 PR 안내](delivery-reconciliation.md#목표-단위-pr-안내)가 기준이다.

병합 후 담당자는 목표 기준 브랜치의 squash 결과와 완료 조건을 확인하고 해당 목표에 사용한 `feature/MA-…`·`fix/MA-…`·`refactor/MA-…` 브랜치 및 `task/<번호>`를 로컬·원격에서 정리한다. 진행 중 작업·worktree나 다른 PR이 쓰지 않는지 먼저 확인한다. squash merge는 원래 커밋을 조상으로 남기지 않을 수 있으므로 단순 merged 판정만으로 삭제 여부를 결정하지 않는다. 필요한 이력·PR 링크를 보존하고 저장소의 브랜치 삭제 절차로 정리한다. master의 조회와 복구 명령은 브랜치를 삭제하지 않는다.

취소한 요청 등 [TASK 번호 규칙](#task-번호)에 따라 같은 번호를 다시 사용할 수 있는 경우에도, 옛 `task/<번호>`가 새 작업과 갈라져 있으면 conflict로 표시한다. 자동 reset·강제 덮어쓰기는 하지 않는다. 담당자가 옛 PR의 병합 여부·남은 변경·사용 중인 작업을 확인한 뒤, 필요하면 옛 브랜치를 별도 이름으로 보존하고 로컬·원격의 옛 task 브랜치를 정리한다. 그 다음 `mission task-branch <목표ID> --control --new-command`로 새 요청을 보내고 `mission pr`을 다시 조회한다.

미지원·실패·미처리 상태별 조치는 [인계 후 브랜치 복구](delivery-reconciliation.md#인계-후-브랜치-복구)를 따른다.

## 일시 정지와 재개

```powershell
master-agent mission show <목표ID>
master-agent mission pause <목표ID> --revision <조회한버전>
master-agent mission resume <목표ID> --revision <새버전>
master-agent mission cancel <목표ID> --revision <새버전> --reason "잘못 접수한 목표"
master-agent mission run <목표ID> --simulate
```

revision은 오래된 조작을 거부하는 상태 버전이며 승인 값이 아니다. 일시 정지는 새 배정을 막고 이미 실행 중인 작업의 결과는 기록한다. resume은 배정 가능 상태로 바꾸며 모의 실행을 이어가려면 run을 호출한다.

`mission cancel`은 종료 전 목표를 `cancelled`로 마감한다. 실행 중 시도는 먼저 `mission stop`으로 종료를 확인하거나 `mission unknown`으로 미확인을 기록한다. 취소는 해당 목표의 잠금을 모두 해제하고 진행 중 분석·복구 기록과 보류를 정리하며 결정과 사유를 보존한다. `--reason`을 생략하면 기본 취소 사유를 기록한다. 이미 종료한 목표의 취소는 거부한다. 취소한 목표의 TASK 번호는 새 요청에서 재사용할 수 있고 프로젝트 등록 해제를 막지 않는다.

실패가 확인된 모의 작업은 `mission retry <목표ID> <작업ID> --revision <버전>`으로 다시 대기 상태에 넣을 수 있다. 실제 목표는 [자동 복구 절차](recovery.md)를 사용한다. 성공한 다른 작업은 반복하지 않는다. 새 계획은 `mission plan`으로 적용하며 이전 계획·시도·증거를 보존하되 모든 작업을 새로 검증한다. 영향받지 않은 증거만 골라 재사용하지는 않는다.

프로젝트 지식은 `project update <프로젝트ID> <JSON> --revision <버전>`으로 변경한다. 갱신 가능한 항목은 domains, capabilities, constraints, currentPlans, references다. 이 정보가 계획 이후 바뀌면 실행 전 재계획을 요구한다. 변경 판단은 보수적으로 대상 스냅샷 안의 프로젝트 버전을 모두 비교한다.

프로세스 중단 후 남은 running 상태는 자동 재실행하지 않는다. `mission unknown <목표ID> <시도ID> --revision <버전>`으로 미확인을 기록할 수 있다. 호스트 반환 기록이 있는 일부 unknown 작업은 mission reconcile로 검증 단계에 복구한다. 목표를 폐기할 때는 `mission cancel`로 잠금을 해제한다. 상태 파일을 직접 바꾸는 복구 방식은 제공하지 않는다.

## code-agent 상태 조회

대시보드 또는 `project add`로 등록한 프로젝트를 조회한다. 설치된 code-agent는 자동 탐색한다.

```powershell
master-agent project observe <프로젝트ID>
```

설치 마커 `.code-agent/version`이 있어야 하며 지원하는 실행 진입점은 절대 경로의 `.js`, `.cjs`, `.mjs`, `.exe`다. `.cmd`·`.bat`는 실행하지 않는다. 마커는 조회 전 검사이며 전체 설치 무결성을 보장하지 않는다.

어댑터는 등록 경로를 cwd로 사용해 `status --json`만 실행한다. code-agent.state 버전 1, 반환된 저장소 경로와 핵심 필드를 검사한다. 설치 없음, JSON 오류, 버전 불일치, 시간 초과, 관측 불가를 구별한다. 마지막 관측은 그대로 보존하되 최신 조회 실패를 정상으로 표시하지 않는다. OS 프로세스 생존은 이 조회로 확인할 수 없다.

실제 CLI와의 읽기 계약 시험은 임시 Git 저장소에서 실행할 수 있다.

```powershell
node scripts/smoke-code-agent.mjs <code-agent CLI 절대 경로>
```

이 시험은 상태 조회 전후 파일이 바뀌지 않는지 확인한다. 실제 호스트 설치·개발·승인 전달 시험은 아니다.

## code-agent 통신 계약

연결·PC 신뢰·위임 권한의 구분과 확인 절차는 [제어 연결(페어링)](code-agent-control.md#제어-연결페어링)을 따른다.

```powershell
master-agent project pair <프로젝트ID> --db <현재 대시보드 DB>
master-agent project control <프로젝트ID> --controller <제어자ID> --token-file <절대경로>
master-agent mission drive <목표ID> --control --provider claude
master-agent mission escalations <목표ID>
master-agent mission stop <목표ID> <시도ID> --mode pause
```

명령별 `--control` 조건과 원자적 접수·이벤트 재동기화·재부착·정지·위임 판단·제어권 인계는 [code-agent 통신 계약 연동](code-agent-control.md#명령)을 따른다.

## agent-knowledge 근거 검색

```powershell
master-agent project knowledge <프로젝트ID>
master-agent project knowledge-mode <프로젝트ID> shadow --knowledge-project <AK프로젝트>
master-agent project knowledge-mode <프로젝트ID> enabled --revision <설정버전> [--allow-link <AK프로젝트>:contract,api-catalog | --allow-link none]... [--ranker legacy|bm25|vector|hybrid|default] [--segments on|off|default]
master-agent project knowledge-mode <프로젝트ID> off --revision <설정버전>
```

기본값은 off이며 끄기는 연결 정보·기록을 지우지 않는다. 처음 연결할 때는 `--revision`을 주지 않고 이후 변경에는 현재 설정 버전을 준다. `--allow-link none`은 허용 연결을 모두 철회한다. `--ranker`·`--segments`는 형식 2 생산자에서만 쓰는 프로젝트별 검색 선택이며 생략하면 유지한다. 연결 설정은 프로젝트 revision을 바꾸지 않는다. 모드·범위·실패 처리는 [agent-knowledge 연결](agent-knowledge.md)을 따른다.

## 구현 경계

검증 계약의 자동 연결은 [재사용 검증 템플릿](live-verification.md#재사용-검증-템플릿), 작업별 보류와 같은 세션의 자동 재개는 [자동 진행 보완](autonomous-progress.md)을 따른다.

읽기 전용 분석은 `mission stop-analysis <목표ID> <분석ID> --revision <버전>`으로 결과 적용을 취소한다. 검증 명령이 모두 반환했지만 관측·저장이 중단된 unknown 시도는 `mission reconcile-verification`으로 새 검증에 연결한다. [분석·검증 중단 처리](interruption.md)의 조건을 따른다. 두 명령은 개발 프로세스의 강제 종료를 수행하지 않는다.

배정 전 `delivery` 검증 계약을 등록하면 handoff에서 code-agent 커밋의 동의 기록과 반영 후 테스트를 대조한다. 호스트 반환 뒤 관측이 끊긴 unknown 시도는 `mission reconcile`로 실행 없이 검증 단계에 복구할 수 있다. 적용 조건과 증거 수준은 [반영 기록·관측 복구](delivery-reconciliation.md)를 따른다.

재계획으로 보류된 실패 시도는 `mission replan <목표ID> <시도ID> --revision <버전> --expect-state <상태버전> --control [--provider claude|codex]`로 인계한다. provider가 있는 drive도 외부 종료 확인 후 같은 흐름을 사용한다. [재계획 인계](replanning.md)의 보존·재수집·재분석 계약을 따른다.

규칙 판단은 Decision.actor=rule-engine, 검증된 AI 계획 활성화는 ai+validator, 사용자 질문 응답은 human, 검증 계약 등록은 operator로 기록한다. 카탈로그의 도메인·기능·수집 경로는 직접 지정하며 AI가 수집된 코드·문서를 근거로 프로젝트 역할과 계획을 생성한다. 실제 검증은 파일 스냅샷과 독립 명령의 조건별 결과·산출물 해시를 보존한다. 사용법은 [실제 검증과 자동 진행](live-verification.md)을 따른다.

`mission drive`는 가능한 배정·검증·인계·후행 작업을 진행하고 `--provider` 지정 시 [검증 실패 복구](recovery.md)를 수행한다. 개별 복구는 `mission recover`로 실행한다. 제공 기능과 남은 작업은 [구현 현황](implementation.md), 화면 조작 범위는 [대시보드](ui.md)를 기준으로 한다.
