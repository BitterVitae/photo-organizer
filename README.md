<div align="center">

<img src="frontend/desktop/build/icon.png" width="128" alt="Photo Organizer 아이콘">

# Photo Organizer

**iCloud 사진을 여행·등산·전시 같은 사건으로 묶어, 사진 앱 앨범과 내 Mac 폴더로 정리합니다.**

![macOS](https://img.shields.io/badge/macOS-000000?logo=apple&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2023.6-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-44-47848F?logo=electron&logoColor=white)

<img src="docs/images/events.png" width="860" alt="사진을 일본 여행, 강원도 등산, 서울 전시 등으로 묶은 사건 화면">

<sub>시험용 가짜 사진으로 찍은 화면입니다.</sub>

</div>

## 특징

- **사건으로 묶습니다.** 날짜만 보지 않고 장소와 하루의 흐름을 함께 봅니다. 출국 전날의 공항 사진은 그 여행에, 전시를 보고 먹은 점심은 그 전시에 들어갑니다.
- **버튼 하나로 끝납니다.** `새 사진 동기화` 가 읽기, 분류, 앨범 만들기, 폴더 저장을 이어서 합니다.
- **사진은 밖으로 나가지 않습니다.** 사진 앱이 Mac 에 만들어 둔 위치와 장면 정보만 씁니다.
- **원본을 건드리지 않습니다.** 사진 보관함은 읽기만 하고, 사진 앱에는 앨범을 더하기만 합니다.
- **Mac 앱, 웹, 터미널**이 같은 기능을 씁니다.

## 어떻게 정리되나

```mermaid
flowchart LR
  A[사진 보관함<br/>읽기 전용] --> B[사건으로 묶기]
  B --> C{승인}
  C --> D[사진 앱 앨범]
  D --> E[Mac 관리 폴더]
```

사진 앱과 폴더가 같은 구조를 갖습니다.

```text
~/Pictures/PhotoOrganizer/
├── Originals/2026/04/…              원본. 사진마다 한 벌
├── Albums/2026/
│   ├── 해외여행/04-11 일본 여행/     여러 날이면 날짜마다
│   ├── 등산/05-04 강원도 등산/
│   ├── 일상/03월/                   일상·캡처·받은 사진은 월별
│   └── 맛집·음식/04월/              음식은 따로도 모음
└── Database/photo_organizer.db
```

`Albums` 는 복제본이라 용량을 거의 쓰지 않습니다. iCloud 에서 지운 사진도 `Originals` 에는 남습니다.

## 시작하기

macOS, [Node.js](https://nodejs.org) 23.6 이상, [pnpm](https://pnpm.io) 이 필요합니다.

```sh
git clone https://github.com/BitterVitae/photo-organizer.git
cd photo-organizer
pnpm install
pnpm install:mac      # 응용 프로그램 폴더에 설치
```

앱을 열고 **새 사진 동기화**를 누르세요. macOS 가 사진 접근과 사진 앱 제어 권한을 물으면 허용해야 합니다.
로그인할 때 자동으로 시작하려면 `pnpm install:mac --login-item`, 지우려면 `pnpm install:mac --uninstall` 을 실행합니다. 지워도 사진과 DB 는 남습니다.

> [!TIP]
> 매번 확인하기 번거로우면 앱의 **동기화** 화면에서 `새 사진 동기화 때 확인 창 생략` 을 켜세요. 더하기만 하는 작업에 적용되고, 폴더에서 빼는 작업은 계속 확인합니다.

<details>
<summary><b>웹과 터미널로 쓰기</b></summary>

터미널에서 쓰려면 터미널 앱에 사진 보관함 읽기 권한이 있어야 합니다.

| 명령 | 하는 일 |
|---|---|
| `pnpm web` | 브라우저에서 열기 |
| `pnpm desktop` | 설치하지 않고 Mac 앱 실행 |
| `pnpm cli sync` | 새 사진을 읽어 앨범과 폴더까지 한 번에 |
| `pnpm cli collect` | 보관함 읽기 |
| `pnpm cli analyze` | 사건으로 묶기 |
| `pnpm cli albums` | 확정한 사건을 사진 앱 앨범으로 더하기 |
| `pnpm cli status` | 현황 |
| `pnpm cli plan [개수]` | 폴더 동기화 계획 만들기 |
| `pnpm cli plans` | 계획 목록 |
| `pnpm cli plan-approve <번호>` | 내용을 확인하고 승인해 실행 |
| `pnpm cli plan-run <번호>` | 중단된 계획 이어서 실행 |
| `pnpm cli plan-cancel <번호>` | 계획 취소 |

| 환경 변수 | 기본값 |
|---|---|
| `PHOTO_ORGANIZER_LIBRARY` | `~/Pictures/Photos Library.photoslibrary` |
| `PHOTO_ORGANIZER_DATA_DIR` | `~/Pictures/PhotoOrganizer` |

</details>

## 안전 원칙

| 원칙 | 내용 |
|---|---|
| 읽기 전용 | 보관함 DB 는 임시 복사본만 엽니다. |
| 승인 | 앨범과 폴더는 사람이 승인해야 바뀝니다. |
| 덮어쓰지 않음 | 같은 이름의 다른 파일이 있으면 멈춥니다. |
| 읽지 않는 정보 | 인물 이름, 사진 속 글자, 가려진 사진, 휴지통 |

## 규칙 바꾸기

분류와 폴더 구성은 서로 떨어진 전략이라 따로 바꿀 수 있습니다.

| 전략 | 정하는 것 | 기본 구현 |
|---|---|---|
| `PhotoClassifier` | 어떤 사진이 한 사건인지 | `ruleClassifier` |
| `AlbumLayout` | 어느 앨범에 둘지 | `yearCategoryLayout` |

예를 들어 `연도/월/카테고리` 로 나누려면 이렇게 쓰고 [`DEFAULT_STRATEGIES`](backend/host/src/host.ts) 에 넣습니다.

```ts
const byMonth: AlbumLayout = {
  albumsFor: ({ category, photoDate }) =>
    photoDate ? [[photoDate.slice(0, 4), photoDate.slice(5, 7), category.name]] : [],
};
```

> [!WARNING]
> 폴더 구성을 바꾸면 사진 앱에 앨범이 새로 생기고 이전 앨범은 그대로 남습니다.

## 개발

```text
shared/     상수, 명령 표, 전략 인터페이스
backend/    보관함 읽기, DB, 분류와 동기화, 명령 처리
frontend/   화면(Svelte), Mac 앱(Electron), 터미널과 웹 서버
```

```sh
pnpm verify                                 # 의존 방향, 타입, 테스트, 빌드
node scripts/demo-library.ts <새 폴더>       # 실제 사진 대신 쓸 가짜 보관함
pnpm icons                                  # 아이콘 다시 만들기
```

- [명세](docs/SPEC.md)와 [설계 결정](docs/decisions): 둘이 다르면 결정 문서가 우선입니다.
- [CLAUDE.md](CLAUDE.md): Claude Code 로 작업할 때의 규칙과 스킬

글꼴 [Pretendard](frontend/ui/licenses/pretendard.txt)와 아이콘 [Lucide](frontend/ui/licenses/lucide.txt)를 씁니다.
