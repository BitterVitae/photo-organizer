# 구조 규칙

| 폴더 | 맡는 일 | 쓸 수 있는 것 |
|---|---|---|
| `shared/foundation` | 상수·기본값 표 | 없음 |
| `shared/api` | 명령 표, 인자 검증, 주고받는 타입 | foundation |
| `backend/library` | 사진 보관함 읽기, EXIF, 해시, 썸네일 | shared |
| `backend/store` | SQLite 구조, 계획, 조회 | shared, library |
| `backend/engine` | 수집·동기화 실행 | shared, library, store |
| `backend/host` | 명령 처리기, 승인 창, 웹 게이트웨이 | shared, backend |
| `frontend/ui` | 화면(Svelte). 웹과 Electron 이 같이 쓴다 | shared |
| `frontend/agent` | CLI 와 웹 서버 시작 | shared, engine, host |
| `frontend/desktop` | Electron 껍데기 | shared, engine, host, ui |

- 기능은 `backend/` 에 한 번만 만든다. IPC 와 HTTP 는 같은 명령 처리기로 넘기기만 한다.
- `frontend/ui` 는 Node·Electron 을 모른다. 전송은 `PhotoClient` 로 주입받는다.
- 브라우저 저장소(localStorage·sessionStorage)는 `frontend/ui/src/browser-storage.ts` 의 `BrowserStorage` 로만 읽고 쓴다. 이름과 위치는 `STORAGE`(`defaults.ts`)에 둔다.
- 새 기능은 명령 표(`shared/api/src/commands.ts`)에서 시작한다. 그래야 두 환경에 함께 생긴다.
- 상수·기본값·이름은 `shared/foundation/src/defaults.ts` 한 곳에만 둔다. 사건 분류의 기준값·라벨·장소 이름 규칙만 `shared/foundation/src/analysis.ts` 에 둔다.
- 함수·문구·판단 기준도 한 곳에서만 정의한다(SSOT). 여러 환경이 같이 쓰는 계획 문구와 상태 이름은 `shared/api/src/plan.ts`, 사진 선별 조건은 `backend/store` 에 둔다.
- 분류와 폴더 구성은 전략이다(`shared/api/src/strategy.ts`, 결정 0006). 앨범 경로를 전략 밖에서 만들지 않는다. 고를 수 있는 전략은 `backend/host/src/strategies.ts` 에 등록한다. 사용자가 만드는 것의 값과 검사는 `shared/api/src/custom.ts` 에 둔다(결정 0010).
- 화면에 보이는 말은 한국어로 쓰고 `t`(화면), `c`(앨범·사건 이름), `stored`(DB), `msg`(상수 표)를 거친다. 영어는 `shared/foundation/src/en.ts` 에만 둔다(결정 0008).
- 카테고리와 사진 내용의 이름은 `shared/foundation/src/names.ts` 를 거쳐 보여 주고 앨범에 쓴다(결정 0011).
- 예약의 작업과 프리셋은 `shared/api/src/schedule.ts`, Cron 해석은 `cron.ts` 한 곳에 둔다(결정 0009).
- 의존 방향은 `scripts/check-boundaries.mjs` 가 검사한다.
