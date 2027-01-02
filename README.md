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

**English** · [Korean](#korean)

<img src="docs/images/events.png" width="860" alt="Events screen with a trip to Japan, a trip to Busan, a hike, an exhibition, and daily life">

<sub>Screenshots use generated test photos.</sub>

[Getting started](#getting-started) · [Using the app](#using-the-app) · [Organizing](#choosing-how-photos-are-organized) · [Schedules](#schedules) · [Safety](#safety) · [How it works](#how-grouping-works) · [Development](#development)

</div>

## Features

- **Groups by event, not just by date.** Airport photos from the night before a flight join that trip, and lunch after an exhibition joins the exhibition.
- **One button.** `Sync new photos` reads, groups, creates albums, and saves to folders.
- **Organized your way.** Pick from 10 ways to group photos and 4 folder structures, or build your own without code.
- **Runs on a schedule.** Reading, grouping, syncing, and backups can run at times you choose.
- **Private.** Photos never leave your Mac. The app uses only the locations and scene labels that Photos has already made.
- **Safe for your originals.** The photo library is read-only, and the app only ever adds albums to Photos.
- **English and Korean**, in the Mac app, on the web, and in the terminal.

## Getting started

You need macOS, [Node.js](https://nodejs.org) 23.6 or later, and [pnpm](https://pnpm.io).

```sh
git clone https://github.com/BitterVitae/photo-organizer.git
cd photo-organizer
pnpm install
pnpm install:mac      # installs into /Applications
```

### First sync

The app organizes the Photos library of the person signed in to the Mac. It never asks for an Apple Account email or password.

1. Open **Photo Organizer**. Until the library has been read, **Overview** shows a short guide. Click **Check connection** and allow access when macOS asks. If something is missing, such as permission or iCloud Photos, the guide says what it is and opens the right settings.
2. Choose how to organize in **Settings**. It is best to decide on the folder structure before the first sync, because albums already in Photos are never moved or deleted.
3. Click **Sync new photos**. The app reads your library and groups it into events.
4. Check what will be added and approve it. You are asked twice: once for albums in Photos, and once for folders on your Mac.

After that, click the same button whenever you have new photos, or [set a schedule](#schedules).

| Command | What it does |
|---|---|
| `pnpm install:mac` | Install, or update after `git pull`. Quit the app first. |
| `pnpm install:mac --login-item` | Also start in the background at login |
| `pnpm install:mac --dock` | Also keep the app in the Dock |
| `pnpm install:mac --uninstall` | Remove the app. Your photos and database stay. |
| `pnpm package:mac` | Build an installer disk image in `release/` (the app, an Applications shortcut and an uninstall item). It does not touch the installed app. |

> [!TIP]
> To sync without being asked each time, turn on `Skip confirmation when syncing` in **Settings** in the Mac app. It covers the button and schedules saved in the Mac app, and only when the sync just adds things. Removing anything from a folder still asks.

## Using the app

<img src="docs/images/albums.png" width="860" alt="Sidebar tree of Photos albums by year, category, trip, and day, next to the photos of one day">

The lists in the sidebar start collapsed. Open one to see what is inside it.

| List | What it shows |
|---|---|
| Events | Events by category, such as trips and hikes |
| In the photos | Photos by what they show, such as food or nature |
| Photos albums | Your albums in the same folders and order as in Photos |

**Looking at photos.** Double-click a photo to see it large. Use ← and → to move, and Esc to close.

**Checking events.** Open an event to rename it, change its category, or see why its photos were grouped. Select photos to split them off, move them to another event, or take them out. Only confirmed events go into albums. Events the app is sure about can be confirmed all at once.

## Where photos go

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
├── Originals/2026/04/…                   originals, one copy per photo
├── Albums/2026/
│   ├── Trips abroad/04-11 Japan trip/    one album per day
│   ├── Hikes/05-23 Mount Seorak hike/
│   ├── Daily life/03/                    daily life, screenshots, received photos: by month
│   └── Food/04/                          the same food photos, by what they show
└── Database/photo_organizer.db
```

`Albums` holds clones, so it takes almost no extra space. Photos you delete from iCloud stay in `Originals`.

## Choosing how photos are organized

<img src="docs/images/settings.png" width="860" alt="Settings screen with the ways to group photos">

Choose both parts in **Settings**. Buttons and schedules follow your choice.

**Grouping photos**

| Name | Good for |
|---|---|
| **Trips, activities, and outings** (default) | Trips, hikes, exhibitions, and performances as separate events, plus an outing for any ordinary day with 20 or more photos |
| Trips and activities | The same without outings: everything else by month |
| Trips only | Trips, with everything else by month |
| Trips abroad only | Trips abroad, with everything at home by month |
| Join back-to-back trips | Touring several cities: trips within 3 days of each other become one |
| Separate business trips | Weekday-only trips, suggested as business trips for you to check |
| By region | Home by month, and an event for each visit elsewhere |
| By day | One event per day |
| By gaps between photos | A new event after 3 hours without a photo |
| Monthly only | Everything by month, trips included |

**Albums and folders**

| Name | Apr 12 of a trip to Japan that began Apr 11 |
|---|---|
| **By category, daily albums inside an event folder** (default) | `2026/Trips abroad/04-11 Japan trip/04-12` |
| By category, one album per day | `2026/Trips abroad/04-12 Japan trip` |
| By category, one album per event | `2026/Trips abroad/04-11 Japan trip` |
| By month | `2026/04/Trips abroad` |

Events you have confirmed are not regrouped unless you turn on **Also regroup confirmed events**. The app then asks for approval on your Mac and backs up its database first. Events you edited or put on hold always stay as they are.

### Creating your own, without code

<img src="docs/images/custom.png" width="860" alt="Editor for a custom grouping, with ordered steps and nested conditions">

Press **Create your own** in Settings. There is no limit on the number of steps, conditions, or groups.

- **Steps run in your order.** Each step works on the result of the one before it. Use ↑ and ↓ to reorder them.
- **Steps are the built-in methods or your own rules.** You can join trips, separate business trips, and split by region, day, gap, or busy day, all in one option.
- **Earlier rules win.** Photos taken by your rule are left alone by later steps.
- **Conditions nest like parentheses.** Each group uses either *and* or *or*, and any condition or group can be negated. The full expression is always shown, for example `place has 'Tokyo' and (Food or scene is 'Beach')`.
- **Conditions can check** place, scene, photo content, date range, month, weekday, time of day, and the result so far.
- **Try on my photos** shows how many photos each rule matches before you save.

You can also build the folder levels below each year. To change an option you made, open it as a copy, save it, and delete the old one. An option in use cannot be deleted.

To write a method in TypeScript instead, see [Writing a method in TypeScript](#writing-a-method-in-typescript).

> [!WARNING]
> If you change the folder structure after syncing, Photos gets new albums and the old ones stay. The app never deletes albums, so you would remove them in Photos yourself. It is best to decide before your first sync.

### One photo, several albums

A food photo from a hike belongs in both places. The app looks at all photos from a day, puts each photo in one event album, and also in every **content album** that fits: food, documents, animals, people, nature, city, vehicles, and art. Photos are not copied.

- Nature, city, vehicles, people, and art often appear only in the background, so they count from three photos a day.
- Choose which content gets albums in **Settings → Content albums**. All of them are on by default.
- If a photo is off, open it large and click the content buttons below it. That photo changes right away. After two or more examples, Settings suggests scenes to include or leave out.

### Your own names and emoji

<img src="docs/images/names.png" width="860" alt="Settings screen where each category has its own name with an emoji">

In **Settings → Names**, rename any category or photo type. For example, show `Trips abroad` as `✈️ World trips`. Click the button before a name to pick an emoji, or **Add suggested emoji** to decorate all of them at once.

- Only the name changes. Grouping stays the same, and an empty name goes back to the default.
- **Add your own categories** with an emoji, such as `💍 Weddings`. To fill one, change an event's category, or choose it in one of your own rules. You can delete a category you added once no event or rule uses it.
- Names appear only in this app unless you turn on **Also use in Photos albums and folders**. Albums made before keep their old names, so the next sync creates new ones. The app asks first if that affects albums you already have.
- A name that albums already use for something else is refused, so photos never get mixed.

## Schedules

<img src="docs/images/schedules.png" width="860" alt="Schedules screen with reading, grouping, report, health check, and backup schedules">

Add up to 20 schedules on the **Schedules** screen. Pick a preset, days and a time, or an interval. If you know cron, write the expression yourself and check the next five runs before saving.

| Task | What it does |
|---|---|
| Read new photos | Reads dates, places, and duplicates |
| Group into events | Groups what has been read, including trips of several days |
| Read and group | Both of the above |
| Sync albums and folders | Reads, groups, and updates Photos and your folders |
| Resume approved copies | Finishes plans you already approved |
| Status report | Tells you how many albums are next and how many events need review |
| Health check, Back up database, Clean up temporary files | Upkeep. The latest 7 backups are kept. |

To start quickly, add a set: **Normal** (reads every 5 minutes, groups at night), **Light**, or **First read** for very large libraries. Sets never include syncing, so add that yourself if you want it.

- Schedules run while the Mac app is running, even with its window closed, and one at a time.
- A scheduled sync asks first unless you have turned on `Skip confirmation when syncing`. Schedules saved from the web always ask.
- If your Mac was asleep or the app was closed, a missed schedule runs once or is skipped, whichever you chose.
- Syncs and copies wait while your Mac is on battery. You can change this in **Settings**.
- Failed runs are retried, and every run is kept in the history for a year.

<details>
<summary><b>Cron expressions</b></summary>

There are six fields: second, minute, hour, day of month, month, day of week.

| Expression | When |
|---|---|
| `0 */5 * * * *` | Every 5 minutes |
| `0 30 2 * * *` | Every day at 02:30 |
| `0 0 21 * * MON-FRI` | Weekdays at 21:00 |
| `0 0 4 L * *` | Last day of the month at 04:00 |
| `0 30 3 ? * SUN#1` | First Sunday of the month at 03:30 |

`*` `,` `-` `/` `?` `L` `W` `#` are supported. Times follow your Mac's time zone unless you choose another.

</details>

## Safety

| Principle | Meaning |
|---|---|
| Read-only | Only a temporary copy of the library database is opened. |
| Approval | Albums and folders change only with your approval, or when you have turned on skipping confirmation and the sync only adds things. |
| No overwriting | If a different file has the same name, it stops. |
| Never read | People's names, text in photos, hidden photos, and the trash |

## Web and terminal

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

## How grouping works

The default, `Trips, activities, and outings`, is not an AI model. It is a set of **rules over time, place, and the scene labels from Photos**. The same photos always give the same result, and every photo keeps the reason it was placed.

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
| 3. Home area | Your home country is South Korea if any photo was taken there, otherwise the country with the most days of photos. The home area is the neighborhood where you took photos on the most days each year, so it follows you when you move. |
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

### Confidence

Each event gets a score from 0 to 100%, a weighted average of the items below. Items that do not apply are left out.

| Item | Weight | What it checks |
|---|---|---|
| Place | 25 | Photos are in one area |
| Time | 20 | Photos continue without long gaps |
| Day | 20 | Few photos have unclear or wrong locations |
| Scene | 20 | Many photos show the activity, such as hiking |
| Continuity | 15 | No empty days in a multi-day event |

Events at 90% or more with no warnings can be confirmed all at once. Day trips and trips with uncertain dates are capped at 85%, so you check them yourself.

All times, distances, and weights are in [`analysis.ts`](shared/foundation/src/analysis.ts). The reasoning is in [decision 0004](docs/decisions/0004-day-first-classification.md), written in Korean.

## Writing a method in TypeScript

Most setups do not need this: you can already [create your own without code](#creating-your-own-without-code). Write a strategy when you need logic the editor cannot express. There are two steps, and each one is a strategy you can swap.

```mermaid
flowchart LR
  P[Photos<br/>time, place, scene] --> C["1. PhotoClassifier<br/>which photos form one event?"]
  C --> U{Approve}
  U --> L["2. AlbumLayout<br/>which album does it go in?"]
  L --> A["2026 / Trips abroad / 04-11 Japan trip"]
```

| Strategy | Input → output | Default |
|---|---|---|
| `PhotoClassifier` | all photos → list of events | [`ruleClassifier`](backend/engine/src/analyze.ts) |
| `AlbumLayout` | one photo and its event → album paths | [`yearCategoryLayout`](backend/store/src/layout.ts) |

The interfaces are in [`shared/api/src/strategy.ts`](shared/api/src/strategy.ts). Approval, storage, and protection of events you edited live outside the strategies, so they hold whichever one you use.

<details>
<summary><b>Write a PhotoClassifier: which photos form one event</b></summary>

| Member | Purpose |
|---|---|
| `version` | Rule name stored with results. Change it whenever results would change. |
| `group(photos)` | Takes all photos and returns events. |

Each photo has its local time `local`, position `lat` `lon` `altitude`, area `country` `province` `places`, scene `labels`, everything it shows in `contents`, `isScreenshot`, and `sourceApp`. **The image itself is not passed in.**

**Extend the default rules:** add the length to trip names, as in `Japan trip (2 nights)`.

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

**Start from scratch:** ignore places and make each year one event.

```ts
export const byYear: PhotoClassifier = {
  version: 'by-year-1',
  group: (photos) => [...Map.groupBy(photos, (p) => p.local?.slice(0, 4) ?? null)].map(([year, list]) => ({
    title: year ?? 'Undated photos', category: year ? 'DAILY' : 'UNKNOWN',
    startDate: year && `${year}-01-01`, endDate: year && `${year}-12-31`, place: null,
    confidence: year ? 1 : 0, evidence: [`${list.length} photos`], warnings: [],
    photos: list.map((p) => ({ photoId: p.id, confidence: 1, reason: 'Taken in the same year' })),
  })),
};
```

- Include every photo **exactly once**. If any is missing or repeated, nothing is saved.
- `category` must be an existing category code. The built-in ones are `CATEGORIES` in `analysis.ts`.
- Events you have confirmed change only if you choose to regroup them.

</details>

<details>
<summary><b>Write an AlbumLayout: which album a photo goes in</b></summary>

The default is `year / category / album`.

| Photos | Album name | Example |
|---|---|---|
| One-day event | date and title | `2026/Hikes/05-23 Mount Seorak hike` |
| Multi-day event | one per day | `2026/Trips abroad/04-11 Japan trip`<br>`2026/Trips abroad/04-12 Japan trip` |
| Daily life, screenshots, received | month | `2026/Daily life/03` |
| Food and other content you chose | also in a monthly album for each | `2026/Food/04` |

To change it, implement `albumsFor`. It receives these values for each photo.

| Value | Meaning | Example |
|---|---|---|
| `category` | category code and name | `{ code: 'TRAVEL_ABROAD', name: 'Trips abroad' }` |
| `title` | event title | `Japan trip` |
| `startDate`, `endDate` | first and last day of the event | `2026-04-11`, `2026-04-13` |
| `photoDate` | day this photo was taken | `2026-04-12` |
| `collective` | whether the event collects many things, like daily life | `false` |
| `themes` | content albums this photo also belongs in | `['FOOD', 'NATURE']` |

Return each path **from the outermost folder to the album name**. These are the results for the example photo above.

**By quarter:** `2026/Q2/Trips abroad`

```ts
export const byQuarter: AlbumLayout = {
  albumsFor: ({ category, photoDate }) =>
    photoDate ? [[photoDate.slice(0, 4), `Q${Math.ceil(Number(photoDate.slice(5, 7)) / 3)}`, category.name]] : [],
};
```

**In two albums at once:** `2026/Trips abroad/04` and `2026/All/04`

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

</details>

### Applying it

1. Create the strategy file: layouts in `backend/store/src`, classifiers in `backend/engine/src`. Export it from `index.ts` in the same folder.
2. Add one line to `LAYOUTS` or `CLASSIFIERS` in [`strategies.ts`](backend/host/src/strategies.ts). It then appears in **Settings** in the Mac app and web, and the terminal follows your choice.

   ```ts
   quarter: { name: 'By quarter', note: 'Each quarter gets a folder, divided by category.', use: byQuarter },
   ```

3. Check with `pnpm verify`, then reinstall the app with `pnpm install:mac`.

## Development

```text
shared/     constants, command table, strategy interfaces
backend/    library reading, database, grouping and sync, command handling
frontend/   screens (Svelte), Mac app (Electron), terminal and web server
```

```sh
pnpm verify                                 # dependency rules, types, tests, builds
node scripts/demo-library.ts <new folder> en   # a fake library to use instead of real photos
pnpm icons                                  # rebuild the icons
```

- [Specification](docs/SPEC.md) and [design decisions](docs/decisions) (Korean): if they differ, the decisions win.
- [CLAUDE.md](CLAUDE.md) (Korean): rules and skills for working with Claude Code

## License

[MIT](LICENSE). The bundled [Pretendard](frontend/ui/licenses/pretendard.txt) font and [Lucide](frontend/ui/licenses/lucide.txt) icons keep their own licenses.

---

<a id="korean"></a>

# 한국어

[English](#photo-organizer) · **한국어**

**iCloud 사진을 여행·등산·전시 같은 사건으로 묶어, 사진 앱 앨범과 내 Mac 폴더로 정리합니다.**

[시작하기](#시작하기) · [앱 사용하기](#앱-사용하기) · [정리 방식](#정리-방식-고르기) · [예약](#예약) · [안전 원칙](#안전-원칙) · [묶는 원리](#묶는-원리) · [개발](#개발)

<img src="docs/images/ko/events.png" width="860" alt="일본 여행, 부산 여행, 등산, 전시, 일상으로 묶인 사건 화면">

<sub>화면의 사진은 시험용으로 만든 것입니다.</sub>

## 특징

- **날짜가 아니라 사건으로 묶습니다.** 출국 전날의 공항 사진은 그 여행에, 전시를 보고 먹은 점심은 그 전시에 들어갑니다.
- **버튼 하나로 끝납니다.** `새 사진 동기화` 가 읽기, 묶기, 앨범 만들기, 폴더 저장을 이어서 합니다.
- **원하는 방식으로 정리합니다.** 사진 묶기 10가지와 폴더 구성 4가지에서 고르거나, 코드 없이 직접 만듭니다.
- **예약할 수 있습니다.** 읽기, 묶기, 동기화, 백업을 정한 시각에 알아서 합니다.
- **사진은 밖으로 나가지 않습니다.** 사진 앱이 Mac 에 만들어 둔 위치와 장면 정보만 씁니다.
- **원본을 건드리지 않습니다.** 사진 보관함은 읽기만 하고, 사진 앱에는 앨범을 더하기만 합니다.
- **한국어와 영어로**, Mac 앱과 웹, 터미널에서 씁니다.

## 시작하기

macOS, [Node.js](https://nodejs.org) 23.6 이상, [pnpm](https://pnpm.io) 이 필요합니다.

```sh
git clone https://github.com/BitterVitae/photo-organizer.git
cd photo-organizer
pnpm install
pnpm install:mac      # 응용 프로그램 폴더에 설치
```

### 처음 동기화하기

지금 Mac 에 로그인한 사용자의 사진 앱을 읽어 정리합니다. Apple 계정의 아이디와 비밀번호는 묻지 않습니다.

1. **Photo Organizer** 를 엽니다. 보관함을 읽기 전에는 **현황**에 시작 안내가 나옵니다. **연결 확인하기**를 누르고 macOS 가 권한을 물으면 허용합니다. 권한이 없거나 iCloud 사진이 꺼져 있는 것 같으면 무엇이 문제인지 알려 주고 해당 설정을 열어 줍니다.
2. **환경설정**에서 정리 방식을 고릅니다. 이미 만든 앨범은 옮기거나 지우지 않으므로 폴더 구성은 처음에 정하는 것이 좋습니다.
3. **새 사진 동기화**를 누릅니다. 보관함을 읽고 사건으로 묶습니다.
4. 무엇을 더하는지 확인하고 승인합니다. 사진 앱 앨범과 Mac 폴더를 한 번씩, 두 번 묻습니다.

그다음부터는 새 사진이 생겼을 때 같은 버튼을 누르거나 [예약](#예약)해 두면 됩니다.

| 명령 | 하는 일 |
|---|---|
| `pnpm install:mac` | 설치. `git pull` 뒤에 실행하면 업데이트. 앱을 먼저 끝내야 함 |
| `pnpm install:mac --login-item` | 로그인할 때 창 없이 시작하게 함께 등록 |
| `pnpm install:mac --dock` | Dock 에 늘 보이게 함께 고정 |
| `pnpm install:mac --uninstall` | 앱 지우기. 사진과 DB 는 남음 |
| `pnpm package:mac` | 설치 파일(`release/` 의 디스크 이미지)을 만든다. 앱, 응용 프로그램 폴더 바로가기, 삭제 항목이 들어 있다. 설치된 앱은 건드리지 않는다 |

> [!TIP]
> 매번 확인하기 번거로우면 Mac 앱의 **환경설정**에서 `동기화할 때 확인 창 생략` 을 켜세요. 버튼과 Mac 앱에서 저장한 예약에 적용되고, 더하기만 할 때만 생략합니다. 폴더에서 빼는 작업은 계속 확인합니다.

## 앱 사용하기

<img src="docs/images/ko/albums.png" width="860" alt="왼쪽에 연도, 카테고리, 여행, 날짜로 이어지는 앨범 트리가 있고 오른쪽에 하루의 사진이 있는 화면">

왼쪽 목록은 접힌 채 시작합니다. 펼치면 안에 든 것이 트리로 나옵니다.

| 목록 | 보여 주는 것 |
|---|---|
| 사건 | 여행, 등산 같은 카테고리별 사건 |
| 사진 내용 | 음식, 자연풍경처럼 사진에 담긴 것 |
| 사진 앱 앨범 | 사진 앱과 같은 폴더와 순서의 앨범 |

**사진 보기.** 사진을 더블클릭하면 크게 보입니다. ← 와 → 로 넘기고 Esc 로 닫습니다.

**사건 확인하기.** 사건을 열면 이름과 카테고리를 고치고, 왜 그렇게 묶었는지 볼 수 있습니다. 사진을 골라 새 사건으로 나누거나, 다른 사건으로 옮기거나, 뺄 수 있습니다. 확정한 사건만 앨범에 들어갑니다. 확실한 사건은 한꺼번에 확정할 수 있습니다.

## 사진이 저장되는 곳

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
│   ├── 등산/05-23 설악산 등산/
│   ├── 일상/03월/                   일상·캡처·받은 사진은 월별
│   └── 맛집·음식/04월/              같은 음식 사진을 내용별로도 모음
└── Database/photo_organizer.db
```

`Albums` 는 복제본이라 용량을 거의 쓰지 않습니다. iCloud 에서 지운 사진도 `Originals` 에는 남습니다.

## 정리 방식 고르기

<img src="docs/images/ko/settings.png" width="860" alt="사진 묶기 방법을 고르는 환경설정 화면">

**환경설정**에서 두 가지를 고릅니다. 버튼과 예약이 모두 고른 방식을 따릅니다.

**사진 묶기**

| 이름 | 이럴 때 |
|---|---|
| **활동과 나들이 나누기**(기본) | 여행, 등산, 전시, 공연을 각각 나누고, 20장 이상 찍은 평소 날은 나들이로 나눔 |
| 활동까지 나누기 | 나들이는 나누지 않고 나머지를 월별 일상에 모음 |
| 여행만 나누기 | 여행만 나누고 나머지는 월별 |
| 해외여행만 나누기 | 해외여행만 나누고 국내는 월별 |
| 이어진 여행 합치기 | 여러 도시를 도는 여행. 3일 안에 다시 떠나면 하나로 합침 |
| 여행과 출장 나누기 | 평일에만 다녀온 여행은 출장 후보로 두고 직접 확인 |
| 지역마다 나누기 | 사는 지역은 월별, 다른 지역은 찾아갈 때마다 |
| 날짜마다 나누기 | 하루가 사건 하나 |
| 촬영 간격으로 나누기 | 3시간 이상 찍지 않으면 다른 사건 |
| 월별로 모으기 | 여행도 나누지 않고 모두 월별 |

**앨범과 폴더**

| 이름 | 4월 11일에 떠난 일본 여행의 4월 12일 사진 |
|---|---|
| **카테고리별, 사건 폴더 안에 날짜마다**(기본) | `2026/해외여행/04-11 일본 여행/04-12` |
| 카테고리별, 날짜마다 | `2026/해외여행/04-12 일본 여행` |
| 카테고리별, 사건마다 | `2026/해외여행/04-11 일본 여행` |
| 월별 | `2026/04월/해외여행` |

이미 확정한 사건은 `이미 확정한 사건도 다시 묶기` 를 켰을 때만 다시 묶습니다. 이때 Mac 확인 창에서 승인받고 DB 를 먼저 백업합니다. 직접 고치거나 보류한 사건은 언제나 그대로 둡니다.

### 코드 없이 직접 만들기

<img src="docs/images/custom.png" width="860" alt="단계의 순서와 겹친 조건을 정하는 직접 만들기 화면">

환경설정에서 **직접 만들기**를 누릅니다. 단계, 조건, 괄호의 개수에는 제한이 없습니다.

- **정한 순서대로 적용합니다.** 다음 단계는 앞 단계의 결과를 받습니다. 순서는 ↑ 와 ↓ 로 바꿉니다.
- **기본 방법과 내 규칙을 함께 씁니다.** 여행 합치기, 출장, 지역, 날짜·간격, 많이 찍은 날을 한 방식에 모두 넣을 수 있습니다.
- **먼저 놓은 규칙이 우선입니다.** 내 규칙으로 뺀 사진은 뒤 단계가 바꾸지 않습니다.
- **조건은 괄호로 겹칩니다.** 괄호마다 `그리고` 나 `또는` 하나로 잇고, 조건 하나나 괄호 전체를 뒤집을 수 있습니다. 완성된 식은 `장소에 '도쿄' 그리고 (맛집·음식 또는 장면이 '바다')` 처럼 늘 보입니다.
- **조건으로 쓰는 것**은 장소, 장면, 사진 내용, 기간, 달, 요일, 시각, 앞 단계의 결과입니다.
- **지금 사진으로 미리 보기**를 누르면 저장하기 전에 규칙마다 몇 장이 맞는지 나옵니다.

연도 아래의 폴더 단계도 직접 정할 수 있습니다. 만든 방식을 고치려면 복사해서 새로 저장하고 이전 것을 지웁니다. 쓰고 있는 방식은 지울 수 없습니다.

TypeScript 로 만들려면 [TypeScript 로 만들기](#typescript-로-만들기)를 보세요.

> [!WARNING]
> 이미 동기화한 뒤에 폴더 구성을 바꾸면 사진 앱에 앨범이 새로 생기고 이전 앨범은 그대로 남습니다. 앱은 앨범을 지우지 않으므로 사진 앱에서 직접 지워야 합니다. 처음 동기화하기 전에 정하는 것이 좋습니다.

### 사진 한 장을 여러 앨범에

등산 가서 찍은 음식 사진은 등산이면서 음식입니다. 하루의 사진을 모두 보고, 사진마다 사건 앨범 하나와 맞는 **내용별 앨범**에 모두 넣습니다. 내용은 음식, 문서, 동물, 인물, 자연, 도시, 차량, 그림입니다. 사진은 복사하지 않습니다.

- 자연, 도시, 차량, 인물, 그림은 배경에 찍히기 쉬워 하루에 3장부터 넣습니다.
- 어떤 내용을 앨범으로 만들지는 **환경설정 → 내용별 앨범**에서 고릅니다. 처음에는 모두 켜져 있습니다.
- 맞지 않는 사진은 크게 열고 아래의 내용 버튼을 누릅니다. 그 사진은 바로 바뀝니다. 예시가 2장 이상 모이면 포함하거나 뺄 장면을 환경설정에서 권합니다.

### 이름과 이모지 꾸미기

<img src="docs/images/ko/names.png" width="860" alt="카테고리마다 이모지를 붙인 이름을 정하는 환경설정 화면">

**환경설정 → 이름 꾸미기**에서 카테고리와 사진 내용의 이름을 바꿉니다. 예를 들어 `해외여행` 을 `✈️ 세계여행` 으로 보이게 할 수 있습니다. 이름 앞의 단추로 이모지를 고르거나, **추천 이모지 붙이기**로 한 번에 꾸밉니다.

- 이름만 바뀌고 분류는 그대로입니다. 비우면 기본 이름으로 돌아갑니다.
- `💍 결혼식` 처럼 **카테고리를 직접 더할 수 있습니다**. 사건의 카테고리를 바꾸거나 내 규칙에서 고르면 사진이 들어갑니다. 더한 카테고리는 쓰는 사건과 규칙이 없을 때 지울 수 있습니다.
- **사진 앱 앨범과 폴더 이름에도 쓰기**를 켜지 않으면 이 앱에서만 보입니다. 전에 만든 앨범의 이름은 바뀌지 않으므로, 켜면 다음 동기화 때 새 앨범이 생깁니다. 이미 만든 앨범이 달라질 때는 먼저 묻습니다.
- 다른 항목의 앨범이 이미 쓰는 이름은 받지 않아 사진이 섞이지 않습니다.

## 예약

<img src="docs/images/ko/schedules.png" width="860" alt="읽기, 묶기, 현황 알림, 점검, 백업이 등록된 예약 화면">

**예약** 화면에서 20개까지 만들 수 있습니다. 프리셋, 요일과 시각, 간격 가운데 고르면 됩니다. Cron 을 안다면 식을 직접 쓰고, 저장하기 전에 다음 실행 다섯 번을 확인할 수 있습니다.

| 작업 | 하는 일 |
|---|---|
| 새 사진 읽기 | 날짜, 장소, 중복 여부를 읽음 |
| 사건으로 묶기 | 읽어 둔 사진을 여러 날 여행까지 묶음 |
| 읽고 묶기 | 위의 둘을 이어서 함 |
| 앨범과 폴더까지 동기화 | 읽고 묶은 뒤 사진 앱과 폴더까지 맞춤 |
| 승인한 계획 이어서 복사 | 이미 승인한 계획을 마저 끝냄 |
| 정리 현황 알림 | 다음에 만들 앨범과 확인할 사건의 수를 알림 |
| 상태 점검, DB 백업, 임시 파일 정리 | 관리 작업. 백업은 최근 7개를 남김 |

빨리 시작하려면 예약 묶음을 더하세요. **일반**(5분마다 읽고 밤에 묶기), **저부하**, 사진이 아주 많을 때의 **처음 읽기**가 있습니다. 묶음에는 동기화가 없으니 원하면 직접 더합니다.

- Mac 앱이 켜져 있는 동안 한 번에 하나씩 실행합니다. 창은 닫아도 됩니다.
- 예약한 동기화는 `동기화할 때 확인 창 생략` 을 켜지 않았으면 먼저 묻습니다. 웹에서 저장한 예약은 늘 묻습니다.
- 잠자기 중이거나 앱이 꺼져 있어 놓친 예약은 한 번만 실행하거나 건너뜁니다. 예약마다 고릅니다.
- 배터리로 쓰는 동안에는 동기화와 복사를 미룹니다. **환경설정**에서 바꿀 수 있습니다.
- 실패하면 다시 시도하고, 실행 기록은 1년 동안 남습니다.

<details>
<summary><b>Cron 식</b></summary>

초, 분, 시, 일, 월, 요일의 여섯 칸입니다.

| 식 | 실행할 때 |
|---|---|
| `0 */5 * * * *` | 5분마다 |
| `0 30 2 * * *` | 매일 02:30 |
| `0 0 21 * * MON-FRI` | 평일 21:00 |
| `0 0 4 L * *` | 매월 마지막 날 04:00 |
| `0 30 3 ? * SUN#1` | 매월 첫째 일요일 03:30 |

`*` `,` `-` `/` `?` `L` `W` `#` 을 쓸 수 있습니다. 따로 고르지 않으면 Mac 의 시간대를 따릅니다.

</details>

## 안전 원칙

| 원칙 | 내용 |
|---|---|
| 읽기 전용 | 보관함 DB 는 임시 복사본만 엽니다. |
| 승인 | 앨범과 폴더는 사람이 승인해야 바뀝니다. 확인 창 생략을 직접 켰다면 더하기만 할 때는 묻지 않습니다. |
| 덮어쓰지 않음 | 같은 이름의 다른 파일이 있으면 멈춥니다. |
| 읽지 않는 정보 | 인물 이름, 사진 속 글자, 가려진 사진, 휴지통 |

## 웹과 터미널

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

## 묶는 원리

기본인 `활동과 나들이 나누기` 는 AI 모델이 아니라 **시각, 위치, 사진 앱의 장면 정보를 보는 규칙**입니다. 같은 사진이면 결과가 늘 같고, 왜 그렇게 묶었는지 사진마다 이유가 남습니다.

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
| 3. 생활권 | 한국에서 찍은 사진이 있으면 한국, 없으면 가장 여러 날 찍은 나라를 국내로 봅니다. 생활권은 해마다 가장 여러 날 사진을 찍은 동네입니다. 이사해도 그해 기준으로 바뀝니다. |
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

### 신뢰도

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

## TypeScript 로 만들기

대부분은 [코드 없이 직접 만들기](#코드-없이-직접-만들기)로 충분합니다. 편집 화면으로 나타낼 수 없는 판단이 필요할 때 씁니다. 정리는 두 단계이고, 단계마다 전략을 바꿔 끼울 수 있습니다.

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

<details>
<summary><b>PhotoClassifier 만들기: 무엇을 한 사건으로 묶을까</b></summary>

`PhotoClassifier` 는 세 가지로 이루어집니다.

| 이름 | 하는 일 |
|---|---|
| `version` | 결과에 남는 규칙 이름. 결과가 달라지게 고치면 바꿉니다. |
| `group(photos)` | 사진 전체를 받아 사건 목록을 돌려줍니다. |

사진마다 받는 값은 촬영 시각 `local`, 위치 `lat` `lon` `altitude`, 지역 `country` `province` `places`, 장면 `labels`, 담긴 내용 전부 `contents`, 그리고 `isScreenshot`, `sourceApp` 입니다. **사진 파일 자체는 받지 않습니다.**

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

**처음부터 만들기:** 장소를 보지 않고 한 해를 사건 하나로 묶습니다.

```ts
export const byYear: PhotoClassifier = {
  version: 'by-year-1',
  group: (photos) => [...Map.groupBy(photos, (p) => p.local?.slice(0, 4) ?? null)].map(([year, list]) => ({
    title: year ?? '날짜를 알 수 없는 사진', category: year ? 'DAILY' : 'UNKNOWN',
    startDate: year && `${year}-01-01`, endDate: year && `${year}-12-31`, place: null,
    confidence: year ? 1 : 0, evidence: [`${list.length}장`], warnings: [],
    photos: list.map((p) => ({ photoId: p.id, confidence: 1, reason: '같은 해에 찍음' })),
  })),
};
```

- 받은 사진을 **빠짐없이 한 번씩** 넣어야 합니다. 빠지거나 겹치면 저장하지 않습니다.
- `category` 는 이미 있는 카테고리 코드여야 합니다. 기본 코드는 `analysis.ts` 의 `CATEGORIES` 에 있습니다.
- 이미 확정한 사건은 다시 묶기를 골랐을 때만 바뀝니다.

</details>

<details>
<summary><b>AlbumLayout 만들기: 어느 앨범에 둘까</b></summary>

기본 구조는 `연도 / 카테고리 / 앨범` 입니다.

| 사진 | 앨범 이름 | 예 |
|---|---|---|
| 하루짜리 사건 | 날짜와 이름 | `2026/등산/05-23 설악산 등산` |
| 여러 날 사건 | 찍은 날짜마다 하나씩 | `2026/해외여행/04-11 일본 여행`<br>`2026/해외여행/04-12 일본 여행` |
| 일상, 캡처, 받은 사진 | 월 | `2026/일상/03월` |
| 음식처럼 고른 내용의 사진 | 위 앨범에 더해 내용마다 월별로 한 번 더 | `2026/맛집·음식/04월` |

구조를 바꾸려면 `albumsFor` 하나만 구현합니다. 사진마다 아래 값을 받습니다.

| 값 | 뜻 | 예 |
|---|---|---|
| `category` | 카테고리 코드와 이름 | `{ code: 'TRAVEL_ABROAD', name: '해외여행' }` |
| `title` | 사건 이름 | `일본 여행` |
| `startDate`, `endDate` | 사건의 시작일과 종료일 | `2026-04-11`, `2026-04-13` |
| `photoDate` | 이 사진을 찍은 날 | `2026-04-12` |
| `collective` | 일상처럼 여러 일을 모은 사건인지 | `false` |
| `themes` | 함께 넣을 내용별 앨범 | `['FOOD', 'NATURE']` |

돌려주는 값은 **바깥 폴더부터 앨범 이름까지**의 목록입니다. 위의 예로 든 사진에 적용하면 이렇게 됩니다.

**분기별로 나누기:** `2026/2분기/해외여행`

```ts
export const byQuarter: AlbumLayout = {
  albumsFor: ({ category, photoDate }) =>
    photoDate ? [[photoDate.slice(0, 4), `${Math.ceil(Number(photoDate.slice(5, 7)) / 3)}분기`, category.name]] : [],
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

</details>

### 적용하기

1. 전략 파일을 만듭니다. 폴더 구성은 `backend/store/src`, 분류는 `backend/engine/src` 에 두고 같은 폴더의 `index.ts` 에서 내보냅니다.
2. [`strategies.ts`](backend/host/src/strategies.ts)의 `LAYOUTS` 나 `CLASSIFIERS` 에 한 줄 더합니다. Mac 앱과 웹의 **환경설정**에 나타나고, 터미널도 고른 방식을 따릅니다. 한국어 문구는 `msg` 로 감싸고 영어를 [`en.ts`](shared/foundation/src/en.ts)에 적습니다.

   ```ts
   quarter: { name: msg('분기별'), note: msg('분기마다 폴더를 두고 그 안을 카테고리로 나눕니다.'), use: byQuarter },
   ```

3. `pnpm verify` 로 확인하고 `pnpm install:mac` 으로 앱을 다시 설치합니다.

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
