# 프로젝트 간 연동 진단과 재검증 대상 조회

`master-agent` 루트에서 실행한다. 같은 상위 폴더에 신뢰하는 형제 저장소를 둔다. 이 도구는 지정한 빌드와 입력 파일을 읽으며 목표 DB, 에이전트 실행 기록, 운영 서비스에 접속하지 않는다. 모델 실행·배정·승인·게시·재검증 작업을 시작하지 않는다.

## 설치와 계약 확인

```powershell
npm.cmd run integration -- doctor
npm.cmd run integration -- doctor agent-planning agent-review
npm.cmd run integration -- doctor orca-orchestration-template
```

이름을 생략하면 아래 다섯 프로젝트를 검사한다. 필요한 이름만 나열할 수 있다. 선택 항목인 Orca는 Python 3.10 이상에서 안내서 원본과 생성본을 대조한다. 외부 서비스 연결은 NOT_RUN이다.

| 대상 | 확인 범위 |
|---|---|
| master-agent | Node.js 지원 범위, 런타임 의존성, CLI 파일 |
| project-template-framework | 문서 필드 소비 이력 응답 1 |
| agent-knowledge | 검색·항목·상태 형식 2, 참조 검사·임대 형식 1, master 프로필 정보 |
| agent-planning | 공통 패키지 연결과 빌드, 요청·결과·실행·수신 v2, 계획 추적 1과 외부 리뷰 지원 |
| agent-review | 공통 패키지 연결과 빌드, 요청·결과·실행·수신 v2, 계획·구현 검토 지원 |

`checks`에서 실패한 프로젝트의 `code`, `missing`, `action`을 확인한다. 설치를 복원하거나 호환 빌드로 맞춘 뒤 같은 명령으로 다시 확인한다. 워커별 설치 순서는 해당 저장소의 `npm.cmd run doctor`에서 확인할 수 있다. 버전 조회만으로 실제 색인이나 모델의 준비 상태를 알 수 없다. code-agent 실행 파일은 호출하지 않는다.

## 정책 변경에서 계획과 리뷰까지 추적

최신 문서 원본에서 `project-docs consumers`로 소비 이력을 조회한다. 각 계획이 **당시 사용한** 전달 ID와 요구 ID를 연결한다. 새로 발급받은 전달 ID를 이전 계획에 붙이면 기존 영향을 놓칠 수 있다.

다음 예제는 신뢰하는 로컬 입력 파일을 한 폴더에 모은 경우다. 원문과 내부 증거가 들어 있으므로 저장소 밖의 비공개 폴더에서 `assemble.mjs`로 저장해 실행한다. 응답의 본문과 해시를 그대로 보존한다.

```js
import { readFileSync, writeFileSync } from 'node:fs';
const read = name => JSON.parse(readFileSync(name + '.json', 'utf8').replace(/^\uFEFF/, ''));
const request = read('plan-request');
const { record } = read('original-consume');
const input = {
  schema: 'master-agent.integration-input', schemaVersion: 1,
  consumers: read('consumers'),
  plans: [{ request, response: read('verified-plan'), links: [{ run: record.run, requirement: 'R1' }] }],
  reviews: [{ planRequestId: request.requestId, request: read('review-request'), response: read('review-result') }]
};
writeFileSync('input.json', JSON.stringify(input), { flag: 'wx' });
```

- `original-consume.json`은 최초 `consume` 응답이다. 이미 전달 ID를 알고 있다면 `links`에 직접 쓸 수 있다. `links`는 계획을 작성한 쪽에서 확인한 대응 관계다. 한 필드를 여러 요구가 쓰면 쌍마다 한 번씩 넣는다.
- `verified-plan.json`은 v2 plan 요청에 대한 `verify-draft` 또는 `prepare-publication-acceptance`의 추적 형식 1 응답이다. `review-result.json`은 리뷰 결과 v2 또는 그 결과를 담은 수신 제안이다. 리뷰가 없으면 `reviews: []`로 둔다.
- 처리에 실패한 요청에는 해당 오류 JSON을 `response`에 넣고 미수신은 null로 둔다. 오류에 요청 ID가 없어 호출자가 연결한 경우 `correlation: "caller"`로 구분한다. 서로 다른 프로젝트·업무·회차·상위 배정의 요청은 연결할 수 없다. 한 입력 안의 요청 ID는 중복될 수 없다.

```powershell
node scripts/integration.mjs trace "D:\private\input.json"
node scripts/integration.mjs trace "D:\private\input.json" sample-review-1
```

끝에 계획 요청 ID, 리뷰 요청 ID 또는 상위 목표 ID를 지정하면 해당 계획과 연결된 리뷰만 조회한다. `chains`에는 요청·배정·결과 ID, 처리 상태, 실패 코드와 질문·지적 ID가 담긴다. `reverify`에는 변경되거나 사라진 필드별로 요구·수락 기준·작업·테스트·리뷰가 표시된다. 리뷰 기준 ID가 일치하지 않으면 해당 리뷰 전체를 확인한다. `latest: false`인 이전 전달도 당시 값으로 비교한다.

| 결과 | 종료 코드 | 조치 |
|---|---|---|
| PASS 또는 UNCHANGED | 0 | 진단을 통과했거나 조회한 계획의 연결 필드 값이 같다. |
| REVERIFY | 1 | 관련 계획과 테스트, 리뷰를 다시 확인한다. |
| INCOMPLETE | 1 | `issues`에서 원본 오류, 누락된 연결, 요청 실패와 보완 사항을 확인한다. 이미 식별한 재검증 대상은 유지한다. |
| 진단 FAIL | 1 | 각 프로젝트의 누락 항목을 복원한다. |
| 입력·계약 오류 | 2 | 파일 형식, 조회 ID와 프로젝트·배정 연결을 확인한다. |

조회는 제공한 보관본의 범위에 한정된다. 모든 계획이 포함됐는지, 전달과 요구의 업무상 연결이 맞는지, 파일이 현재도 유효한지 별도로 확인한다. 출력은 현재 승인 또는 검증 결과를 대체하지 않는다.

## 합성 연동 회귀 검사

형제 프로젝트의 빌드와 테스트용 예제가 있는 환경에서 `npm.cmd run test:integration`을 실행한다. 임시 Git 저장소에서 정책 값을 두 번 전달하고 합성 지식 검색, 계획 검증, 리뷰 결과 대조, 이전 계획의 영향 조회까지 확인한다. 계약 누락·다른 배정·미수신·일부 연결 누락과 같은 입력의 반복 조회도 검사한다. 실제 AI 호스트와 운영 자료는 사용하지 않는다.
