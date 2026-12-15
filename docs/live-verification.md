# 실제 검증과 자동 진행

live 작업의 완료는 모델 요약이 아니라 파일 변경 범위, 실제 검증 명령, code-agent 승인·검증 상태, 외부 작업 종료 관측으로 판단한다. `drive`는 현재 계획에서 가능한 배정·검증·인계·후행 작업을 이어가며, 사람 승인과 실패를 기다리는 지점에서 멈춘다. UI 없이 이 실행 계약을 먼저 사용한다.

관리 실행의 신규 배정과 이어 실행 모두 반영 동의를 판단하기 전에 master가 등록된 독립 검사를 직접 실행하고 산출물을 확인한다고 안내한다. `code-agent-commit` 계약에서는 커밋과 영수증 대조 후 같은 검사를 다시 실행한다. 반영 후 검사는 반영 전 검사나 동의를 대체하지 않는다. 개발 호스트는 프로젝트 테스트를 수행하며 외부 검사 스크립트를 개발 작업 안에서 직접 실행하지 않는다.

## 배정 전 검증 계약

계획 작업마다 정확한 변경 파일, 완료 조건을 검사할 명령, 실제 산출물 연결을 등록한다. 계획 생성 AI가 임의의 테스트 명령을 실행하도록 허용하지 않는다. 검증 계약은 운영자가 CLI로 등록하는 실행 입력이며, 프로젝트 정책과 계획 범위에 맞는지 확인해야 한다.

후속 작업이 사용할 함수 계약은 선택 필드 `exports`에 등록한다. 이 필드가 없는 계약은 함수 계약 없이 검증한다. 검증 템플릿에도 같은 필드를 사용할 수 있다.

```json
{
  "schemaVersion": 1,
  "taskId": "implement-invoice",
  "allowedPaths": ["src/subtotal.mjs", "test/subtotal.test.mjs"],
  "checks": [{
    "id": "subtotal-test",
    "executable": "C:/Program Files/nodejs/node.exe",
    "args": ["--test", "test/subtotal.test.mjs"],
    "criterionIds": ["negative-input"],
    "timeoutMs": 60000
  }],
  "artifacts": [{ "name": "test-report", "checkId": "subtotal-test" }],
  "exports": [{
    "id": "subtotal",
    "path": "src/subtotal.mjs",
    "symbol": "subtotal",
    "inputs": [{ "name": "amount", "type": "number", "range": "유한한 0 이상의 값" }],
    "returns": { "type": "number", "description": "입력 금액 반환" },
    "errors": [{ "type": "RangeError", "when": "타입 또는 범위 위반" }],
    "checkIds": ["subtotal-test"]
  }]
}
```

`exports`는 최대 16개·JSON 직렬화 기준 6000자이며 ID 중복, 잘못된 상대 경로, 연결되지 않은 검사 ID를 거부한다. 실제 검증이 성공하면 각 계약에 소스 파일 해시와 선언 해시를 결합해 검증 기록에 저장한다. 파일이 없거나 연결 검사가 실패하면 계약 증거를 만들지 않는다. 반영 인계 뒤에는 증거 ID·프로젝트·검증 실행·트리 해시·반영 커밋을 포함한 `inputContracts`를 후속 호스트의 접수/이어 실행 및 승인·질문 판단에 전달한다. 간접 의존 작업의 계약도 포함하고, 이후 인계에서 원본 파일이 달라졌으면 `stale-contract`로 재검토를 요구한다.

모델이 임의로 계약을 추출하거나 테스트 통과만으로 선언의 의미 전체를 증명하는 기능은 아니다. 운영자가 계약과 검사를 함께 등록해야 한다. 출처가 없는 계약은 자동으로 만들어 넣지 않는다.

### code-agent 담당 입력에 계약 등록

`exports` 항목에 `documentPath`(예: `contracts/subtotal.md`)를 추가하면 code-agent의 검증된 의존 계약으로 연결한다. 해당 문서를 작업의 허용 변경 파일과 `allowedPaths`에 포함하고 `delivery.mode: "code-agent-commit"`을 지정해야 한다. 작업 시작 전에 code-agent의 단계 `outputDirs`에도 문서 위치를 등록한다. 호스트는 아래 네 줄을 `JSON.stringify` 형식 그대로 문서에 기록한다.

