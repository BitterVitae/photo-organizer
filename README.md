<div align="center">

<img src="frontend/desktop/build/icon.png" width="128" alt="Photo Organizer 아이콘">

# Photo Organizer

**iCloud 사진을 여행·등산·전시 같은 사건으로 묶어, 사진 앱 앨범과 내 Mac 폴더로 정리합니다.**

![macOS](https://img.shields.io/badge/macOS-000000?logo=apple&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2023.6-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-44-47848F?logo=electron&logoColor=white)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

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

## 분류와 폴더 구성 바꾸기

정리는 두 단계이고, 단계마다 알고리즘을 바꿔 끼울 수 있습니다(전략 패턴).

```mermaid
flowchart LR
  P[사진<br/>시각·위치·장면] --> C["① PhotoClassifier<br/>무엇을 한 사건으로 묶을까"]
  C --> U{승인}
  U --> L["② AlbumLayout<br/>어느 앨범에 둘까"]
  L --> A["2026 / 해외여행 / 04-11 일본 여행"]
```

| 전략 | 입력 → 출력 | 기본 구현 |
|---|---|---|
| `PhotoClassifier` | 사진 전체 → 사건 목록 | [`ruleClassifier`](backend/engine/src/analyze.ts) |
| `AlbumLayout` | 사진 한 장과 그 사건 → 앨범 경로 | [`yearCategoryLayout`](backend/store/src/layout.ts) |

인터페이스는 [`shared/api/src/strategy.ts`](shared/api/src/strategy.ts)에 있습니다. 승인, 저장, 사용자가 고친 사건 보호는 전략 밖에 있어서 어떤 전략을 써도 똑같이 지켜집니다.

### ① 사건으로 묶기

기본 규칙은 사진을 한 장씩 보지 않고 **하루의 흐름**을 봅니다.

1. 해마다 가장 여러 날 사진을 찍은 동네를 생활권으로 잡습니다. 50km 밖이나 해외에서 찍었으면 여행 후보입니다.
2. 그날 가장 많은 활동(등산, 전시, 공연, 여행)을 찾습니다.
3. 식사처럼 애매한 사진은 가까운 시간의 활동에 붙입니다.
4. 여행 전후의 공항, 기차역, 터미널 사진은 그 여행에 넣습니다.
5. 남은 사진은 월별 일상으로 모읍니다.

시간과 거리 기준은 [`analysis.ts`](shared/foundation/src/analysis.ts)에서 바꿉니다. 자세한 규칙과 이유는 [결정 0004](docs/decisions/0004-day-first-classification.md)에 있습니다.

### ② 폴더 구조 잡기

기본 구조는 `연도 / 카테고리 / 앨범` 입니다.

| 사진 | 앨범 이름 | 예 |
|---|---|---|
| 하루짜리 사건 | 날짜와 이름 | `2026/등산/05-04 강원도 등산` |
| 여러 날 사건 | 찍은 날짜마다 하나씩 | `2026/해외여행/04-11 일본 여행`<br>`2026/해외여행/04-12 일본 여행` |
| 일상, 캡처, 받은 사진 | 월 | `2026/일상/03월` |
| 음식 사진 | 위 앨범에 더해 월별로 한 번 더 | `2026/맛집·음식/04월` |

구조를 바꾸려면 `albumsFor` 하나만 구현합니다. 사진마다 아래 값을 받습니다.

| 값 | 뜻 | 예 |
|---|---|---|
| `category` | 카테고리 코드와 이름 | `{ code: 'TRAVEL_ABROAD', name: '해외여행' }` |
| `title` | 사건 이름 | `일본 여행` |
| `startDate`, `endDate` | 사건의 시작일과 종료일 | `2026-04-11`, `2026-04-13` |
| `photoDate` | 이 사진을 찍은 날 | `2026-04-12` |
| `collective` | 일상처럼 여러 일을 모은 사건인지 | `false` |
| `theme` | 사진 내용 | `FOOD` |

돌려주는 값은 **바깥 폴더부터 앨범 이름까지**의 목록입니다. 위의 예로 든 사진에 적용하면 이렇게 됩니다.

**월별로 나누기:** `2026/04/해외여행`

```ts
export const byMonth: AlbumLayout = {
  albumsFor: ({ category, photoDate }) =>
    photoDate ? [[photoDate.slice(0, 4), photoDate.slice(5, 7), category.name]] : [],
};
```

**여러 날 여행을 앨범 하나로 모으기:** `2026/해외여행/04-11 일본 여행`

```ts
export const oneAlbumPerEvent: AlbumLayout = {
  albumsFor: ({ category, title, startDate, collective, photoDate }) => {
    const day = collective ? photoDate : startDate;
    if (!day) return [];
    return [[day.slice(0, 4), category.name, collective ? `${day.slice(5, 7)}월` : `${day.slice(5)} ${title}`]];
  },
};
```

**두 앨범에 함께 넣기:** `2026/해외여행/04월` 과 `2026/전체/04월`

```ts
export const withAll: AlbumLayout = {
  albumsFor: ({ category, photoDate }) => {
    if (!photoDate) return [];
    const year = photoDate.slice(0, 4), month = `${photoDate.slice(5, 7)}월`;
    return [[year, category.name, month], [year, '전체', month]];
  },
};
```

지켜야 할 것은 세 가지입니다.

- 첫 이름은 **네 자리 연도**이고, 그 아래에 앨범 이름이 하나 이상 있어야 합니다. 아니면 동기화를 멈춥니다.
- 날짜를 몰라 둘 곳이 없으면 빈 배열 `[]` 을 돌려줍니다.
- 계산만 합니다. 파일, DB, 네트워크는 쓰지 않습니다.

`/` 처럼 폴더 이름에 쓸 수 없는 글자는 자동으로 바뀝니다.

### 적용하기

1. 전략 파일을 만듭니다. 폴더 구성은 `backend/store/src`, 분류는 `backend/engine/src` 에 두고 같은 폴더의 `index.ts` 에서 내보냅니다.
2. [`host.ts`](backend/host/src/host.ts)의 `DEFAULT_STRATEGIES` 를 바꿉니다. Mac 앱, 웹, 터미널에 함께 적용됩니다.

   ```ts
   export const DEFAULT_STRATEGIES: Strategies = { classifier: ruleClassifier, layout: byMonth };
   ```

3. `pnpm verify` 로 확인하고 `pnpm install:mac` 으로 앱을 다시 설치합니다.

분류 전략은 받은 사진을 **빠짐없이 한 번씩** 사건에 넣어야 합니다. 빠지거나 겹치면 저장하지 않습니다.

> [!WARNING]
> 이미 동기화한 뒤에 폴더 구성을 바꾸면 사진 앱에 앨범이 새로 생기고 이전 앨범은 그대로 남습니다. 앱은 앨범을 지우지 않으므로 사진 앱에서 직접 지워야 합니다. 처음 동기화하기 전에 정하는 것이 좋습니다.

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

## 라이선스

[MIT](LICENSE). 함께 쓰는 글꼴 [Pretendard](frontend/ui/licenses/pretendard.txt)와 아이콘 [Lucide](frontend/ui/licenses/lucide.txt)는 각자의 라이선스를 따릅니다.
