# photo-organizer

iCloud 사진을 읽어 사건 단위로 분류하고, 승인받은 것만 관리 폴더와 동기화한다. 웹과 Electron 이 같은 화면과 기능을 쓴다.

- 규칙: @.claude/rules/safety.md @.claude/rules/structure.md
- 기능 추가·변경은 `build-feature`, 확인은 `verify`, 검토는 `review-change` 스킬을 따른다. 사진이 잘못 분류됐다는 요청은 `tune-classification` 을 따른다.
- 명세는 `docs/SPEC.md`, 명세와 다르게 정한 점은 `docs/decisions/`. 둘이 다르면 결정 문서가 우선이다.
- DB 구조는 `backend/store/src/store.ts` 의 `MIGRATIONS` 끝에 추가해서 바꾼다.
- 끝내기 전에 `pnpm verify` 를 통과시킨다.

## 하네스

에이전트·스킬 구성을 바꾸거나 점검할 때는 `harness:harness`, 반복된 문제를 규칙에 반영할 때는 `harness:evolve` 를 쓴다. 생성한 구성도 위 안전 규칙을 따르고, 구현은 메인이 하고 검토만 나눈다.

| 날짜 | 변경 내용 | 대상 | 사유 |
|---|---|---|---|
| 2027-01-01 | harness 2.2.0 적용, 분류 담당 추가 | `tune-classification`, `classification-reviewer`, `review-change` | 분류 예외 요청이 반복됨 |
| 2027-01-01 | 앱 재설치 단계, 확정한 사건 보호 규칙, 실제 구조 반영, 스킬 스크립트 타입 검사 | `tune-classification`, `verify`, `rules/`, `tsconfig.json` | 설치된 앱에 이전 규칙이 남았고 문서가 코드와 달랐음 |