```text
symbol: "subtotal"
inputs: [{"name":"amount","type":"number","range":"유한한 0 이상의 값"}]
returns: {"type":"number","description":"입력 금액 반환"}
errors: [{"type":"RangeError","when":"타입 또는 범위 위반"}]
```

master는 문서 원문·검증 시점의 SHA-256·반영 커밋의 일반 파일 내용을 대조한다. 후속 프롬프트의 `dependencyContracts`에는 실제 저장소 루트, 문서 경로, 커밋, SHA-256과 위 네 줄의 claim을 담는다. `inputContracts`에는 기존 소스·검증 출처와 문서 해시도 남는다. Windows 저장소 경로는 실제 파일시스템의 대소문자로 전달한다.

후속 호스트는 전달 JSON을 `doc/work/<작업ID>/dependency-input.json`에 저장하고, 계획 단계의 첫 담당 배정 전에 `code-agent planning contracts <파일>`로 등록한다. code-agent가 원본과 커밋을 다시 검증해 담당 입력·입력 해시에 사본을 연결한다. 이 명령을 지원하는 code-agent 빌드가 필요하며 등록 실패를 프롬프트 전달만으로 대체하지 않는다. 같은 출처가 등록된 이어 실행은 재등록하지 않는다. 등록 사본은 반영 커밋에 고정되며, code-agent는 이후 제공 저장소의 커밋·작업 트리 변경을 채택하지 않고 drift로만 알린다. master는 이후 기록한 프로젝트 트리의 계약 소스·문서 해시가 달라지면 후속 인계를 `stale-contract`로 막는다.

문서는 128KiB 이하, 후속 등록 묶음은 최대 20개이며 원문을 포함한 code-agent 사본 전체도 128KiB 이내여야 한다. `documentPath`가 없는 계약은 구조화 프롬프트로 인계한다. 기존 계약의 재인용은 새 사람 답이나 승인이 아니며, 필요한 경우 code-agent의 계약 답 출처 기록 절차를 따른다.

모든 입력을 합친 프롬프트가 code-agent의 20000자 한도를 넘으면 `handoff-context-limit`으로 접수 전에 중단하고 예약도 남기지 않는다. 계약을 조용히 잘라 보내지 않으므로 이 경우 작업 범위·계약을 나눠 계획을 보완한다.

`taskId`, `criterionIds`, 산출물 name은 활성 계획과 일치해야 한다. 모든 작업 조건과 산출물에 연결이 있어야 한다. 산출물은 검증 명령의 실제 stdout에 `checkId`로 연결하거나, Git에서 확인되는 실제 파일에 `path`로 연결한다. 체크 명령의 종료 코드 0과 파일 해시가 증거가 되며, 선언한 테스트가 업무 조건을 제대로 검사하는지는 계약 작성·리뷰의 책임이다.

`allowedPaths`는 디렉터리나 와일드카드가 아닌 정확한 상대 파일 경로다. code-agent가 생성하는 작업 문서도 변경한다면 그 경로를 포함해야 한다. 자동 발급 ID를 아직 모를 때는 새 작업의 `--work <지정ID>`로 ID를 정해 두고 문서 경로를 등록할 수 있다. 기존 정책·계약 근거 파일 변경은 검증 계약에 들어 있어도 재검토가 필요하다.

명령은 프로젝트 경로에서 셸 없이 실행한다. executable은 절대 실행 파일 경로이며 `.cmd`·`.bat`·`.ps1`·`.sh` 래퍼는 받지 않는다. npm 테스트는 Node 실행 파일과 npm CLI JS 진입점을 args에 지정할 수 있다. 이 기능은 명령 실행 권한을 제한하는 샌드박스가 아니므로 등록한 명령의 동작을 신뢰할 수 있어야 한다.

```powershell
master-agent mission verification <목표ID> <계약JSON> --revision <목표버전>
master-agent mission drive <목표ID> --control
```

`advance`는 한 단계만 수행하고 `drive`는 가능한 전이를 반복한다. 작업 선택은 고정 계획의 의존 관계와 현재 상태에 따른다. AI 분석·재계획은 `mission analyze`·`mission replan`과 같은 경로가 담당하며, `--provider`를 지정한 drive·advance만 그 경로를 호출한다. 막혔을 때 `blockers`와 `mission show`의 시도·판단·검증 기록을 확인한다. 자동으로 기존 외부 작업을 가져오거나 실패한 호스트를 반복 실행하지 않는다.

