<div align="center">

<img src="frontend/desktop/build/icon.png" width="128" alt="Photo Organizer icon">

# Photo Organizer

**Groups your iCloud photos into events such as trips, hikes, and exhibitions, then files them into Photos albums and folders on your Mac.**

![macOS](https://img.shields.io/badge/macOS-000000?logo=apple&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2023.6-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-44-47848F?logo=electron&logoColor=white)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**English** · [한국어](#한국어)

<img src="docs/images/events.png" width="860" alt="Events screen with photos grouped into a trip to Japan, a hike in Gangwon, and an exhibition in Seoul">

<sub>Screenshots use generated test photos. The app's interface and album names are currently in Korean.</sub>

</div>

## Features

- **Groups by event.** It looks at places and the flow of each day, not just dates. Airport photos from the night before a flight join that trip, and lunch after an exhibition joins the exhibition.
- **One button.** `새 사진 동기화` (Sync new photos) reads, groups, creates albums, and saves to folders.
- **Schedules.** Pick days and times, or an interval, and the app reads new photos by itself.
- **Your photos stay on your Mac.** It only uses the locations and scene labels that Photos has already made.
- **Originals are never touched.** The photo library is read-only, and the app only ever adds albums to Photos.
- **Mac app, web, and terminal** share the same features.

## How photos are organized

```mermaid
flowchart LR
  A[Photo library<br/>read-only] --> B[Group into events]
  B --> C{Approve}
  C --> D[Photos albums]
  D --> E[Folders on your Mac]
```

Photos and the folders share one structure.

```text
~/Pictures/PhotoOrganizer/
├── Originals/2026/04/…              originals, one copy per photo
├── Albums/2026/
│   ├── 해외여행/04-11 일본 여행/     trips abroad: one album per day
│   ├── 등산/05-04 강원도 등산/       hikes
│   ├── 일상/03월/                   daily life, screenshots, received photos: by month
│   └── 맛집·음식/04월/              food, collected separately as well
└── Database/photo_organizer.db
```

`Albums` holds clones, so it takes almost no extra space. Photos you delete from iCloud stay in `Originals`.

## Getting started

You need macOS, [Node.js](https://nodejs.org) 23.6 or later, and [pnpm](https://pnpm.io).

```sh
git clone https://github.com/BitterVitae/photo-organizer.git
cd photo-organizer
pnpm install
pnpm install:mac      # installs into /Applications
```

Open the app and click **새 사진 동기화** (Sync new photos). Allow access when macOS asks about your photos and controlling the Photos app.
Use `pnpm install:mac --login-item` to start at login, and `pnpm install:mac --uninstall` to remove the app. Uninstalling keeps your photos and database.

> [!TIP]
> To skip the confirmation on every sync, turn on `새 사진 동기화 때 확인 창 생략` on the **동기화** (Sync) screen. It applies only when you click the button and the sync only adds things. Removing anything from a folder still asks.

### Schedules

<img src="docs/images/schedules.png" width="860" alt="Schedules screen with a weekday evening check and a weekend sync">

Add up to 10 schedules on the **예약** (Schedules) screen. There are no cron expressions to write.

| Setting | Choices |
|---|---|
| What to do | Read and group only, or sync albums and folders too |
| Repeat | Chosen days at a set time, or every 1, 3, 6, or 12 hours |

- Schedules run while the Mac app is running, even with its window closed.
- If your Mac was asleep or the app was closed, a missed schedule runs once when it is back.
- A scheduled sync **always asks** before changing albums or folders, even if you skip confirmations for the button.
- You get a notification when a read-and-group run finds new photos, or when any run fails.

<details>
<summary><b>Using the web and terminal</b></summary>

Your terminal app needs permission to read the photo library.

| Command | What it does |
|---|---|
| `pnpm web` | Open in the browser |
| `pnpm desktop` | Run the Mac app without installing |
| `pnpm cli sync` | Read new photos and update albums and folders |
| `pnpm cli collect` | Read the library |
| `pnpm cli analyze` | Group into events |
| `pnpm cli albums` | Add confirmed events to Photos as albums |
| `pnpm cli status` | Show status |
| `pnpm cli plan [count]` | Make a folder sync plan |
| `pnpm cli plans` | List plans |
| `pnpm cli plan-approve <id>` | Review, approve, and run a plan |
| `pnpm cli plan-run <id>` | Resume an interrupted plan |
| `pnpm cli plan-cancel <id>` | Cancel a plan |

| Environment variable | Default |
|---|---|
| `PHOTO_ORGANIZER_LIBRARY` | `~/Pictures/Photos Library.photoslibrary` |
| `PHOTO_ORGANIZER_DATA_DIR` | `~/Pictures/PhotoOrganizer` |

</details>

## Safety

| Principle | Meaning |
|---|---|
| Read-only | Only a temporary copy of the library database is opened. |
| Approval | Albums and folders change only with your approval. |
| No overwriting | If a different file has the same name, it stops. |
| Never read | People's names, text in photos, hidden photos, and the trash |

## Changing how photos are grouped and filed

There are two steps, and you can swap the algorithm for each one (strategy pattern).

```mermaid
flowchart LR
  P[Photos<br/>time, place, scene] --> C["1. PhotoClassifier<br/>which photos form one event?"]
  C --> U{Approve}
  U --> L["2. AlbumLayout<br/>which album does it go in?"]
  L --> A["2026 / 해외여행 / 04-11 일본 여행"]
```

| Strategy | Input → output | Default |
|---|---|---|
| `PhotoClassifier` | all photos → list of events | [`ruleClassifier`](backend/engine/src/analyze.ts) |
| `AlbumLayout` | one photo and its event → album paths | [`yearCategoryLayout`](backend/store/src/layout.ts) |

The interfaces are in [`shared/api/src/strategy.ts`](shared/api/src/strategy.ts). Approval, storage, and protection of events you edited live outside the strategies, so they hold whichever one you use.

### 1. Grouping into events

The default algorithm is not an AI model. It is a set of **rules over time, place, and the scene labels from Photos**. The same photos always give the same result, and every photo keeps the reason it was placed.

```mermaid
flowchart TD
  A[All photos] --> B["1. Set aside<br/>screenshots, received, undated"]
  B --> C["2. Clean up locations<br/>drop GPS errors, infer missing ones"]
  C --> D["3. Find the home area"]
  D --> E["4. Pick out activities<br/>exhibitions, performances, hikes"]
  E --> F["5. Connect trips<br/>days away from home"]
  F --> G["6. Attach departures and arrivals<br/>airports, stations, terminals"]
  G --> H["7. Attach to the day's main activity<br/>meals, getting around"]
  H --> I["8. The rest: daily life by month"]
```

| Step | Rule |
|---|---|
| 1. Set aside | Screenshots and received photos never create an event. Received photos join one only in cases such as a companion sending similar photos that day. |
| 2. Locations | A location that would require moving faster than a plane is a GPS error. A photo without a location follows the nearest one within 3 hours (12 hours when the photos before and after are in the same foreign country). |
| 3. Home area | The neighborhood where you took photos on the most days each year, so it follows you when you move. |
| 4. Activities | Looks for museum, performance, or hiking scenes close together in time. Hikes also use altitude. Abroad, these stay part of the trip. |
| 5. Trips | Connects days abroad or at least 50 km from home. A full day at home ends the trip. |
| 6. Departures and arrivals | Airports count from 24 hours before to 36 hours after a trip; stations and terminals, 6 hours either side. |
| 7. Main activity | Joins an activity within 3 hours, or one that makes up at least half the day. Photos taken around home after a trip do not join it. |
| 8. Daily life | Collects what is left by month. A day starts at 4 a.m. |

**Example: how a trip to Japan is grouped**

| Photo | Result | Why |
|---|---|---|
| Apr 10, 9 p.m., Incheon Airport | Trip to Japan | Airport within 24 hours before the trip (step 6) |
| Apr 11–13, Tokyo | Trip to Japan | Consecutive days abroad (step 5) |
| Apr 12, food, no location | Trip to Japan | Photos before and after are in Tokyo (step 2) |
| Apr 14, midday, near home | Daily life | Back in the home area (step 7) |

#### Confidence

Each event gets a score from 0 to 100%, a weighted average of the items below. Items that do not apply are left out.

| Item | Weight | What it checks |
|---|---|---|
| Place | 25 | Photos are in one area |
| Time | 20 | Photos continue without long gaps |
| Day | 20 | Few photos have unclear or wrong locations |
| Scene | 20 | Many photos show the activity, such as hiking |
| Continuity | 15 | No empty days in a multi-day event |

Events at 90% or more with no warnings can be confirmed all at once. Day trips and trips with uncertain dates are capped at 85%, so you check them yourself.

All times, distances, and weights are in [`analysis.ts`](shared/foundation/src/analysis.ts). The reasoning is in [decision 0004](docs/decisions/0004-day-first-classification.md) (Korean).

#### Writing your own

| Member | Purpose |
|---|---|
| `version` | Rule name stored with results. Change it whenever results would change. |
| `group(photos)` | Takes all photos and returns events. |
| `themeOf(photo)` | Decides what one photo shows (food, animals, scenery…). |

Each photo has its local time `local`, position `lat` `lon` `altitude`, area `country` `province` `places`, scene `labels`, `isScreenshot`, and `sourceApp`. **The image itself is not passed in.**

**Extend the default rules:** add the length to trip names, as in `일본 여행 (2 nights)`.

```ts
export const withNights: PhotoClassifier = {
  ...ruleClassifier,
  version: 'nights-1',
  group: (photos) => ruleClassifier.group(photos).map((event) => {
    if (!event.category.startsWith('TRAVEL') || !event.startDate || !event.endDate) return event;
    const nights = (Date.parse(event.endDate) - Date.parse(event.startDate)) / 86_400_000;
    return nights ? { ...event, title: `${event.title} (${nights} ${nights === 1 ? 'night' : 'nights'})` } : event;
  }),
};
```

**Start from scratch:** ignore places and make each day one event.

```ts
export const byDay: PhotoClassifier = {
  version: 'by-day-1',
  themeOf: ruleClassifier.themeOf,
  group: (photos) => [...Map.groupBy(photos, (p) => p.local?.slice(0, 10) ?? null)].map(([date, list]) => ({
    title: date ?? 'Undated photos', category: date ? 'DAILY' : 'UNKNOWN',
    startDate: date, endDate: date, place: null,
    confidence: date ? 1 : 0, evidence: [`${list.length} photos`], warnings: [],
    photos: list.map((p) => ({ photoId: p.id, confidence: 1, reason: 'Taken on the same day' })),
  })),
};
```

- Include every photo **exactly once**. If any is missing or repeated, nothing is saved.
- `category` must be an existing category code. The built-in ones are `CATEGORIES` in `analysis.ts`.
- Events you have confirmed do not change when you group again with a new algorithm.

### 2. Choosing the folder structure

The default is `year / category / album`.

| Photos | Album name | Example |
|---|---|---|
| One-day event | date and title | `2026/등산/05-04 강원도 등산` |
| Multi-day event | one per day | `2026/해외여행/04-11 일본 여행`<br>`2026/해외여행/04-12 일본 여행` |
| Daily life, screenshots, received | month | `2026/일상/03월` |
| Food | also in a monthly album | `2026/맛집·음식/04월` |

To change it, implement `albumsFor`. It receives these values for each photo.

| Value | Meaning | Example |
|---|---|---|
| `category` | category code and name | `{ code: 'TRAVEL_ABROAD', name: '해외여행' }` |
| `title` | event title | `일본 여행` |
| `startDate`, `endDate` | first and last day of the event | `2026-04-11`, `2026-04-13` |
| `photoDate` | day this photo was taken | `2026-04-12` |
| `collective` | whether the event collects many things, like daily life | `false` |
| `theme` | what the photo shows | `FOOD` |

Return each path **from the outermost folder to the album name**. These are the results for the example photo above.

**By month:** `2026/04/해외여행`

```ts
export const byMonth: AlbumLayout = {
  albumsFor: ({ category, photoDate }) =>
    photoDate ? [[photoDate.slice(0, 4), photoDate.slice(5, 7), category.name]] : [],
};
```

**One album for a whole trip:** `2026/해외여행/04-11 일본 여행`

```ts
export const oneAlbumPerEvent: AlbumLayout = {
  albumsFor: ({ category, title, startDate, collective, photoDate }) => {
    const day = collective ? photoDate : startDate;
    if (!day) return [];
    return [[day.slice(0, 4), category.name, collective ? day.slice(5, 7) : `${day.slice(5)} ${title}`]];
  },
};
```

**In two albums at once:** `2026/해외여행/04` and `2026/All/04`

```ts
export const withAll: AlbumLayout = {
  albumsFor: ({ category, photoDate }) => {
    if (!photoDate) return [];
    const year = photoDate.slice(0, 4), month = photoDate.slice(5, 7);
    return [[year, category.name, month], [year, 'All', month]];
  },
};
```

- The first name must be a **four-digit year**, with at least one name below it. Otherwise the sync stops.
- Return `[]` when there is no date to file by.
- Only compute. Do not use files, the database, or the network.

Characters that folder names cannot contain, such as `/`, are replaced for you.

### Applying it

1. Create the strategy file: layouts in `backend/store/src`, classifiers in `backend/engine/src`. Export it from `index.ts` in the same folder.
2. Change `DEFAULT_STRATEGIES` in [`host.ts`](backend/host/src/host.ts). It applies to the Mac app, web, and terminal.

   ```ts
   export const DEFAULT_STRATEGIES: Strategies = { classifier: ruleClassifier, layout: byMonth };
   ```

3. Check with `pnpm verify`, then reinstall the app with `pnpm install:mac`.

> [!WARNING]
> If you change the layout after syncing, Photos gets new albums and the old ones stay. The app never deletes albums, so you would remove them in Photos yourself. It is best to decide before your first sync.

## Development

```text
shared/     constants, command table, strategy interfaces
backend/    library reading, database, grouping and sync, command handling
frontend/   screens (Svelte), Mac app (Electron), terminal and web server
```

```sh
pnpm verify                                 # dependency rules, types, tests, builds
node scripts/demo-library.ts <new folder>   # a fake library to use instead of real photos
pnpm icons                                  # rebuild the icons
```

- [Specification](docs/SPEC.md) and [design decisions](docs/decisions) (Korean): if they differ, the decisions win.
- [CLAUDE.md](CLAUDE.md) (Korean): rules and skills for working with Claude Code

## License

[MIT](LICENSE). The bundled [Pretendard](frontend/ui/licenses/pretendard.txt) font and [Lucide](frontend/ui/licenses/lucide.txt) icons keep their own licenses.

---

# 한국어

[English](#photo-organizer) · **한국어**

**iCloud 사진을 여행·등산·전시 같은 사건으로 묶어, 사진 앱 앨범과 내 Mac 폴더로 정리합니다.** 화면은 [위](#photo-organizer)에 있습니다.

## 특징

- **사건으로 묶습니다.** 날짜만 보지 않고 장소와 하루의 흐름을 함께 봅니다. 출국 전날의 공항 사진은 그 여행에, 전시를 보고 먹은 점심은 그 전시에 들어갑니다.
- **버튼 하나로 끝납니다.** `새 사진 동기화` 가 읽기, 분류, 앨범 만들기, 폴더 저장을 이어서 합니다.
- **예약할 수 있습니다.** 요일과 시각이나 시간 간격을 고르면 앱이 새 사진을 알아서 읽습니다.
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
> 매번 확인하기 번거로우면 앱의 **동기화** 화면에서 `새 사진 동기화 때 확인 창 생략` 을 켜세요. 버튼을 직접 눌렀고 더하기만 할 때 적용되며, 폴더에서 빼는 작업은 계속 확인합니다.

### 예약

**예약** 화면에서 10개까지 만들 수 있습니다. cron 식을 쓸 필요가 없습니다.

| 설정 | 고를 수 있는 것 |
|---|---|
| 할 일 | 읽고 분류만, 또는 앨범과 폴더까지 동기화 |
| 반복 | 고른 요일의 정한 시각, 또는 1·3·6·12시간마다 |

- Mac 앱이 켜져 있는 동안 실행합니다. 창은 닫아도 됩니다.
- 잠자기 중이거나 앱이 꺼져 있어 놓친 예약은 다시 켜졌을 때 한 번만 실행합니다.
- 예약한 동기화는 앨범과 폴더를 바꾸기 전에 **늘 묻습니다.** 확인 창 생략을 켰어도 같습니다.
- `읽고 분류만` 예약이 새 사진을 찾았거나, 실행에 실패하면 알림으로 알려 줍니다.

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

기본 알고리즘은 AI 모델이 아니라 **시각, 위치, 사진 앱의 장면 정보를 보는 규칙**입니다. 같은 사진이면 결과가 늘 같고, 왜 그렇게 묶었는지 사진마다 이유가 남습니다.

```mermaid
flowchart TD
  A[전체 사진] --> B["1. 골라내기<br/>캡처 · 받은 사진 · 날짜 없는 사진"]
  B --> C["2. 위치 다듬기<br/>GPS 오류 제거, 빈 위치 추정"]
  C --> D["3. 생활권 찾기"]
  D --> E["4. 활동 떼어 내기<br/>전시 · 공연 · 등산"]
  E --> F["5. 여행 잇기<br/>생활권 밖의 날짜를 연결"]
  F --> G["6. 출발 · 도착 붙이기<br/>공항 · 역 · 터미널"]
  G --> H["7. 하루의 주된 활동에 붙이기<br/>식사 · 이동 사진"]
  H --> I["8. 나머지는 월별 일상"]
```

| 단계 | 판단 기준 |
|---|---|
| 1. 골라내기 | 캡처와 받은 사진은 사건을 만드는 근거로 쓰지 않습니다. 받은 사진은 일행이 그날 보낸 비슷한 사진일 때 등만 사건에 넣습니다. |
| 2. 위치 다듬기 | 비행기보다 빨리 움직여야 하는 위치는 GPS 오류로 봅니다. 위치가 없으면 3시간(앞뒤가 같은 해외 나라면 12시간) 안의 가까운 사진을 따릅니다. |
| 3. 생활권 | 해마다 가장 여러 날 사진을 찍은 동네입니다. 이사해도 그해 기준으로 바뀝니다. |
| 4. 활동 | 미술관, 공연, 등산 장면이 일정 시간에 모여 있는지 봅니다. 등산은 고도 변화도 봅니다. 해외에서는 떼지 않고 여행에 둡니다. |
| 5. 여행 | 해외이거나 생활권에서 50km 이상 떨어진 날을 잇습니다. 중간에 하루 종일 생활권에 있었다면 끝난 것으로 봅니다. |
| 6. 출발·도착 | 공항은 여행 전 24시간과 여행 뒤 36시간, 역과 터미널은 앞뒤 6시간까지 그 여행입니다. |
| 7. 주된 활동 | 3시간 안의 가까운 활동이나, 그날 절반 이상을 차지한 활동에 붙입니다. 여행에서 돌아와 생활권에서 찍은 사진은 붙이지 않습니다. |
| 8. 일상 | 남은 사진을 한 달에 하나로 모읍니다. 하루는 새벽 4시에 시작합니다. |

**예: 일본 여행이 묶이는 과정**

| 사진 | 결과 | 이유 |
|---|---|---|
| 4월 10일 밤 9시, 인천공항 | 일본 여행 | 여행 전 24시간 안의 공항(6단계) |
| 4월 11~13일, 도쿄 | 일본 여행 | 해외에서 이어진 날(5단계) |
| 4월 12일, 위치 없는 음식 사진 | 일본 여행 | 앞뒤 사진이 도쿄(2단계) |
| 4월 14일 낮, 집 근처 | 일상 | 돌아온 뒤 생활권(7단계) |

#### 신뢰도

사건마다 아래 항목을 가중 평균해 0~100% 로 매깁니다. 해당 없는 항목은 빼고 계산합니다.

| 항목 | 가중치 | 보는 것 |
|---|---|---|
| 위치 | 25 | 사진이 한 지역에 모여 있는지 |
| 시간 | 20 | 사진이 끊기지 않고 이어지는지 |
| 하루 | 20 | 장소가 애매하거나 GPS 가 잘못된 사진이 적은지 |
| 장면 | 20 | 등산, 전시 같은 활동 장면이 많은지 |
| 연결 | 15 | 여러 날 사건에서 빈 날이 없는지 |

90% 이상이고 경고가 없으면 **자동 분류 후보**가 되어 한꺼번에 확정할 수 있습니다. 여행 날짜가 불확실하거나 당일 여행이면 85% 를 넘지 못해 직접 확인하게 됩니다.

시간, 거리, 가중치는 모두 [`analysis.ts`](shared/foundation/src/analysis.ts)에 있습니다. 규칙을 정한 이유는 [결정 0004](docs/decisions/0004-day-first-classification.md)에 있습니다.

#### 직접 만들기

`PhotoClassifier` 는 세 가지로 이루어집니다.

| 이름 | 하는 일 |
|---|---|
| `version` | 결과에 남는 규칙 이름. 결과가 달라지게 고치면 바꿉니다. |
| `group(photos)` | 사진 전체를 받아 사건 목록을 돌려줍니다. |
| `themeOf(photo)` | 사진 한 장의 내용(음식, 동물, 풍경…)을 정합니다. |

사진마다 받는 값은 촬영 시각 `local`, 위치 `lat` `lon` `altitude`, 지역 `country` `province` `places`, 장면 `labels`, 그리고 `isScreenshot`, `sourceApp` 입니다. **사진 파일 자체는 받지 않습니다.**

**기본 규칙에 덧붙이기:** 여행 이름에 기간을 넣습니다. `일본 여행 (2박 3일)`

```ts
export const withNights: PhotoClassifier = {
  ...ruleClassifier,
  version: 'nights-1',
  group: (photos) => ruleClassifier.group(photos).map((event) => {
    if (!event.category.startsWith('TRAVEL') || !event.startDate || !event.endDate) return event;
    const nights = (Date.parse(event.endDate) - Date.parse(event.startDate)) / 86_400_000;
    return nights ? { ...event, title: `${event.title} (${nights}박 ${nights + 1}일)` } : event;
  }),
};
```

**처음부터 만들기:** 장소를 보지 않고 하루를 사건 하나로 묶습니다.

```ts
export const byDay: PhotoClassifier = {
  version: 'by-day-1',
  themeOf: ruleClassifier.themeOf,
  group: (photos) => [...Map.groupBy(photos, (p) => p.local?.slice(0, 10) ?? null)].map(([date, list]) => ({
    title: date ?? '날짜를 알 수 없는 사진', category: date ? 'DAILY' : 'UNKNOWN',
    startDate: date, endDate: date, place: null,
    confidence: date ? 1 : 0, evidence: [`${list.length}장`], warnings: [],
    photos: list.map((p) => ({ photoId: p.id, confidence: 1, reason: '같은 날 찍음' })),
  })),
};
```

- 받은 사진을 **빠짐없이 한 번씩** 넣어야 합니다. 빠지거나 겹치면 저장하지 않습니다.
- `category` 는 이미 있는 카테고리 코드여야 합니다. 기본 코드는 `analysis.ts` 의 `CATEGORIES` 에 있습니다.
- 이미 확정한 사건은 새 알고리즘으로 다시 묶어도 바뀌지 않습니다.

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
