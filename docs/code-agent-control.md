# code-agent 통신 계약 연동

code-agent가 제공하는 master 통신 계약(`code-agent.master` v1, code-agent 저장소 `doc/master-control.md`)으로 실행을 접수·관찰·정지·재개·인계하고, 사람이 code-agent에서 준 권한 범위의 일상 판단을 위임 판단으로 보낸다. 대시보드·CLI의 프로젝트/그룹 요청과 `--control` 실행이 이 경로를 쓴다. 개발 실행은 모두 이 관리 계약을 쓰며 `--control`이 필요한 명령은 [명령](#명령)을 따른다. 실행 상태는 [실제 개발 호스트 연결](live-execution.md)을 따른다.

## 역할과 적용 조건

관리 실행의 호스트는 요청에서 고른 host다. master는 요청의 host(`claude`·`codex`, `both`면 주 host와 교차 검증)를 새 실행 접수(`submit mode:start`)의 `execution`으로 보내고, code-agent는 그 실행에만 적용한다. 프로젝트의 `execution.json`은 바꾸지 않는다. code-agent는 실행이 연 작업에 이 선택을 고정한다. 같은 작업의 이어 실행·새 실행과 교차 검증·단독 호스트 판정은 작업이 끝날 때까지 같은 선택을 따른다. 이어 실행(`continue`)에는 `execution`을 보내지 않는다. 실행 파일·모델·권한은 사람이 `master enable --host <JSON 파일>`로 등록한 그 host의 설정(없으면 제한된 기본값)을 code-agent가 주입한다.

그룹 요청은 범위 안의 모든 프로젝트에 같은 host 선택을 적용한다. 단독 선택은 그 host가 개발하며, `both`는 주 host가 개발하고 다른 host가 code-agent의 계획·코드 리뷰를 교차 검증한다.

host를 고르지 않은 요청은 프로젝트의 `execution claude|codex`·`execution both --main claude|codex`를 따르고, `auto` 또는 main 없는 `both`는 등록된 기본 호스트를 사용한다. 계획·판단의 host 선택은 [요청 host와 교차 검증](ai-planning.md#요청-host와-교차-검증)을 따른다. host를 고르지 않은 요청의 `--provider`·`--model`은 계획·판단 설정이며 관리 개발 호스트를 덮어쓰지 않는다.

새 프로젝트 등록의 기본 기능은 `code-agent:managed`다. `code-agent:claude`·`code-agent:codex`로 등록한 프로젝트와 그 기능을 요구하는 계획도 관리 경로에서 받으며 실제 호스트는 code-agent가 선택한다. 준비 점검은 설치 마커·지원 프로토콜/호스트·제어권·인증을 확인한다. 선택된 호스트의 설치·권한·Codex 프로젝트/hook 신뢰 판정은 code-agent의 접수·감독을 따른다. master는 권한 설정이나 신뢰를 자동 변경하지 않는다. Codex 프로젝트에 Claude 설치를 일괄 요구하지 않는다.

관리 실행의 지시문은 `.claude` 경로를 지정하지 않고 주입된 호스트 지침과 `code-agent flow advance --json`이 반환한 `procedure`·`instruction`·`agent`·`contextFile`을 따른다. 결과 기록 후 `resume`으로 이어가고 `human`·`wait`는 대기로 남긴다. master-agent가 Claude 개발 프로세스를 직접 시작하는 경로는 제공하지 않는다.

Codex 접수의 세션 ID는 임시 별칭일 수 있다. master는 결과의 `hostKind`·`sessionConfirmed`·`sessionAlias`와 확정된 thread ID를 기록하고 같은 thread만 재개한다. thread 미확인은 새 세션으로 대체하지 않는다. 호스트·권한 설정이 바뀐 세션의 재개는 code-agent가 거부하며, 호스트 전환은 사용자의 `execution --handoff` 절차와 별도 실행 인계가 필요하다. 요청에서 host를 고른 작업도 같으며, 사람이 `execution <host> --handoff`로 인계하면 그 작업에 고정된 선택도 인계한 host로 바뀐다.

작업 임대의 `held`·`idle` 소유권은 결과의 실제 호스트와 세션을 함께 대조한다. 결과 상태 기록과 재개 검사에 같은 기준을 적용하며, 같은 Codex·Claude 실행의 계획 동의는 `waiting-decision`으로 유지한다. 호스트 정보가 없는 저장 기록의 처리와 `none`·`released`·`other-work` 계약은 [배정과 계속 실행](live-execution.md#배정과-계속-실행)을 따른다.

| 주체 | 하는 일 |
| --- | --- |
| master-agent | 목표 분석·작업 배분·의존성·진행·재계획·독립 검증·전체 완료 판정, 위임 판단의 분류·이유·근거 기록 |
| code-agent | 프로젝트 안의 접수·계획·구현·검증·반영 절차와 승인 조건, 원자적 접수, 위임 판단의 범위 검증과 적용, 사람 응답과의 구분 기록 |
| code-agent 감독 프로세스 | 등록된 호스트 설정을 주입해 Claude·Codex 실행 세션 시작·생존 확인·협력 정지·강제 종료·종료 기록 |
| 사람 | 연동 켜기·제어자 등록, 위임 권한(grant) 부여·회수, 중대한 판단, 강제 인계 |

1. 사람이 대상 프로젝트의 TTY에서 `code-agent master enable --controller <ID> --token-out <저장소 밖 파일>`로 연동을 켠다. 켜지 않은 프로젝트는 연결되지 않으며(`control-not-enabled`) 실행 전에 제어 연결을 완료해야 한다.
2. master는 `project control`로 제어자로 연결한다. 페어링을 지원하는 code-agent에서는 1번 대신 사람이 확인한 [제어 연결(페어링)](#제어-연결페어링)으로 켜기·연결을 한 번에 한다. 연결 기록에는 토큰 파일 경로만 남기고 토큰 값은 저장하지 않는다. **연결은 승인 권한이 아니다** — 위임 판단은 사람이 `code-agent master grant <권한.json>`으로 준 범위(동작·임무 또는 작업·경로·만료·사용 횟수)에서만 code-agent가 받는다.
3. 사람만 하는 동작(setup·docs·baseline·model·plugin·update·abort 등)과 master 실행이 준비하지 않은 확인 요청은 위임 대상이 아니다.
4. 대시보드의 명시적 사람 답은 별도 `dashboard-human` 채널을 사용한다. 사용자가 `code-agent master human enable --controller <ID>`로 등록한 Ed25519 키로만 서명하며 AI grant·`answer actor:human`과 구분한다. `interactions`·`interaction.respond`·`interaction.result` 계약과 지원 범위는 [공통 요청함](dashboard-interactions.md)을 따른다. 사람 전용 동의도 이 채널에서 원래 검증·적용 함수로 처리한다.

자식 프로세스는 공통 실행 헬퍼에서 부모 호스트·런타임 표지를 제거한 환경으로 시작한다. 상태 조회·제어 통신·AI CLI·설치 호출은 셸 없이 인자 배열을 사용하며, 시간 또는 출력 제한으로 중단할 때 직접 시작한 자식의 프로세스 트리도 종료한다. 요청 실행기와 Git 검증 호출에도 같은 환경 정리를 적용한다.

## 같은 목표·프로젝트의 작업 연결과 task 브랜치

새 code-agent 작업의 기준은 의존 관계와 무관하게 같은 목표·같은 프로젝트에서 마지막으로 인계된 `delivery.commit`이다. `local-files`이면 `tree.head`를 사용하지만, 미커밋 산출물이 커밋에 포함됐다는 뜻은 아니다. 순서는 `live-handed-off` 이벤트 순번으로 판정하고 `control-command`에도 보존한다. 작업 배열 순서나 커밋 시각은 사용하지 않는다.

배정 전에 마지막 기준이 앞선 해당 프로젝트 인계 커밋을 모두 포함하는지 읽기 전용 Git 검사로 확인한다. 끊겼거나 커밋을 찾을 수 없으면 `delivery-history`, 순서 기록이 없으면 `handoff-order-missing`으로 거부한다. 새 작업·잠금·배정 판단은 남기지 않으며 자동 merge·reset은 하지 않는다. 다른 목표·프로젝트는 기준에 섞지 않고, 같은 `codeAgentWorkId`의 재시도·이어가기에는 기준을 다시 주입하지 않는다.

TASK 번호와 유효한 반영 커밋이 있으면 `hello.commands.mutating`에서 `task-branch` 지원을 확인한 뒤 `code-agent master call`로 `{ taskNumber, workId, commit }`을 보낸다. 최초 생성 또는 fast-forward 전진만 요청하며 code-agent도 ref 갱신 시 이를 원자적으로 검사해야 한다. 미지원이면 이 단계만 생략하고 작업 연결·PR 메시지는 계속 제공한다.

요청의 영속 저장·실패 격리·동일 commandId 재전송은 [인계 후 브랜치 복구](delivery-reconciliation.md#인계-후-브랜치-복구), PR 생성·병합·브랜치 정리는 [운영 절차](usage.md#목표-완료-후-pr과-브랜치-정리)를 따른다.

## 명령

```powershell
master-agent project control <프로젝트ID> --cli <code-agent cli.js> --controller <제어자ID> --token-file <절대경로>
master-agent project snapshot <프로젝트ID> --cli <경로>
master-agent mission drive <목표ID> --cli <경로> --control --provider claude [--poll-ms 2000] [--follow-timeout-ms 14400000]
master-agent mission dispatch <목표ID> <작업ID> --revision <N> --expect-state <버전> --cli <경로> --control
master-agent mission reattach <목표ID> <시도ID> --cli <경로>
master-agent mission stop <목표ID> <시도ID> --cli <경로> --mode pause|cancel [--force] [--wait-ms <N>]
master-agent mission delegate <목표ID> <시도ID> --cli <경로> --provider claude
master-agent mission escalations <목표ID>
master-agent mission pr <목표ID>
master-agent mission task-branch <목표ID> --control [--cli <경로>] [--new-command]
master-agent mission relay <목표ID> <시도ID> <답JSON> --cli <경로>
master-agent project handover <프로젝트ID> --cli <경로> --to <새 제어자> [--wait-ms <N>]
master-agent project accept <프로젝트ID> --cli <경로> --controller <새 제어자> --token-file <절대경로>
master-agent project pair <프로젝트ID> --cli <경로> [--controller dashboard]   # TTY에서 확인 단어 pair
```

`--control`은 dispatch·continue·verify·handoff·reconcile·reconcile-verification·replan·recover·advance·drive·task-branch에 필수로 붙인다. reattach·stop·delegate·relay는 항상 이 경로다. `mission pr`은 읽기 전용이다. `--poll-ms`(결과·이벤트 조회 주기)와 `--follow-timeout-ms`(한 실행을 기다리는 상한 — 넘으면 기다림만 멈추고 실행은 code-agent에서 계속된다)는 master 쪽 설정이다. heartbeat·연결 끊김 판단·정지 유예·실행 시간 상한 등은 code-agent 정책(`code-agent master enable --policy`, 통신 `policy`)이 정한다.

`drive --control`은 독립 프로젝트를 먼저 접수하고 실행 ID를 저장한 뒤, 각 결과를 한 번씩 조회한다. 하나가 실행 중이어도 다른 프로젝트를 접수할 수 있다. 동일 프로젝트 잠금·선행 인계 조건은 유지하며 판단과 검사는 순차 수행한다. 이 경로의 관측 상한은 저장된 acceptedAt부터 계산하므로 재연결로 초기화되지 않는다. 초과·관측 불가는 unknown으로 보존하고 잠금·외부 실행은 그대로 둔다. 개별 dispatch·continue·reattach는 종료를 기다린다.

`mission progress <ID>`는 원격 호출 없이 최근 저장 관측을 읽는다. 정상 위임 대기는 approval-pending, 판단·전송 중은 approval-processing, 사람 이관은 human-input, 실패·범위 위반·미확인은 blocked로 표시한다. state와 nextAction은 호환성을 위해 보존하며 관제에서는 progress.status·progress.nextAction과 작업별 phase·reason·runId·lastProgressAt을 사용한다. 지식 인계가 있는 작업은 근거 본문 없이 인계 상태 요약(`knowledge`)을, 지식 보류 코드로 막힌 작업은 조치 안내(`guidance`)를 함께 낸다.

## 제어 연결(페어링)

PC당 한 번의 신뢰 등록(대시보드 확인 화면 또는 터미널)과 프로젝트별 화면 확인 한 번으로 연동 켜기·DB 등록·사람 채널 생성을 함께 한다. 터미널 절차(`master enable`·`master human enable`·`project control`)도 쓸 수 있다. 계약은 code-agent `doc/master-control.md`(§12.1)가 기준이다. 아래는 master가 쓰는 부분의 요약이다. 페어링을 지원하지 않는 code-agent는 `hello.pairing`이 없으므로 터미널 연결 안내(`control-not-bound`)로 대신한다.

화면 신뢰는 같은 OS 계정에서 대시보드를 호출할 수 있는 프로세스도 요청할 수 있다. 이 범위를 허용하지 않으면 터미널에서만 신뢰를 등록한다. 서버 계정에서 기존 신뢰 키를 찾지 못하면 같은 OS 계정·`CODE_AGENT_HOME`인지 먼저 확인하고, 키를 다시 만들어야 하면 신뢰를 해제한 뒤 다시 등록한다. 사람 채널 만료 7일 전부터 프로젝트 카드의 `다시 연결`로 토큰과 채널을 갱신한다.

페어링 미지원 빌드는 프로젝트의 적용 버전·업데이트 대기를 확인한 뒤 갱신하거나 아래 터미널 절차를 사용한다. 최초 연결 때 프로젝트 폴더에서 사람이 실행하며, 토큰은 저장소 밖 파일에 둔다. 이미 제어 연결이 있으면 `master enable`을 반복하지 않고 같은 제어자 ID로 `master human enable`만 실행한다.

```powershell
code-agent master enable --controller dashboard --token-out <저장소 밖 토큰 파일>
code-agent master human enable --controller dashboard
master-agent project control <프로젝트ID> --controller dashboard --token-file <저장소 밖 토큰 파일> --db <기존 DB>
```

등록 뒤 대시보드 재시작은 [실행과 연결](ui.md#실행과-연결)을 따른다. 사람 채널은 명시적인 사람 답변·승인에만 사용하며 AI 위임 grant는 별도로 부여한다. 연결 상태 표시는 [대시보드](ui.md#프로젝트와-서비스-그룹)를 따른다.

```
PC 신뢰 (code-agent, PC당 1회 — 대시보드 확인 화면 또는 터미널)
  code-agent master trust --controller dashboard        # 터미널, 확인 단어: trust
  code-agent master trust --controller dashboard --preview
    결과(읽기 전용): { controller, trusted, fingerprint, canTrust, reason, keyPath, lines, shownHash, word: "trust" }
  code-agent master trust --controller dashboard --shown-hash <shownHash>
    결과: { controller, fingerprint, keyPath, createdAt, channel: "dashboard" }
    거부(stderr "코드: 사유", 종료 1): stale-state(보인 문구와 다름) · conflict(이미 신뢰·키 파일 있음) · policy-forbids(호스트 셸)
  개인 키: <storeDir>/master-trust/<controller>.pem      # storeDir = CODE_AGENT_HOME 또는 ~/.code-agent

hello (인증 없음) — 추가 필드
  pairing:     { supported: true, version: 1, signature: "Ed25519", domain: "code-agent.master-pair.v1", trustedControllers: ["dashboard"] }
  managedHost: { selected, source, installedHosts, execution, ready, state, problems: [{ code, message }],
                 runSelection: { supported: true, modes: ["claude", "codex", "both"] },   # submit execution 으로 고를 수 있는 방식(설치 기준)
                 runReadiness: { claude: { ready, state, blocking: [{ host, code, message }] },
                                 codex: { … }, both: { claude: { … }, codex: { … } } },    # 실행 방식별 준비, both 는 주 host마다
                 hosts: { claude: { ready, state, problems },
                          codex: { ready, state, problems, checkedAt, target: { executable, codexHome, version } } } }
                 # state: ready · not-installed · project-untrusted · hooks-review · query-failed · checking

pair.challenge (인증 없음)
  요청 payload: { controller }
  결과: { challengeId, nonce, projectRoot, controller, expiresAt, project: { enabled, owner, handover } }

pair (인증 = PC 신뢰 키 서명, 토큰 없음)
  요청: { type: "pair", commandId, payload: { challengeId, controller, approval: { actor, approvedAt, shownHash: "sha256:<hex 64>" }, signature } }
  서명 대상: canonicalJson({ domain: "code-agent.master-pair.v1", challengeId, nonce, projectRoot, controller, commandId, approval }) — Ed25519, base64
  결과: { outcome: "enabled" | "rotated", projectId, controller, generation, owner: true, tokenFile, humanChannel: { channelId, expiresAt, ... } }
  오류: unauthorized · stale-state · fenced · conflict · busy · invalid-request · policy-forbids
```

master 쪽 동작(`packages/runner/control-pairing.mjs`, 어댑터 `packages/code-agent-adapter/pairing.mjs`, PC 신뢰 `packages/runner/control-trust.mjs`):

0. PC 신뢰 화면은 code-agent `--preview`의 문구와 `shownHash`를 그대로 쓴다. 제출에는 확인 단어 `trust`와 그 해시가 필요하고, code-agent가 지금 문구의 해시와 다르면 `stale-state`로 거부한다. 서버는 호스트 표지(`CLAUDECODE`·Codex 표지 등)를 지운 환경과 저장소 밖(홈) 작업 폴더에서 code-agent를 부른다. 화면 신뢰를 모르는 code-agent는 `control-trust-unsupported`로 터미널 명령을 안내한다. 이미 신뢰하면 `control-trust-exists`다. 카드의 버튼은 hello의 `trustedControllers`에 대시보드가 없을 때만 나온다. 등록 뒤에는 순회를 바로 다시 돌려 카드가 `제어 연결 가능`으로 바뀐다. 개인 키는 code-agent 키 저장소에만 있고 DB·화면에 남기지 않는다.
1. 확인 화면 내용은 서버가 토큰 없는 hello로 만든다. 경로·제어자·기본 개발 호스트(요청에서 host를 고르지 않을 때)와 준비 상태·요청별 host 선택 지원·연결은 승인 권한이 아니라는 문장·사람 응답 채널 만료 안내를 담고, 그 내용의 해시(`shownHash`, `sha256:<hex>`)를 함께 낸다. `approvedAt`은 사람이 제출한 시각이며 code-agent는 챌린지 발급 시각과 2분 이상 어긋나면 거부한다.
2. 제출에는 프로젝트 버전·`shownHash`·`commandId`·확인 체크가 필요하다. 서버가 내용을 다시 만들어 해시가 다르면 `stale-state`로 거부한다. 프로젝트가 실행·업데이트·사람 응답 전송 중이면 `project-busy`다.
3. `pair.challenge`의 projectRoot·controller·만료를 대조하고 다른 소유자·인계 중이면 서명하지 않는다. 서버 계정의 신뢰 키로 서명해 연결 기록(`control-pairing`, 상태 `sending`)을 먼저 저장한 뒤 보낸다. 개인 키는 서명 순간에만 읽는다.
4. 결과는 owner·generation·저장소 밖 절대 경로의 tokenFile을 확인한 뒤 `bindControl`로 등록하고 `control-paired` 이벤트를 남긴다. `rotated`는 같은 연결의 토큰 갱신이다. 바인딩에는 토큰 파일 경로와 사람 응답 채널 ID·만료만 더한다. 신뢰 키·사람 채널 키는 code-agent 키 저장소(`CODE_AGENT_HOME` 또는 `~/.code-agent`)에서 찾는다.
5. 응답을 잃으면 같은 commandId로 두 번 다시 보낸다. 그래도 모르면 `unknown`으로 남기고 같은 프로젝트의 새 연결을 막는다. 화면·`/api/projects/pair/retry`는 같은 서명을 다시 보내 기록된 결과를 받는다. DB 등록만 실패하면(`bind-failed`) 받은 결과로 등록만 다시 한다.

PC 신뢰는 사람이 화면(확인 단어 `trust`)에서, 페어링은 사람이 화면(확인 체크) 또는 TTY(`project pair`, 확인 단어 `pair`)에서 확인할 때만 한다. 요청 실행기·AI 계획·복구·백그라운드 순회는 hello로 상태를 읽기만 한다. 준비 점검은 연결이 없을 때 원인을 `control-pairing-available`·`control-trust-missing`·`control-owned-by-other`·`control-enabled-unbound`로 나누고, 페어링 미지원 code-agent는 `control-not-bound` 안내를 낸다. host를 고른 요청은 `managedHost.runSelection`이 없으면 `host-selection-unsupported`(프로젝트 설정으로 대신 실행하지 않는다), 고른 방식이 `modes`에 없으면 `host-not-installed`를 낸다. `modes`는 설치된 실행 방식일 뿐 실행 준비가 아니다 — code-agent가 실행 방식별 준비 `managedHost.runReadiness`(`claude`·`codex`·`both.<주 host>`마다 `ready`·`state`·`blocking[{host, code, message}]`)를 알리면 고른 방식의 `ready === true`만 통과하고, 그 밖(설치 확인 필요·프로젝트 신뢰 필요·hook 검토 필요·준비 확인 실패·준비 확인 중, 알리지 않은 방식 포함)은 `host-not-ready`와 상태별 조치(Codex 신뢰·`/hooks` 검토 뒤 `code-agent doctor --host codex`)를 낸다. `runReadiness`를 알리지 않는 code-agent는 고른 주 host의 `hosts.<host>.ready === false`일 때만 `host-not-ready`다. host 없이 접수된 요청은 `managedHost.ready === false`면 `host-not-ready`를 낸다. 프로젝트 카드의 '요청별 host 선택'과 요청 창은 실행 방식마다 준비 상태와 차단 이유를 보인다. 관측한 저장소에 커밋이 없으면 `repository-no-commit`(안내: `code-agent setup baseline`)을 함께 낸다.

교차 검증 host는 Codex 프로젝트 신뢰를 요구하지 않는다. `both`의 준비 상태는 주 host 선택별로 구분한다.

## 실행 — 원자적 접수와 관찰

실행을 관찰할 때 `result` 응답의 `run.developmentReview` 형식 1을 지원한다. 실행 ID, 목표·작업·시도·호출 ID, 계획 버전과 code-agent 작업 ID를 접수 기록과 대조한다. 현재 계획의 마지막 시도에만 판정을 표시한다. 이전 배정이나 이전 회차의 지연 응답으로 현재 결과를 갱신하지 않는다.

판정은 running, passed, findings, stopped, failed, interrupted 중 하나다. `developmentReviewEvidence`에는 판정, 리뷰 회차, 지점 시도 번호, 호스트와 해당 사유 코드만 남긴다. 리뷰 원문과 오류 로그를 이 필드로 전달하지 않는다. 판정은 화면에서 진행 상황을 설명하며 기존 실행 권한과 검증 절차를 변경하지 않는다.

1. 배정·계속 실행은 판단·시도·잠금을 한 트랜잭션으로 저장한 뒤 시작한다.
2. 시작은 `submit` 한 번이다. 새 실행이면 요청에서 고른 host를 `payload.execution`(`{ mode, main? }`)으로, 준비된 지식 인계가 있으면 `payload.knowledge`로 함께 보낸다([agent-knowledge 근거 인계](#agent-knowledge-근거-인계)). commandId는 `inv-<invocationId>`이고 기대 상태 버전(`expect.stateVersion`)과 master 식별자(`links`: 임무·작업·시도·계획 버전·호출)를 함께 보낸다. code-agent가 상태·소유·임대·작업 연결을 한 잠금 안에서 확인하고 받는다. 응답을 잃어 같은 commandId로 다시 보내면 기록된 응답이 돌아오고 실행은 하나다. 같은 commandId에 다른 내용은 `control-conflict`로 거부된다. code-agent가 이어 실행 접수를 응답으로 거부하면(`ok: false` — 재개 판정·임대·소유 등) 실행을 만들지 않았다는 확인이므로 같은 세션의 막힘(`blocked`, 결과의 `control.state: rejected`)으로 남기고 `control-submit-rejected`를 기록한다. 자동으로 다시 보내지 않는다. 통신 실패나 세션이 없는 첫 실행의 거부는 시도를 unknown으로 남긴다. 실행이 시작되면 세션 임대·hook 기록으로 상태 버전이 바뀌므로, 실행 프롬프트는 세션에 기대 상태를 다시 대조시키지 않고 지정된 작업인지만 확인하게 한다. 실행 세션 안의 `code-agent status --json`은 그 실행의 세션으로 임대를 본다. 프롬프트는 검증 계약의 독립 검사와 변경 범위 제약을 code-agent의 수락 기준·테스트 케이스로 옮기지 말라고 알린다 — 독립 검사 ID와 수행 시점, 결과·산출물 기록은 계획의 별도 확인 항목으로 남긴다. master가 반영 동의 판단 전에 확인하고 로컬 커밋 계약에서는 반영 뒤 다시 검사한다. [실제 검증](live-verification.md)을 따른다. 같은 목표에서 이 프로젝트에 앞서 인계된 작업이 있으면 마지막 인계 기준 커밋을 새 작업에만 `codeAgentBase`로 넣어 그 위에서 시작하게 한다(code-agent 접수의 `--base`). 기본 기준 브랜치에서 시작하면 앞선 인계 산출물이 빠지기 때문이다. 기준 판정과 거부 조건은 [같은 목표·프로젝트의 작업 연결](#같은-목표프로젝트의-작업-연결과-task-브랜치)을 따른다. 선행 작업 증거는 요약(작업·프로젝트·검사 결과·산출물 해시·반영 커밋)만 싣는다 — 파일 트리 스냅샷·원격 상태·검사 출력은 master 기록에 남고, 통합 작업처럼 선행이 여럿이면 code-agent 접수 한도(프롬프트 20000자)를 넘기 때문이다.
3. 접수된 실행은 `control-run` 기록으로 남기고, 끝 상태가 될 때까지(끝 상태를 본 뒤 한 번 더) 이벤트를 커서(`control-cursor`: 기록 ID·순번)로 받아 진척·질문·동의·검증·실행·연결 이벤트를 `control-event`로 남긴다. 기록 ID가 바뀌거나 구간이 비면(gap) 누락을 추측하지 않고 스냅샷으로 다시 맞춘다(`control-resynced`).
4. 결과는 code-agent의 결과 근거(종료 코드·최종 메시지·권한 거부·실행 전후 상태·변경 파일·커밋·검증 기록)를 호스트 결과로 옮긴다. 모델의 완료 발언은 요약일 뿐이고, 회차의 처분은 실행 뒤 code-agent 상태와 master의 독립 검증으로 정한다. `unknown`·`abandoned` 실행은 결과로 받지 않고 시도를 unknown으로 남긴다(자동 재실행 없음).

연결 상태(통신), 프로세스 생존(감독·호스트 pid와 heartbeat), 업무 진척(단계·재개 판정)은 code-agent가 따로 보고한다. 통신이 끊긴 것만으로 실패·재배정하지 않는다 — 잠금은 시도가 끝날 때까지 유지되고, 실행은 code-agent 정책(`onMasterDisconnect`)에 따라 계속되거나 협력 정지한다.

## 재시작 뒤 재부착

master가 결과를 받기 전에 멈추면 시도가 `running`으로 남는다. `mission drive`(또는 `mission reattach`)는 그 시도의 commandId로 code-agent의 명령 기록을 조회해 같은 실행에 다시 붙고, 커서 다음부터 이벤트를 받아 결과를 기록한다. 실행을 새로 접수하지 않는다. code-agent가 그 호출을 받은 기록이 없으면(`control-not-submitted`) 실행되지 않은 것으로 보고 시도를 unknown으로 남긴다 — 다시 배정하려면 상태를 대조한 뒤 새 호출로 한다.

## 정지·취소

`mission stop`은 그 시도의 지금 호출로 접수된 실행 하나만 대상으로 한다(commandId `stop-<runId>-<mode>`, `--force`면 끝에 `-force`). 응답의 `requested`는 요청 접수, `stopped`는 끝 상태 확인이다. pause는 hook을 통한 협력 정지이고, 유예가 지나거나 `--force`면 code-agent가 확인된 프로세스만 강제 종료한다(결과에 협력·강제가 구분돼 남는다). 취소는 파일·커밋을 되돌리지 않는다. 시도의 상태는 결과를 받는 쪽(진행 중인 drive 또는 reattach)이 실행의 끝 상태로 남긴다. `mission pause`는 새 배정만 멈춘다. drive가 실행을 따라가는 동안 다른 터미널에서 `mission stop`·`mission relay`·`mission escalations`를 부를 수 있다 — 같은 DB의 쓰기는 잠금이 풀릴 때까지 최대 5초 기다린다.

## 위임 판단

확인 요청의 판단 자료에는 위임 경로, 작업 ID, 작업별 기록 허용 여부와 내보낼 계약 문서의 필수 문구가 들어간다. 독립 검증 뒤에는 실제 변경 경로와 그중 해당 작업의 기록, 설정 파일의 배정 시점 대비 일치 여부를 함께 제공한다. 위임 경로는 권한의 상한이며 제품 변경은 작업과 검증 계약의 허용 경로를 모두 지켜야 한다.

drive는 code-agent 통신 계약 호스트에서 판단기(`--provider`)가 있으면, 판단을 기다리는 시도(`waiting-decision`, 반영 동의는 `verified`)의 확인 요청·업무 질문을 먼저 위임 판단으로 처리한다. 업무 질문의 판단 자료에는 그 질문과 배정·목표에 더해 같은 작업에서 이미 답한 질문(답과 출처 — 사람 답인지 위임 판단인지)이 실린다. 뒤 질문은 앞 답을 전제로 묻고(예: 사람 답을 반영하려 앞 단계로 되감을지), 판단기는 사람이 정한 답을 뒤집거나 넓히지 않는다. 교차 검토의 반려 처리는 [요청 host와 교차 검증](ai-planning.md#요청-host와-교차-검증)을 따른다.

| 분류 | 처리 |
| --- | --- |
| routine | 배정된 목표·완료 조건·허용 범위 안에서 근거로 바로 판단할 수 있다 — 승인 또는 답을 보낸다 |
| ambiguous | 근거가 부족하거나 해석이 둘 이상이다 — 수정 요청(재검토)만 보내고, 그 밖은 "추가 정보 필요"로 사람에게 넘긴다 |
| critical | 범위·정책·보안·데이터·외부 영향·되돌리기 어려운 변경·완료 조건 완화 — 보내지 않고 사람에게 넘긴다 |

- 판단(분류·결론·이유·근거·입력 해시·권한 ID)을 master 기록(`decision` actor `ai-delegate`, `delegation` state `recorded`)에 먼저 남긴 뒤 보낸다. 판단 ID가 commandId(`dec-…`·`ans-…`)라 보내기 전후에 끊겨도 한 번만 적용된다.
- 보내지 않고 사람에게 넘기는 경우(`escalation`): 사람만 하는 동작, master 실행이 준비하지 않은 확인 요청, 판단기 없음, 맞는 권한 없음, 판단 실패, critical, 승인을 내린 ambiguous. 사람에게 넘긴 대상은 사람이 닫을 때까지 다시 판단하지 않는다. 사람이 code-agent에서 직접 처리하면 다음 판단 때 관찰로 닫는다.
- 반영(deliver) 확인은 master의 독립 검증(`verified`)이 끝난 시도에서만 판단한다. 반영 확인의 문서 변경 후보(지식 문서 갱신)는 위임 판단이 적용하지 않는다 — 모두 유지로 보내고 판단기에도 그렇게 알린다. 갱신은 사람이 따로 정한다.
- 보낸 판단이 모두 적용·수정 요청·답으로 끝나고 사람에게 넘긴 것이 없으면 그 회차에 한해 같은 세션을 자동으로 이어 간다(`delegatedTurnId`). 수정 요청을 보낸 회차는 code-agent가 다시 받을 확인 요청을 사람 몫(`needs-human`·`reapproval-required`의 요구 확정·계획·반영 확인)으로 보여도 같은 세션이 고쳐 다시 준비한다 — 이어 가는 프롬프트에 수정 지시 전문을 넣고, 다시 준비한 확인 요청은 다시 판단한다. 그 밖의 회차(사람이 직접 응답한 회차 포함)는 요구가 확정되고 계획이 승인된 경우에만 자동 계속한다.
- code-agent는 권한 범위·준비 세션·보여 준 내용의 해시·상태 버전·중복 사용·회수를 다시 검사하고, 사람의 응답과 같은 적용 함수로 적용하되 원장·동의·영수증에 `master-delegation`(사람 응답 아님)으로 남긴다.
- `mission escalations`는 사람에게 넘긴 판단과 보낸 위임 판단을 보여 준다. 사람에게 넘긴 업무 질문의 사람 답은 `mission relay`로 전달할 수 있다(code-agent가 '관찰되지 않은 사람 답'으로 구분해 남긴다). 확인 요청(동의)은 사람이 code-agent 세션이나 TTY에서 직접 응답한다.
- relay 전송에 실패하면 위임 기록을 `rejected`로 마감하고 오류 코드만 저장한다. 오류 원문은 저장하지 않으며 원래 오류를 호출자에게 돌려준다. 해당 사람 판단 요청은 `open`을 유지하고 성공한 전달에 대해서만 해결 처리한다.

## 검증과 인계

- `exports[].documentPath`를 지정한 작업은 구현과 계약 문서를 함께 반영한다. master가 문서·검사·커밋을 대조한 뒤 후속 호스트에 `dependencyContracts`를 전달하고, 호스트는 첫 planning 담당 배정 전에 `code-agent planning contracts <파일>`로 등록한다. code-agent의 검증된 사본이 담당 입력과 입력 해시에 포함된다. 형식·한도·호환 조건은 [검증 계약](live-verification.md)을 따른다.
- 검증 계약의 `codeAgentRecords: true`는 그 작업의 code-agent 기록(`doc/work/<작업ID>/`, `.code-agent/work/<작업ID>/`, `.code-agent/approvals/<작업ID>/`)을 변경 범위로 허용한다. 제품 파일·다른 작업의 기록은 여기에 들지 않는다.
- 독립 검증은 code-agent 작업이 반영 단계에 닿은 뒤에만 한다(반영 동의를 아직 준비하지 않았거나, 반영 동의 하나가 응답을 기다리는 자리). code-agent의 check·test가 통과했어도 리뷰·통합 검증이 남아 있으면 같은 세션을 먼저 이어 간다. 반영 동의는 그 검증이 끝난 뒤에만 판단한다.
- 반영 판단의 `masterVerification`은 현재 목표·시도와 일치하는 독립 검증 기록의 봉인을 검사한다. 실행 ID와 검사별 통과 여부·종료 코드·출력 및 진단 해시, 산출물 이름·검사 ID 또는 경로·해시를 제공한다. 표준 출력과 진단 원문은 제외한다. 이전 문서에 인용한 실행과 커밋 후 실행은 각각 별도 기록이다.
- 위임 판단이 반영 수정을 요청하면 같은 시도의 봉인된 요약을 `previousVerification`으로 보낸다. 실행 ID와 완료 시각, 검사별 결과·해시와 산출물 연결만 전달한다. 같은 세션에서 `10-pr.md`의 확인 방법에 인용할 수 있다. 새 판단 전에 다시 검사한다.
- 직전 위임 수정 회차가 새 계획·반영 요청을 준비하지 못한 경우 [수동 보완](live-execution.md)의 조건을 확인한다. 이 요청은 승인이나 사람 검토 해제 권한을 주지 않는다.
- 검증 뒤 code-agent 작업이 반영 단계를 떠나거나(되감기) 반영 확인이 위임 수정 요청을 받으면 그 검증으로 인계하지 않는다. 같은 세션을 이어 가고 반영 단계에서 다시 검증한다 — 인계 증거는 다시 한 검증에 결합한다.
- 반영 영수증은 사람이 고른 응답(observed) 또는 `master-delegation` 위임 영수증이어야 한다. 대조 조건은 [반영 대조](delivery-reconciliation.md)를 따른다.
- 반영 뒤 남은 지난 작업의 임대(`other-work`)는 인계를 막지 않는다 — code-agent도 다음 진행 명령에서 넘겨받는 기록이다.

## agent-knowledge 근거 인계

계획 작업이 agent-knowledge 항목(`knowledgeRefs`)을 쓰면 배정 전에 `hello.knowledge` 공지를 읽고, 공통 계약(agent-knowledge `docs/integration.md` 「송신 결정」)대로 정한 참조 목록을 시도에 고정해 새 실행 접수(`submit mode:start`)의 `payload.knowledge`로 보낸다. 필수 참조는 진행 게이트(`requiredGate`)를 공지하고 지금 형식 2를 받는 수신자에게만 형식 2로 간다.

- 이어 실행(`continue`)에는 보내지 않는다. code-agent는 처음 실행의 인계를 작업에 고정하고, 같은 작업 ID로 다른 참조를 보내면 `conflict`로 거부한다.
- 프롬프트 문자열에는 `knowledgeRefs`·`knowledgeRequired`·발췌를 싣지 않는다.
- 필수 참조를 보낼 수 없으면 시도를 만들지 않고 그 작업만 보류 코드로 막는다. 필수 참조를 보낸 시도는 접수 미확인·저장 불일치·진행 게이트 미통과면 `blocked`에 두고 이어 실행·독립 검증·인계를 막는다. 지식 인계로 접수가 거부되면 시도는 unknown이고 같은 호출을 다시 보내지 않는다.
- 재개 코드 `knowledge-blocked`는 상태 조회의 유효한 코드다. 게이트가 재검증 판정이고 수신자가 `knowledge` 명령을 공지했으면 `mission drive`가 같은 참조의 재검증(`knowledge` verify, commandId `kv-<시도ID>`)을 시도마다 한 번 보낸다. 인계 교체(`replace`)는 보내지 않는다.
- 접수·저장 일치·게이트 통과는 완료·검증 증거가 아니다. 지식 인계는 승인·권한 프로토콜과 도구 권한을 바꾸지 않는다.

공지 필드·인계 형식·송신 결정·접수 영수증·게이트 관찰은 [인계 계약](agent-knowledge.md#인계-계약)·[인계 상태](agent-knowledge.md#인계-상태), 코드별 조건과 안내는 [보류 코드](agent-knowledge.md#보류-코드), 임대와 다른 저장소의 남은 제한은 [agent-knowledge 연결](agent-knowledge.md#배정과-code-agent-인계)을 따른다.

## 제어권 인계

`project handover`는 지금 소유자만 보낸다. code-agent가 실행을 협력 정지로 멈추고 끝난 것을 확인한 뒤 세대를 올려 넘기며, 그 세션의 작업 임대를 푼다. heartbeat 만료나 오래된 임대만으로 넘기지 않는다. 넘어가면 이 연결은 소유자가 아니고 이전 세대의 상태 변경 요청은 `control-fenced`로 거부된다. 새 제어자는 `project accept`로 새 세대를 인수한 뒤 연결을 다시 맺는다 — 인수 전에는 새 제어자의 실행·판단도 받지 않는다. 인계 도중 끊기면 code-agent가 기록한 단계부터 이어 간다.

## 시험

자동 회귀의 범위·시험 파일·실제 연동과 대역의 구분은 [검증 기준](verification.md)을 따른다.
