import { describeCustom } from '@photo-organizer/api';
import type { CustomStrategy, LayoutRule, AlbumItem, AlbumLayout, PhotoClassifier, Strategies, StrategyChoice, StrategyOptions } from '@photo-organizer/api';
import { abroadOnly, byDay, byMonth, byRegion, bySession, busyDays, customClassifier, joinedTrips, ruleClassifier, tripsOnly, workTrips } from '@photo-organizer/engine';
import { c, CATEGORIES, filedCategory, msg, t } from '@photo-organizer/foundation';
import { albumPaths, customLayout, eventLayout, monthLayout, nestedLayout, readCustom, yearCategoryLayout, type Store } from '@photo-organizer/store';

/** 화면에서 고를 수 있는 전략. 새 전략은 여기에 한 줄 더하면 웹·Electron·CLI 에 함께 생긴다. 첫 번째가 기본이다. 기본을 바꿀 때는 저장된 값이 없는 DB 가 옛 기본을 지키도록 MIGRATIONS 에서 옛 값을 적어 준다. */
export const CLASSIFIERS: Record<string, { name: string; note: string; use: PhotoClassifier }> = {
  busy: { name: msg('활동과 나들이 나누기'), note: msg('여행, 등산, 전시, 공연을 나누고, 하루에 20장 이상 찍은 평소 날은 나들이로 뗍니다.'), use: busyDays },
  rules: { name: msg('활동까지 나누기'), note: msg('여행, 등산, 전시, 공연을 각각 사건으로 나눕니다. 나머지는 월별 일상에 모읍니다.'), use: ruleClassifier },
  trips: { name: msg('여행만 나누기'), note: msg('여행만 사건으로 나누고 나머지는 월별 일상에 모읍니다.'), use: tripsOnly },
  abroad: { name: msg('해외여행만 나누기'), note: msg('해외여행만 사건으로 나누고 국내는 월별 일상에 모읍니다.'), use: abroadOnly },
  joined: { name: msg('이어진 여행 합치기'), note: msg('3일 안에 다시 떠난 여행을 하나로 합칩니다. 여러 도시를 도는 여행에 맞습니다.'), use: joinedTrips },
  work: { name: msg('여행과 출장 나누기'), note: msg('평일에만 다녀온 여행은 출장 후보로 두고 직접 확인하게 합니다.'), use: workTrips },
  region: { name: msg('지역마다 나누기'), note: msg('사는 지역은 월별로 모으고, 다른 지역은 찾아갈 때마다 사건으로 만듭니다.'), use: byRegion },
  day: { name: msg('날짜마다 나누기'), note: msg('하루를 사건 하나로 만듭니다.'), use: byDay },
  session: { name: msg('촬영 간격으로 나누기'), note: msg('3시간 이상 찍지 않으면 다른 사건으로 봅니다.'), use: bySession },
  month: { name: msg('월별로 모으기'), note: msg('여행도 나누지 않고 모두 달마다 모읍니다.'), use: byMonth },
};
export const LAYOUTS: Record<string, { name: string; note: string; use: AlbumLayout }> = {
  nested: { name: msg('카테고리별, 사건 폴더 안에 날짜마다'), note: msg('여행이나 출장마다 폴더를 만들고 그 안에 날짜별 앨범을 둡니다.'), use: nestedLayout },
  category: { name: msg('카테고리별, 날짜마다'), note: msg('여러 날 여행이나 출장은 날짜마다 앨범을 만듭니다.'), use: yearCategoryLayout },
  event: { name: msg('카테고리별, 사건마다'), note: msg('여러 날 여행이나 출장도 앨범 하나에 모읍니다.'), use: eventLayout },
  month: { name: msg('월별'), note: msg('달마다 폴더를 두고 그 안을 카테고리로 나눕니다.'), use: monthLayout },
};
const DEFAULT: StrategyChoice = { classifier: Object.keys(CLASSIFIERS)[0]!, layout: Object.keys(LAYOUTS)[0]! };