## 재사용 검증 템플릿

작업마다 등록하는 `mission verification` 계약 외에 목표 단위로 재사용을 명시한 계약을 등록할 수 있다.

```powershell
master-agent mission verification-template <목표ID> template.json --revision <버전>
```

```json
{
  "id": "invoice-negative-input",
  "projectId": "invoice",
  "domain": "invoice",
  "kinds": ["implementation", "verification"],
  "criteria": ["negative"],
  "outputs": ["test-result"],
  "recipe": {
    "schemaVersion": 1,
    "allowedPaths": ["subtotal.mjs"],
    "checks": [{
      "id": "negative-input",
      "executable": "C:/Program Files/nodejs/node.exe",
      "args": ["test-negative.mjs"],
      "criterionIds": ["negative"],
      "timeoutMs": 10000
    }],
    "artifacts": [{"name": "test-result", "checkId": "negative-input"}]
  }
}
```

실제 Node 경로와 프로젝트에 존재하는 테스트를 사용한다. 템플릿 등록은 해당 목표에서 프로젝트·도메인·작업 종류·완료 조건·변경 파일·산출물 범위 안의 반복 검증을 허용하는 설정이다. 명령의 의미와 완료 조건 연결은 최초 등록에서 확인해야 한다.

AI 계획 입력에도 템플릿을 전달한다. drive는 현재 작업에 맞는 템플릿이 정확히 하나일 때 판단 기록을 남기고 검증 계약을 자동 연결한다. 파일 허용 범위는 현재 작업이 요구한 정확한 경로로 좁힌다. 조건의 ID 또는 의미, 프로젝트 경로, 도메인, 작업 종류, 산출물·수정 범위가 맞지 않거나 여러 템플릿이 겹치면 자동 선택하지 않는다. 모델이 임의의 실행 명령을 생성하는 방식은 지원하지 않는다.

재계획 시 템플릿은 유지하지만 이미 실행한 검증 계약·성공 증거는 재사용하지 않는다. 새 작업마다 템플릿 적합성을 다시 검사한다. 템플릿을 등록하지 않은 목표는 작업별 계약 등록이 필요하다.

## 검증과 인계

대시보드에서 접수한 요청의 계약이 빠져 있으면 공통 요청함의 **실행 전 검증 방법 확인**에서 대기 작업 전체를 등록할 수 있다. 계획의 파일 경로를 모두 포함하고 작업마다 명령·인자·시간 제한·조건 연결·산출물의 파일 또는 검증 출력 연결을 확인한다. code-agent 작업 기록 허용 여부도 별도 선택한다. 최종 확인과 제출 후 전체 계약을 한 트랜잭션으로 저장하므로 일부 계약의 오류가 앞선 등록만 남기지 않는다. 한 번 등록한 접수의 재전송은 실행기를 중복 시작하지 않는다. 이 화면은 delivery·exports를 입력받지 않으므로 그런 계약은 JSON 계약 파일과 `mission verification` CLI로 등록한다.

배정 시 Git 루트·HEAD와 추적 파일 및 무시되지 않은 미추적 파일의 내용 해시를 저장한다. 기존 작업 트리 변경은 배정 기준의 일부로 보존하며 이후 변경만 비교한다. 삭제·추가·이름 변경도 경로 차이에 포함된다. 하위 저장소 경로, 링크·junction·submodule, 과도한 파일 개수·크기는 거부한다. 현재 한계는 파일 2만 개, 파일당 32MiB, 총 256MiB이며 운영 정책값이 아니다. Git이 무시하는 빌드 산출물·파일 전체를 검사하는 기능은 아니다.

`verify`는 다음을 확인한다.

1. 현재 계획·시도·프로젝트 잠금과 등록된 검증 계약이 일치한다.
2. code-agent의 같은 작업에서 요구 확정·계획 승인이 유효하고, 현재 트리와 결합된 check·test 성공 기록이 있다. 열린 질문·동의·차단 발견이 없어야 한다. 최종 반영 동의를 기다리는 상태에서도 로컬 검증은 가능하다.
3. HEAD가 배정 기준과 같고, 변경 파일이 정확한 허용 경로 안에 있다. 정책·계약 근거와 다른 프로젝트의 인계된 파일도 대조한다.
4. 판단과 verification-run 시작 기록을 먼저 저장하고 실제 검증 명령을 순서대로 실행한다.
5. 모든 명령이 성공하고, 전후 파일·HEAD·원격 상태가 같아야 verified가 된다. stdout 일부와 전체 해시, 조건 연결, 실제 산출물 해시를 보존한다.

