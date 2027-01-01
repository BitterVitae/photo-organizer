# photo-organizer

iCloud 사진을 읽어 사건 단위로 분류하고, 승인받은 것만 관리 폴더와 동기화한다. 웹과 Electron 이 같은 화면과 기능을 쓴다.

- 규칙: @.claude/rules/safety.md @.claude/rules/structure.md
- 기능 추가·변경은 `build-feature`, 확인은 `verify`, 검토는 `review-change` 스킬을 따른다.
- 명세는 `docs/SPEC.md`, 명세와 다르게 정한 점은 `docs/decisions/`. 둘이 다르면 결정 문서가 우선이다.
- DB 구조는 `backend/store/src/store.ts` 의 `MIGRATIONS` 끝에 추가해서 바꾼다.
- 끝내기 전에 `pnpm verify` 를 통과시킨다.