/** 기본으로 있는 것과 사용자가 만든 것을 합친다. 사용자가 만든 것의 id 는 UUID 라 겹치지 않는다. */
function available(store: Store) {
  const classifiers = new Map<string, { name: string; note: string; use: PhotoClassifier; custom: CustomStrategy | null }>(Object.entries(CLASSIFIERS).map(([id, x]) => [id, { ...x, name: t(x.name), note: t(x.note), custom: null }]));
  const layouts = new Map<string, { name: string; note: string; use: AlbumLayout; custom: CustomStrategy | null }>(Object.entries(LAYOUTS).map(([id, x]) => [id, { ...x, name: t(x.name), note: t(x.note), custom: null }]));
  for (const [id, custom] of readCustom(store)) {
    if (custom.kind === 'classifier') classifiers.set(id, { name: custom.name, note: describeCustom(custom), use: customClassifier(id, custom.rule), custom });
    else layouts.set(id, { name: custom.name, note: describeCustom(custom), use: customLayout(custom.rule), custom });
  }
  return { classifiers, layouts };
}
export function readChoice(store: Store): StrategyChoice {
  const classifier = store.text('classifier'), layout = store.text('layout'), { classifiers, layouts } = available(store);
  return { classifier: classifier !== null && classifiers.has(classifier) ? classifier : DEFAULT.classifier, layout: layout !== null && layouts.has(layout) ? layout : DEFAULT.layout };
}
/** 더 새 버전에서 만들었거나 사라져 읽을 수 없는 것이 저장돼 있다. 기본으로 묶으면 앨범이 다른 구성으로 또 생긴다. */
export function isLost(store: Store): boolean {
  const classifier = store.text('classifier'), layout = store.text('layout'), { classifiers, layouts } = available(store);
  return (classifier !== null && !classifiers.has(classifier)) || (layout !== null && !layouts.has(layout));
}
export function strategiesOf(store: Store, choice: StrategyChoice): Strategies {
  const { classifiers, layouts } = available(store), classifier = classifiers.get(choice.classifier), layout = layouts.get(choice.layout);
  if (!classifier || !layout) throw new Error(t`없는 정리 방식입니다.`);
  return { classifier: classifier.use, layout: layout.use };
}

/** 화면에 보여 줄 예. 실제로 만들 이름과 같게 전략을 그대로 돌린다. */
function examples(layout: AlbumLayout): string[] {
  const trip = { category: { code: 'TRAVEL_ABROAD', name: filedCategory('TRAVEL_ABROAD', c(CATEGORIES.TRAVEL_ABROAD)) }, title: c('{0} 여행', c`일본`), startDate: '2026-04-11', endDate: '2026-04-13', collective: false, themes: [] };
  const daily: AlbumItem = { category: { code: 'DAILY', name: filedCategory('DAILY', c(CATEGORIES.DAILY)) }, title: '', startDate: '2026-03-01', endDate: '2026-03-31', photoDate: '2026-03-02', collective: true, themes: [] };
  const items: AlbumItem[] = [{ ...trip, photoDate: '2026-04-11' }, { ...trip, photoDate: '2026-04-12' }, daily];
  return [...new Set(items.flatMap((item) => albumPaths(layout, item)))];
}
export const previewLayout = (rule: LayoutRule): string[] => examples(customLayout(rule));
export function readOptions(store: Store): Omit<StrategyOptions, 'regroupable' | 'outdated' | 'version'> {
  const { classifiers, layouts } = available(store);
  return {
    current: readChoice(store), lost: isLost(store),
    classifiers: [...classifiers].map(([id, { name, note, custom }]) => ({ id, name, note, custom, examples: [] })),
    layouts: [...layouts].map(([id, { name, note, use, custom }]) => ({ id, name, note, custom, examples: examples(use) })),
  };
}
