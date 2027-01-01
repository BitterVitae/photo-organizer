import { SPLITTABLE } from '@photo-organizer/api';
import type { AnalysisPhoto, Assignment, Condition, EventDraft, GroupingRule, PhotoClassifier, RuleStep, Step, When } from '@photo-organizer/api';
import { ANALYSIS, CATEGORIES, GROUPING as G, c, stored, type CategoryCode } from '@photo-organizer/foundation';
import { locate, ruleClassifier } from './analyze.ts';

/**
 * 기본 규칙(ruleClassifier)이 나눈 결과를 다르게 모으는 전략들. 여행·생활권·잘못된 GPS 의 판단은 기본 규칙 한 곳에서만 한다.
 * 캡처, 받은 사진, 날짜를 모르는 사진은 어느 전략에서나 기본 규칙 그대로 둔다.
 */
const ASIDE: readonly string[] = ['CAPTURE', 'RECEIVED', 'UNKNOWN'] satisfies CategoryCode[];
const isTrip = (e: EventDraft) => e.category === 'TRAVEL_ABROAD' || e.category === 'TRAVEL_DOMESTIC';

type Item = { photo: AnalysisPhoto; assignment: Assignment; from: EventDraft; /** 촬영 시각(현지) */ local: string; /** 새벽은 전날로 본 날짜 */ day: string };
const HOUR = 3_600_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
function mostCommon<T>(list: readonly T[]): T | undefined {
  const count = new Map<T, number>();
  for (const x of list) count.set(x, (count.get(x) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** 기본 규칙처럼 경고가 있으면 한꺼번에 확정하는 후보가 되지 못한다. */
const capped = (confidence: number, warnings: readonly string[]) => warnings.length ? Math.min(confidence, ANALYSIS.uncertainCap) : confidence;

function draft(items: Item[], title: string, category: string, place: string | null, warnings: string[] = []): EventDraft {
  const days = [...new Set(items.map((i) => i.day))].sort(), photos = items.map((i) => i.assignment), confidence = photos.reduce((n, p) => n + p.confidence, 0) / photos.length;
  return { title, category, place, startDate: days[0]!, endDate: days.at(-1)!, confidence: Math.round(capped(confidence, warnings) * 100) / 100,
    evidence: [stored`${days.length}일 동안 ${photos.length}장`], warnings, photos };
}
/** 달마다 일상 하나로 모은다. */
const monthly = (items: Item[]): EventDraft[] => [...Map.groupBy(items, (i) => i.local.slice(0, 7))].map(([month, list]) =>
  draft(list, c`${Number(month.slice(0, 4))}년 ${Number(month.slice(5))}월 ${c(CATEGORIES.DAILY)}`, 'DAILY', null));
/** 구·군처럼 넓은 쪽의 장소 이름. places 는 자세한 것부터 들어 있다. */
const placeOf = (items: Item[]): string | null => mostCommon(items.flatMap((i) => i.photo.places.at(-1) ?? i.photo.province ?? [])) ?? null;
/**
 * 절반 넘게 든 여행이나 활동이 있으면 그 이름과 카테고리를 쓰고, 없으면 나들이다.
 * name 은 이름을 정한다. from 은 따를 사건이고, whole 은 그 사건의 사진이 모두 여기 있다는 뜻이다.
 */
function outing(items: Item[], name: (from: EventDraft | null, whole: boolean) => string | null = (from) => from?.title ?? null): EventDraft {
  const main = mostCommon(items.map((i) => i.from))!, count = items.filter((i) => i.from === main).length, place = placeOf(items);
  if (main.category === 'DAILY' || count * 2 <= items.length) return draft(items, name(null, false) ?? place ?? c(CATEGORIES.OUTING), 'OUTING', place);
  const whole = count === main.photos.length, title = name(main, whole) ?? main.title;
  return draft(items, title, main.category as CategoryCode, title === main.title ? main.place : place, main.warnings);
}

type Items = (events: EventDraft[]) => Item[];
/** 사건의 사진을 찍은 순서대로 꺼낸다. 날짜를 모르는 사진은 빠진다. */
function itemsOf(photos: AnalysisPhoto[]): Items {
  const byId = new Map(photos.map((p) => [p.id, p]));
  return (list) => list.flatMap((from) => from.photos.flatMap((assignment): Item[] => { const photo = byId.get(assignment.photoId)!, { local } = photo; return local === null ? [] : [{ photo, assignment, from, local, day: new Date(Date.parse(`${local}Z`) - ANALYSIS.dayStartHour * HOUR).toISOString().slice(0, 10) }]; }))
    .sort((a, b) => (a.local < b.local ? -1 : a.local > b.local ? 1 : a.photo.id < b.photo.id ? -1 : 1));
}
/** rest 에는 따로 둔 것을 뺀 사진이 찍은 순서대로 들어온다. */
function strategy(id: string, regroup: (events: EventDraft[], rest: Items) => EventDraft[]): PhotoClassifier {
  return {
    version: `${ruleClassifier.version}+${id}-1`,
    themeOf: ruleClassifier.themeOf,
    group(photos) {
      const items = itemsOf(photos), events = ruleClassifier.group(photos);
      const aside = events.filter((e) => ASIDE.includes(e.category));
      return [...aside, ...regroup(events.filter((e) => !ASIDE.includes(e.category)), items)];
    },
  };
}
/** keep 에 맞는 사건만 남기고 나머지는 달마다 모은다. */
const keepOnly = (events: EventDraft[], items: Items, keep: (e: EventDraft) => boolean) => [...events.filter(keep), ...monthly(items(events.filter((e) => !keep(e))))];
const only = (id: string, keep: (e: EventDraft) => boolean) => strategy(id, (events, items) => keepOnly(events, items, keep));
/** 앞 사진과 이어지지 않는 곳에서 나눈다. */
function runs(items: Item[], continues: (before: Item, now: Item) => boolean): Item[][] {
  const out: Item[][] = [];
  for (const i of items) { const run = out.at(-1); if (run && continues(run.at(-1)!, i)) run.push(i); else out.push([i]); }
  return out;
}

export const tripsOnly = only('trips', isTrip);
export const abroadOnly = only('abroad', (e) => e.category === 'TRAVEL_ABROAD');
export const byMonth = only('month', () => false);
export const byDay = strategy('day', (events, items) => runs(items(events), (a, b) => a.day === b.day).map((list) => outing(list)));
const gapMs = (a: Item, b: Item) => Date.parse(`${b.local.slice(0, 19)}Z`) - Date.parse(`${a.local.slice(0, 19)}Z`);
const withHour = (list: Item[]) => outing(list, (from, whole) => whole ? null : c`${from?.title ?? placeOf(list) ?? c(CATEGORIES.OUTING)} ${Number(list[0]!.local.slice(11, 13))}시`);
export const bySession = strategy('session', (events, items) => runs(items(events), (a, b) => gapMs(a, b) < G.sessionMs).map(withHour));
/** 사진이 많은 날만 나들이로 떼고 나머지 일상은 달마다 둔다. 여행과 활동은 기본 규칙 그대로다. */
function splitBusy(events: EventDraft[], items: Items, min: number): EventDraft[] {
  const days = runs(items(events.filter((e) => e.category === 'DAILY')), (a, b) => a.day === b.day), busy = days.filter((d) => d.length >= min);
  return [...events.filter((e) => e.category !== 'DAILY'), ...busy.map((list) => outing(list)), ...monthly(days.filter((d) => d.length < min).flat())];
}
export const busyDays = strategy('busy', (events, items) => splitBusy(events, items, G.busyPhotos));
type Geography = { region: (i: Item) => string | undefined; away: (i: Item) => boolean; /** 위치가 없으면 앞뒤 사진으로 채운 나라와 지역 */ near: (i: Item) => string[] };
/** 지역, 국내 여부, 사는 지역은 사진 전체를 봐야 안다. 단계를 거치며 사진이 빠지기 전에 한 번만 정한다. */
function geography(events: EventDraft[], items: Items): Geography {
  const all = items(events), spots = locate(all.map((i) => i.photo)), provinces = new Map<string, string>();
  for (const list of [all, [...all].reverse()]) { // 지역 이름만 빠졌으면 그날 같은 나라에서 찍은 가까운 사진을 따른다.
    let last: Item | undefined;
    for (const i of list) {
      const spot = spots.get(i.photo.id), near = last && last.day === i.day && spots.get(last.photo.id)!.country === spot?.country ? provinces.get(last.photo.id) : undefined;
      const province = provinces.get(i.photo.id) ?? spot?.province ?? near;
      if (province) { provinces.set(i.photo.id, province); last = i; }
    }
  }
  const regions = new Map(all.flatMap(({ photo: { id } }) => { const spot = spots.get(id), region = provinces.get(id) ?? (spot?.abroad ? spot.country : undefined); return region ? [[id, region] as const] : []; }));
  const region = (i: Item) => regions.get(i.photo.id);
  // 등산·전시는 지역 경계를 넘어도 한 사건이고, 위치를 모르는 사진은 든 사건의 지역을 따른다.
  for (const [from, list] of Map.groupBy(all, (i) => i.from)) {
    const main = from.category === 'DAILY' ? undefined : mostCommon(list.flatMap((i) => region(i) ?? []));
    if (main) for (const i of list) if (!isTrip(from) || !region(i)) regions.set(i.photo.id, main);
  }
  const homeOf = (list: Item[]) => mostCommon([...new Set(list.filter((i) => spots.get(i.photo.id)?.abroad === false && region(i)).map((i) => `${i.day} ${region(i)}`))].map((k) => k.slice(11)));
  const ever = homeOf(all), homes = new Map([...Map.groupBy(all, (i) => i.day.slice(0, 4))].map(([year, list]) => [year, homeOf(list) ?? ever]));
  return { region, away: (i) => region(i) !== undefined && region(i) !== homes.get(i.day.slice(0, 4)),
    near: ({ photo }) => [spots.get(photo.id)?.country, provinces.get(photo.id)].filter((x) => typeof x === 'string') };
}
/** 해마다 가장 여러 날 찍은 국내 지역은 달마다 모으고, 다른 지역은 찾아갈 때마다 사건으로 만든다. divided 면 앞 단계가 나눈 사건 안에서만 나눈다. */
function splitRegions(events: EventDraft[], items: Items, { region, away } = geography(events, items), divided = false): EventDraft[] {
  const visits = (list: Item[]) => [...Map.groupBy(list.filter(away), (i) => region(i)!)].flatMap(([name, there]) =>
    runs(there, (a, b) => dayNumber(b.day) - dayNumber(a.day) <= G.regionGapDays).map((run) => outing(run, (from, whole) => !from ? name : whole || !isTrip(from) ? null : c`${name} 여행`)));
  if (!divided) { const all = items(events); return [...monthly(all.filter((i) => !away(i))), ...visits(all)]; }
  return events.flatMap((e) => {
    const list = items([e]), home = list.filter((i) => !away(i));
    if (home.length === list.length) return [e];
    return [...(home.length === 0 ? [] : e.category === 'DAILY' ? monthly(home) : [outing(home)]), ...visits(list)];
  });
}
export const byRegion = strategy('region', (events, items) => splitRegions(events, items));
/** 며칠 간격으로 이어진 여행을 하나로 합친다. 사이에 집에서 찍은 사진은 일상에 남는다. */
function joinTrips(events: EventDraft[], items: Items, gapDays: number): EventDraft[] {
  const trips = events.filter(isTrip).sort((a, b) => (a.startDate! < b.startDate! ? -1 : 1)), groups: EventDraft[][] = [];
  for (const e of trips) {
    const group = groups.at(-1), end = group && group.map((g) => g.endDate!).sort().at(-1)!;
    if (group && dayNumber(e.startDate!) - dayNumber(end!) <= gapDays) group.push(e); else groups.push([e]);
  }
  return [...events.filter((e) => !isTrip(e)), ...groups.map((group) => {
    if (group.length === 1) return group[0]!;
    const places = [...new Set(group.map((g) => g.place).filter((p) => p !== null))], place = places.length ? places.slice(0, G.titlePlaces).join('·') : null;
    return draft(items(group), place ? c`${place} 여행` : c('여행'), group.some((g) => g.category === 'TRAVEL_ABROAD') ? 'TRAVEL_ABROAD' : 'TRAVEL_DOMESTIC', place, [...new Set(group.flatMap((g) => g.warnings))]);
  })];
}
export const joinedTrips = strategy('joined', (events, items) => joinTrips(events, items, G.joinGapDays));
/** 평일에만 다녀온 여행을 출장으로 본다. 사진만으로는 확실하지 않아 늘 직접 확인하게 한다. */
type Span = { start: string; end: string };
const ownSpan = (e: EventDraft): Span => ({ start: e.startDate!, end: e.endDate! });
/** spanOf 는 나누기 전 여행의 기간이다. 나뉜 조각만 보면 주말여행의 금요일이 출장이 된다. */
const markWork = (events: EventDraft[], spanOf = ownSpan): EventDraft[] => events.map((e) => {
  const { start, end } = spanOf(e), first = dayNumber(start), days = dayNumber(end) - first + 1;
  // 1970-01-01 은 목요일이다.
  const weekdays = Array.from({ length: days }, (_, i) => (first + i + 4) % 7).every((d) => d !== 0 && d !== 6);
  return isTrip(e) && weekdays ? { ...e, category: 'BUSINESS', title: e.place ? c`${e.place} 출장` : c(CATEGORIES.BUSINESS), confidence: Math.min(e.confidence, ANALYSIS.uncertainCap), warnings: [...e.warnings, stored`평일에만 다녀와서 출장으로 보았습니다. 여행이면 카테고리를 바꾸세요.`] } : e;
});
export const workTrips = strategy('work', (events) => markWork(events));

const same = (x: string) => x.normalize('NFC').toLowerCase();
/** 조건이 많아도 사진의 이름은 한 번만 다듬는다. */
const namesOf = (() => {
  const known = new WeakMap<AnalysisPhoto, { places: string[]; scenes: Set<string> }>();
  return (p: AnalysisPhoto) => {
    let names = known.get(p);
    if (!names) known.set(p, names = { places: [p.country, p.province, ...p.places].filter((x) => x !== null).map(same), scenes: new Set(p.labels.map(same)) });
    return names;
  };
})();
/** 조건 하나나 괄호 하나를 사진마다 물어볼 함수로 바꾼다. */
function test(c: Condition | When, near: Geography['near']): (i: Item) => boolean {
  const holds = ((): (i: Item) => boolean => {
    switch (c.on) {
      case 'group': { const tests = c.items.map((x) => test(x, near)); return c.join === 'and' ? (i) => tests.every((f) => f(i)) : (i) => tests.some((f) => f(i)); }
      case 'place': { const text = same(c.text); return (i) => namesOf(i.photo).places.some((x) => x.includes(text)) || near(i).some((x) => same(x).includes(text)); }
      case 'scene': { const text = same(c.text); return (i) => namesOf(i.photo).scenes.has(text); }
      case 'theme': return (i) => ruleClassifier.themeOf(i.photo) === c.is;
      case 'category': return (i) => i.from.category === c.is;
      // 날짜는 사건과 같이 새벽을 전날로 본다.
      case 'dates': return (i) => c.from <= i.day && i.day <= c.to;
      case 'months': return (i) => c.in.includes(Number(i.day.slice(5, 7)));
      case 'weekdays': return (i) => c.in.includes(new Date(`${i.day}T00:00:00Z`).getUTCDay());
      case 'hours': return (i) => { const hour = Number(i.local.slice(11, 13)); return c.from < c.to ? c.from <= hour && hour < c.to : hour >= c.from || hour < c.to; };
    }
  })();
  return c.not ? (i) => !holds(i) : holds;
}
const spans: Record<RuleStep['span'], (a: Item, b: Item) => boolean> = {
  visit: (a, b) => dayNumber(b.day) - dayNumber(a.day) <= 1, day: (a, b) => a.day === b.day, month: (a, b) => a.local.slice(0, 7) === b.local.slice(0, 7),
};
/** 조건에서 결과로 직접 고른 카테고리 */
const named = (w: When): string[] => w.items.flatMap((x) => x.on === 'group' ? named(x) : x.on === 'category' && !x.not ? [x.is] : []);
/** 조건에 맞는 사진을 원래 사건에서 빼 새 사건으로 만든다. 사용자가 정한 것이라 확실한 것으로 본다. */
function takeOut(events: EventDraft[], items: Items, rule: RuleStep, near: Geography['near']): { rest: EventDraft[]; made: EventDraft[] } {
  // 캡처와 받은 사진은 조건에서 직접 골랐을 때만 뺀다.
  const holds = test(rule.when, near), asked = named(rule.when), open = events.filter((e) => !ASIDE.includes(e.category) || asked.includes(e.category));
  const hits = [...Map.groupBy(items(open).filter(holds), (i) => i.day).values()].filter((day) => day.length >= rule.perDay).flat();
  const made = runs(hits.map((i) => ({ ...i, assignment: { ...i.assignment, confidence: ANALYSIS.assign.located, reason: stored`직접 만든 규칙: ${rule.title}` } })), spans[rule.span]).map((list) => {
    const month = list[0]!.local;
    return draft(list, rule.span === 'month' ? c`${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월 ${rule.title}` : rule.title, rule.category, placeOf(list));
  });
  const moved = new Set(hits.map((i) => i.photo.id));
  const rest = events.flatMap((e): EventDraft[] => {
    const photos = e.photos.filter((p) => !moved.has(p.photoId));
    if (photos.length === e.photos.length) return [e];
    if (photos.length === 0) return [];
    const list = items([{ ...e, photos }]);
    return [list.length === photos.length ? { ...draft(list, e.title, e.category, e.place, e.warnings), confidence: e.confidence } : { ...e, photos }];
  });
  return { rest, made };
}

/** 사용자가 놓은 순서대로 단계를 모두 쓴다. 규칙으로 뺀 사건은 그 뒤의 단계가 건드리지 않아, 먼저 놓은 것이 이긴다. */
export function groupCustom({ steps }: GroupingRule, photos: AnalysisPhoto[]): { events: EventDraft[]; after: { events: number; matched: number | null }[] } {
  const items = itemsOf(photos), fixed: EventDraft[] = [], isAside = (e: EventDraft) => ASIDE.includes(e.category);
  let now = ruleClassifier.group(photos), divided = false;
  const geo = geography(now.filter((e) => !isAside(e)), items), spans = new Map<string, Span>();
  const spanOf = (e: EventDraft): Span => { const all = e.photos.flatMap((p) => spans.get(p.photoId) ?? []); return { start: all.map((x) => x.start).sort()[0] ?? e.startDate!, end: all.map((x) => x.end).sort().at(-1) ?? e.endDate! }; };
  const remember = (events: EventDraft[]) => { for (const [e, span] of events.filter(isTrip).map((e) => [e, spanOf(e)] as const)) for (const p of e.photos) spans.set(p.photoId, span); };
  remember(now);
  const method = (step: Exclude<Step, RuleStep>, events: EventDraft[]): EventDraft[] => {
    switch (step.use) {
      // 앞 단계가 만든 출장과 나들이는 고를 수 있는 것이 아니므로 남긴다.
      case 'keep': return keepOnly(events, items, (e) => (SPLITTABLE as readonly string[]).includes(e.category) ? (step.keep as readonly string[]).includes(e.category) : e.category !== 'DAILY');
      case 'join': { const joined = joinTrips(events, items, step.days); remember(joined); return joined; }
      case 'work': return markWork(events, spanOf);
      case 'region': return splitRegions(events, items, geo, divided);
      case 'busy': return splitBusy(events, items, step.photos);
      case 'split': {
        const continues = (a: Item, b: Item) => (!step.day || a.day === b.day) && (!step.hours || gapMs(a, b) < step.hours * HOUR), made = (list: Item[]) => step.hours ? withHour(list) : outing(list);
        // 앞에서 이미 나눈 것은 다시 합치지 않고 그 안에서만 나눈다.
        return divided ? events.flatMap((e) => { const list = runs(items([e]), continues); return list.length === 1 ? [e] : list.map(made); }) : runs(items(events), continues).map(made);
      }
    }
  };
  const after = steps.map((step) => {
    let matched: number | null = null;
    if (step.use === 'rule') { const { rest, made } = takeOut(now, items, step, geo.near); now = rest; fixed.push(...made); matched = made.reduce((n, e) => n + e.photos.length, 0); }
    else { now = [...now.filter(isAside), ...method(step, now.filter((e) => !isAside(e)))]; divided ||= step.use === 'split' || step.use === 'region' || step.use === 'busy'; }
    return { events: now.length + fixed.length, matched };
  });
  return { events: [...now, ...fixed], after };
}
export const customClassifier = (id: string, rule: GroupingRule): PhotoClassifier => ({
  version: `${ruleClassifier.version}+custom-${id}-1`, themeOf: ruleClassifier.themeOf, group: (photos) => groupCustom(rule, photos).events,
});