필수 지식 근거를 실은 시도는 `verify`와 `handoff` 모두 그 인계가 진행을 막지 않을 때만 수행한다. 접수 미확인·거부, 저장 대조 `mismatch`, code-agent 진행 게이트의 재계획(`failed`)·재검증(`unverified`) 판정이면 해당 지식 코드로 거부한다. 재확인 통과 관찰은 완료 증거가 아니며 위 검증을 대신하지 않는다. 막는 조건과 코드는 [인계 상태](agent-knowledge.md#인계-상태)를 따른다.

verified는 잠금 해제가 아니다. code-agent에서 작업을 마치고 임대를 해제한 뒤 `handoff`를 수행한다. 현재 관측이 no-work이고 활성 작업·접수·동의·임대가 없으며 검증 후 파일 내용이 같을 때만 작업을 succeeded로 바꾸고 잠금을 해제한다. 인계된 트리는 후속 검사의 체크포인트이며 새 code-agent 작업의 기준 커밋은 [작업 연결 계약](code-agent-control.md#같은-목표프로젝트의-작업-연결과-task-브랜치)으로 선택한다.

no-work만으로 커밋·반영 승인을 증명할 수는 없다. 여기서 succeeded는 등록된 로컬 완료 조건과 검증된 산출물의 인계를 뜻하며, 커밋·push·배포 완료를 보증하지 않는다. 배정 전 delivery 계약을 등록하면 지정한 기록 파일의 변경, 커밋 내 영수증과 반영 후 독립 테스트를 대조한다. [반영 기록·관측 복구](delivery-reconciliation.md)의 계약을 따르며, 등록되지 않은 변경은 여전히 차단한다.

```powershell
master-agent mission verify <목표ID> <시도ID> --revision <목표버전> --expect-state <원격버전> --cli <code-agent경로> --control
master-agent mission handoff <목표ID> <시도ID> --revision <목표버전> --expect-state <원격버전> --cli <code-agent경로> --control
master-agent mission complete <목표ID> --revision <목표버전>
```

모든 계획 작업의 인계와 조건별 실제 증거, 최종 파일 내용을 확인하면 목표가 succeeded가 된다. 다중 프로젝트 계획에는 모든 선행 작업을 묶는 통합 검증이 필요하다. 검증·인계 후 파일 변경이나 증거 훼손이 발견되면 후행 배정과 목표 완료를 거부한다. 내용 해시는 변경 탐지용이며 DB 자체에 대한 서명·권한 격리 수단은 아니다.

인계 후 task 브랜치 요청의 실패는 succeeded를 바꾸지 않는다. PR 준비 상태와 미처리 요청은 [반영 검증·PR 안내·인계 후 복구](delivery-reconciliation.md)에서 별도로 확인한다.

## 실패와 재개

- 명령 실패: verification-failed로 남기고 잠금을 유지한다. 기존 호스트를 명시적으로 continue해 수정하거나 같은 시도를 재검증한다. drive는 실패를 무한 재시도하지 않는다.
- 시간 초과·실행 중 변경·관측 불가: unknown으로 격리한다. 자동 재실행·잠금 해제는 하지 않는다.
- 검증 중 pause: 실행 중인 명령을 강제 취소하지 않으며 다음 명령의 시작을 막는다. 돌아온 결과로 일시 정지를 해제하지 않는다.
- 프로세스 중단으로 verifying이 남음: mission unknown으로 미확인을 기록할 수 있다.
- 검증 계약 없이 배정한 시도(기준 스냅샷 없음): `invalid-state`로 검증을 거부하며 소급 승인하지 않는다. 호스트 기록의 점검·복구가 필요하다.

`drive/advance`에 `--provider codex|claude`를 지정하면 실패 근거를 분석하고 기존 범위에서 수정·재검증한다. 개별 명령·한도·보류 규칙은 [자동 복구](recovery.md), 반환 기록이 있는 unknown 시도의 대조는 [중단 처리](interruption.md)를 따른다.
