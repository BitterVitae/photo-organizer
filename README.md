# photo-organizer

iCloud 사진을 시간과 장소의 흐름으로 분석해 여행·등산·전시 같은 사건 단위로 정리한다.
명세는 [docs/SPEC.md](docs/SPEC.md), 명세와 다르게 정한 점은 [docs/decisions](docs/decisions/0001-macos-source-and-sync.md)에 있다.

## 실행

Node 23.6 이상이 필요하다. 터미널에 사진 보관함 읽기 권한이 있어야 한다.

```sh
pnpm install
pnpm cli sync             # 새 사진을 읽고 분류해 앨범과 폴더까지 한 번에(승인 두 번). 화면의 '새 사진 동기화' 버튼과 같다
pnpm cli collect          # 보관함 읽기(사진·앨범·메타데이터). 사진 파일은 건드리지 않는다
pnpm cli analyze          # 사진을 사건(여행·등산·전시…)으로 묶기
pnpm cli albums           # 확정한 사건을 사진 앱 앨범으로 더하기(승인 필요)
pnpm cli status           # 현황
pnpm web                  # 브라우저에서 보기
pnpm desktop              # Electron 앱으로 보기
pnpm install:mac --login-item   # 앱을 /Applications 에 설치하고 로그인할 때 시작(--uninstall 로 지운다)
pnpm icons                # build/icon.svg 를 고친 뒤 앱 아이콘 다시 만들기
pnpm cli plan [개수]       # 동기화 계획 만들기. 아직 아무것도 받지 않는다
pnpm cli plan-approve 1   # 내용 확인 후 '승인'을 입력하면 실행
pnpm cli plan-run 1       # 이미 승인한 계획이 중단됐을 때 이어서
pnpm cli plan-cancel 1    # 계획 취소
pnpm cli plans            # 계획 목록
pnpm verify                     # 타입 검사 + 테스트
```

## 관리 폴더

```text
~/Pictures/PhotoOrganizer/
├── Originals/2024/02/…                          원본. 사진마다 한 벌
├── Albums/2024/등산/05-04 …                     사진 앱의 연도 폴더와 같은 구조(복제본, 용량 거의 안 씀)
└── Database/photo_organizer.db
```

핸드폰이나 Mac 에서 앨범을 고친 뒤 `collect` → `plan` → `plan-approve` 를 하면 폴더도 똑같이 바뀐다.
iCloud 에서 지운 사진은 관리 폴더에 남는다.

| 환경 변수 | 기본값 |
|---|---|
| `PHOTO_ORGANIZER_LIBRARY` | `~/Pictures/Photos Library.photoslibrary` |
| `PHOTO_ORGANIZER_DATA_DIR` | `~/Pictures/PhotoOrganizer` |

## 진행 상황

- [x] Phase 1: 스캔, EXIF·GPS·고도, 해시, SQLite
- [x] Phase 2: 날짜·장소 묶기, 이벤트 후보
- [ ] Phase 3: 신뢰도·여행 연결은 됨. 애매한 사진 AI 분석은 사진을 외부로 보내므로 동의 후 진행
- [x] Phase 4: 검토 화면(확정·보류·이름·카테고리·합치기·나누기·옮기기)
- [ ] Phase 5: 원본 다운로드와 앨범 구조 복제(구현됨, 실제 다운로드는 첫 승인 때 확인), 새 분류를 iCloud 앨범으로 반영
