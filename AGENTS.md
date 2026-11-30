# master-agent 작업 지침

## 커밋 메시지와 기존 변경 보존

커밋 메시지는 [docs/commit-convention.md](docs/commit-convention.md)와 .gitmessage를 따른다. 첫 줄은 현재 Git 브랜치에서 계산한 식별자, 둘째 줄은 한국어 제목이다. 빈 줄 뒤 실제 변경 항목을 두 개 이상 적고, 검증 명령과 이번 실행 결과·범위를 기록한다. FAIL/NOT_RUN에는 원인과 후속 조건을 적으며 이전 티켓·테스트 수·PASS를 복사하지 않는다.

설치는 node scripts/git/install-commit-hooks.mjs, 검사는 node --test scripts/git/commit-message.test.mjs로 수행한다. 기존 훅·전역 설정·사용자 변경과 인덱스를 보존하며 요청 밖 파일을 add/reset/restore하지 않는다. 훅 설치는 커밋·푸시 권한을 뜻하지 않는다. 이 규칙은 자동 생성 영역 밖에서 유지한다.
