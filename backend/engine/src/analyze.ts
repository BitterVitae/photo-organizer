import type { AnalysisPhoto, EventDraft, PhotoClassifier } from '@photo-organizer/api';
import { ACTIVITY_LABELS, AIRPORT_PLACE, ANALYSIS as A, CATEGORIES, COMPANION_THEMES, EXHIBITION_PLACE, GROUND_HUB_PLACE, MOUNTAIN_PLACE, NOT_HUB_PLACE, THEME_RULES, type CategoryCode, type Theme, c, placesMatching, msg, stored } from '@photo-organizer/foundation';

type Where = 'located' | 'inferred' | 'ambiguous' | 'unlocated';
type Point = { lat: number; lon: number };
type P = AnalysisPhoto & { ms: number; day: number; at: (Point & { country: string | null }) | null; where: Where; suspect: boolean; /** 위치를 따온 사진 */ source?: P; /** 위치나 내용이 아니라 그날의 주된 활동을 따라 넣은 이유 */ joined?: string };
type Kind = 'HIKING' | 'EXHIBITION' | 'PERFORMANCE';
type Segment = { day: number; photos: P[]; center: Point | null; country: string | null; zone: 'home' | 'away' | 'abroad' | 'none' };
type Group = { kind: CategoryCode; photos: P[]; warnings: string[] };

const HOUR = 3_600_000, DAY = 24 * HOUR;
const REASONS: Record<Where, string> = {
  located: msg('촬영 위치와 시각이 맞음'), inferred: msg('위치가 없어 앞뒤 사진의 위치를 따름'), ambiguous: msg('앞뒤 사진의 장소가 달라 가까운 쪽을 따름'), unlocated: msg('위치를 알 수 없음'),
};

export function distanceKm(a: Point, b: Point): number {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const has = (p: AnalysisPhoto, set: readonly string[], min = 1) => p.labels.filter((l) => set.includes(l)).length >= min;
const center = (ps: P[]): Point | null => {
  const at = ps.flatMap((p) => p.at ?? []);
  return at.length ? { lat: at.reduce((s, x) => s + x.lat, 0) / at.length, lon: at.reduce((s, x) => s + x.lon, 0) / at.length } : null;
};
function top(values: (string | null | undefined)[]): string | null {
  const n = new Map<string, number>();
  for (const v of values) if (v) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
type Abroad = (country: string | null) => boolean;
/** 한국 사진이 있으면 한국이, 없으면 가장 여러 날 사진을 찍은 나라가 국내다. */
function abroadFrom(own: P[]): Abroad {
  const days = new Map<string, Set<number>>();
  for (const p of own) if (p.at?.country) days.set(p.at.country, (days.get(p.at.country) ?? new Set()).add(p.day));
  const korea: readonly string[] = A.domestic, home = korea.some((k) => days.has(k)) ? korea : [...days].sort((a, b) => b[1].size - a[1].size).slice(0, 1).map(([k]) => k);
  return (country) => country !== null && !home.includes(country);
}
const dateOf = (p: P) => p.local!.slice(0, 10);
const dayName = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

/** 사건을 정할 때 보는 대표 내용 하나. 사진에 붙이는 내용 전부는 contents.ts 가 정한다. */
function themeOf(p: AnalysisPhoto): Theme {
  return THEME_RULES.find((r) => has(p, r.labels, r.min))?.theme ?? 'OTHER';
}

/** 찍은 것과 아닌 것을 가르고, 잘못된 GPS 를 버리고, 빈 위치를 앞뒤 사진으로 채운다. */
function prepare(input: AnalysisPhoto[]): { captures: P[]; unknown: P[]; received: P[]; own: P[]; abroad: Abroad } {
  const captures: P[] = [], unknown: P[] = [], received: P[] = [], own: P[] = [];
  for (const photo of input) {
    const ms = photo.local ? Date.parse(photo.local + 'Z') : NaN;
    const at = photo.lat !== null && photo.lon !== null ? { lat: photo.lat, lon: photo.lon, country: photo.country } : null;
    const p: P = { ...photo, ms, day: Math.floor((ms - A.dayStartHour * HOUR) / DAY), at, where: at ? 'located' : 'unlocated', suspect: false };
    if (Number.isNaN(ms)) unknown.push(p);
    else if (p.isScreenshot) captures.push(p);
    else if (p.sourceApp && !(A.ownApps as readonly string[]).includes(p.sourceApp)) received.push(p);
    else own.push(p);
  }
  own.sort((a, b) => a.ms - b.ms);
  dropImpossible(own);
  fillCountry(own);
  const abroad = abroadFrom(own);
  infer(own, abroad);
  return { captures, unknown, received, own, abroad };
}
/** 직접 찍은 사진의 지역. 잘못된 GPS 는 쓰지 않고, 위치가 없으면 기본 규칙과 같은 사진을 따른다. */
export function locate(input: AnalysisPhoto[]): Map<string, { province: string | null; country: string; abroad: boolean }> {
  const { own, abroad } = prepare(input);
  return new Map(own.flatMap((p) => p.at?.country ? [[p.id, { province: (p.source ?? p).province, country: p.at.country, abroad: abroad(p.at.country) }] as const] : []));
}

/** 전체 사진을 사건으로 나눈다. 모든 사진은 정확히 한 사건에 들어간다. */
export function analyze(input: AnalysisPhoto[]): EventDraft[] {
  const { captures, unknown, received, own, abroad } = prepare(input);
  const home = homes(own, abroad), segments = segment(own, home, abroad);
  const groups: Group[] = [], rest = new Map<Segment, P[]>();
  const hikes: Group[] = [];
  for (const s of segments) {
    if (s.zone === 'abroad') { rest.set(s, s.photos); continue; }
    const taken = new Set<P>();
    for (const kind of ['EXHIBITION', 'PERFORMANCE', 'HIKING'] as const) {
      for (const photos of spans(s.photos.filter((p) => !taken.has(p)), kind)) {
        photos.forEach((p) => taken.add(p));
        (kind === 'HIKING' ? hikes : groups).push({ kind, photos, warnings: [] });
      }
    }
    rest.set(s, s.photos.filter((p) => !taken.has(p)));
  }
  const mergedHikes = merge(hikes, A.hikeLinkKm, 1), lastDay = Math.max(...own.map((p) => p.day));
  const daily: P[] = [];
  for (const s of segments) if (s.zone === 'home' || s.zone === 'none') daily.push(...rest.get(s)!);
  for (const trip of trips(segments)) {
    const photos = trip.flatMap((s) => rest.get(s)!), all = trip.reduce((n, s) => n + s.photos.length, 0);
    if (photos.length === 0) continue;
    if (trip[0]!.zone === 'abroad') { groups.push({ kind: 'TRAVEL_ABROAD', photos, warnings: edgeWarnings(trip) }); continue; }
    const days = new Set(trip.map((s) => s.day)), ids = new Set(trip.flatMap((s) => s.photos));
    const hikesHere = mergedHikes.filter((h) => h.photos.some((p) => ids.has(p)));
    // 산에 다녀온 날의 식사·이동 사진은 여행이 아니라 그 등산에 붙인다.
    if (hikesHere.length && (days.size === 1 || photos.length < all * A.tripOtherShare)) {
      for (const p of photos) nearest(hikesHere, p).photos.push(p);
      continue;
    }
    groups.push({ kind: 'TRAVEL_DOMESTIC', photos, warnings: days.size > 1 || sureDayTrip(photos, lastDay) ? edgeWarnings(trip) : [dayTripWarning()] });
  }
  groups.push(...mergedHikes.map((h) => ({ ...h, photos: h.photos.sort((a, b) => a.ms - b.ms) })));
  const found = merge(groups.filter(indoor), A.placeKm, 0).concat(groups.filter((g) => !indoor(g)));
  const { events, left } = settle(...joinHubs(found, daily));

  // 받은 사진은 위치와 시각이 모두 맞거나, 일행이 같은 날 보낸 비슷한 사진일 때만 사건에 넣는다. 사건을 만드는 근거로는 쓰지 않는다.
  const mains = new Map([...new Set(received.map((p) => p.day))].map((d) => [d, mainOf(events, d)]));
  const loose = received.filter((p) => {
    const main = mains.get(p.day);
    if (main && fromCompanion(p, main)) { p.joined = stored`같은 날 일행이 보낸 비슷한 사진`; main.group.photos.push(p); return false; }
    if (!p.at) return true;
    const match = events.find((e) => e.photos.some((o) => o.where === 'located' && Math.abs(o.ms - p.ms) <= A.inferHours * HOUR && distanceKm(o.at!, p.at!) <= A.placeKm));
    match?.photos.push(p);
    return !match;
  });
  return [
    ...events.map((e) => describe(e)),
    ...monthly('DAILY', left), ...monthly('CAPTURE', captures, stored`화면 캡처`), ...monthly('RECEIVED', loose, stored`다른 사람이 보냈거나 앱에서 저장한 사진`),
    ...(unknown.length ? [draft('UNKNOWN', c`날짜를 알 수 없는 사진`, unknown, 0, [], [stored`촬영 날짜를 확인할 수 없습니다.`], stored`촬영 날짜를 알 수 없음`)] : []),
  ];
}

const dayTripWarning = () => stored`하루만 다녀온 곳이라 여행인지 확인이 필요합니다.`;
/**
 * 하루만 다녀온 곳은 볼일일 수 있어 확인을 받는다. 그곳에서 직접 찍은 위치 있는 사진이 dayTripSure 장은 되어야 여행이 분명하다.
 * 그 뒤로 찍은 사진이 아직 없으면 여행이 끝났는지 모른다. 먼저 확정하면 다음 날 사진이 다른 사건으로 쪼개진다.
 */
const sureDayTrip = (photos: P[], lastDay: number) => photos[0]!.day < lastDay && photos.filter((p) => p.where === 'located').length >= A.dayTripSure;
type Hub = (typeof A.hubs)[keyof typeof A.hubs];
const HUB_REASON = msg('여행 전후의 공항·역·터미널 사진이라 그 여행에 넣음');
/**
 * 출발·도착 지점 예외: 공항·역·터미널은 생활권이거나 하루 전후라서 타지 일정에서 떨어져 나가므로, 가장 가까운 일정에 먼저 붙인다.
 * 여행이 없으면(마중 등) 그대로 둔다. 귀가한 뒤 집에서 찍은 사진은 일상으로 남는다.
 */
function joinHubs(found: Group[], daily: P[]): [Group[], P[]] {
  const hubOf = (p: P) => has(p, ACTIVITY_LABELS.airport) || placesMatching(p, AIRPORT_PLACE, NOT_HUB_PLACE).length ? A.hubs.airport
    : (has(p, ACTIVITY_LABELS.station) && !has(p, ACTIVITY_LABELS.subway)) || placesMatching(p, GROUND_HUB_PLACE, NOT_HUB_PLACE).length ? A.hubs.ground : undefined;
  // 추정한 위치는 옆 사진의 좌표를 베낀 것이라 함께 찍었다는 근거가 되지 못한다.
  const together = (at: P, hub: Hub, p: P) => at.where === 'located' && p.where === 'located' && Math.abs(at.ms - p.ms) <= hub.stayHours * HOUR && distanceKm(at.at!, p.at!) <= hub.nearKm;
  // 공항이 생활권에서 멀거나 다른 나라의 경유지면 그 사진만으로 여행처럼 묶여 있다. 다른 곳에서 찍은 사진이 있으면 진짜 여행이다.
  const stray = new Set(found.filter((g) => g.kind.startsWith('TRAVEL') && g.photos.every((p) => hubOf(p) || (g.kind === 'TRAVEL_ABROAD' && p.source && hubOf(p.source)) || g.photos.some((o) => { const hub = hubOf(o); return hub && together(o, hub, p); }))));
  const oneDay = (g: Group) => g.photos.every((p) => p.day === g.photos[0]!.day);
  const spans = found.filter((g) => !stray.has(g) && (g.kind === 'TRAVEL_ABROAD' || (g.kind === 'TRAVEL_DOMESTIC' && (!oneDay(g) || g.photos.length >= A.dayTripMin))))
    .map((g) => {
      // 여행 중의 등산·전시는 따로 떼어 냈으므로, 여행의 시작과 끝을 잴 때는 다시 넣고 본다.
      const days = g.photos.map((p) => p.day), first = Math.min(...days), last = Math.max(...days);
      const during = found.filter((o) => o.kind === 'HIKING' || indoor(o)).flatMap((o) => o.photos)
        .filter((p) => p.day >= first && p.day <= last && p.at && g.photos.some((o) => o.at && distanceKm(o.at, p.at!) < A.awayKm));
      const ms = [...g.photos, ...during].map((p) => p.ms);
      return { group: g, from: Math.min(...ms), to: Math.max(...ms) };
    });
  /** 여행이 끝난 뒤 이미 생활권에서 찍은 사진이 있으면 집에 돌아온 것이라, 그 뒤의 공항은 마중 같은 다른 일이다. */
  const cameHome = (to: number, p: P, hub: Hub) => daily.some((o) => o.where === 'located' && o.ms > to && o.ms < p.ms && !hubOf(o) && !together(p, hub, o));
  // 시차 때문에 출국 공항의 현지 시각이 도착지 첫 사진보다 늦을 수 있어, 여행 기간 안이면 간격을 0 으로 본다.
  // 다른 나라의 공항은 국내여행의 출발·도착 지점이 아니다.
  const layover = new Set([...stray].filter((g) => g.kind === 'TRAVEL_ABROAD').flatMap((g) => g.photos));
  const tripOf = (p: P, hub: Hub) => spans.filter((s) => (!layover.has(p) || s.group.kind === 'TRAVEL_ABROAD') && p.ms >= s.from - hub.beforeHours * HOUR && p.ms <= s.to + hub.afterHours * HOUR && !cameHome(s.to, p, hub))
    .map((s) => ({ group: s.group, gap: Math.max(s.from - p.ms, p.ms - s.to, 0) })).sort((a, b) => a.gap - b.gap)[0]?.group;
  const pool = [...daily, ...[...stray].flatMap((g) => g.photos)];
  const anchors = pool.flatMap((p) => { const hub = hubOf(p), trip = hub && tripOf(p, hub); return trip ? [{ p, hub, trip }] : []; });
  const taken = new Set<P>();
  for (const p of pool) {
    const hit = anchors.find((a) => a.p === p) ?? anchors.find((a) => together(a.p, a.hub, p) || (layover.has(p) && a.p === p.source));
    if (hit) { p.joined = HUB_REASON; hit.trip.photos.push(p); taken.add(p); }
  }
  for (const s of spans) s.group.photos.sort((a, b) => a.ms - b.ms);
  const keep = (p: P) => !taken.has(p);
  // 이어진 여행이 없는 공항 사진(마중 등)은 많이 찍었어도 여행인지 확인을 받는다.
  const unsure = (g: Group) => (g.kind === 'TRAVEL_DOMESTIC' && !g.warnings.length ? [dayTripWarning()] : g.warnings);
  return [found.map((g) => (stray.has(g) ? { ...g, photos: g.photos.filter(keep), warnings: unsure(g) } : g)).filter((g) => g.photos.length), daily.filter(keep)];
}

type Main = { group: Group; /** 그날 그 사건의 사진 */ photos: P[] };
const indoor = (g: Group) => g.kind === 'EXHIBITION' || g.kind === 'PERFORMANCE';
const onDay = (g: Group, day: number): Main => ({ group: g, photos: g.photos.filter((p) => p.day === day && !p.joined) });
const gapTo = (m: Main, p: P) => Math.min(...m.photos.map((o) => Math.abs(o.ms - p.ms)));
/** 그날 사진이 가장 많은 사건 */
const mainOf = (events: Group[], day: number): Main | null =>
  events.map((g) => onDay(g, day)).filter((m) => m.photos.length).sort((a, b) => b.photos.length - a.photos.length)[0] ?? null;
const isFar = (m: Main, p: P) => { const c = center(m.photos); return Boolean(p.at && c && distanceKm(p.at, c) >= A.awayKm); };

/**
 * 하루 사진 전체로 주된 활동을 먼저 정하고, 일상으로 남은 사진을 시간 순서로 그 활동에 붙인다.
 * 여행에서 돌아온 뒤나 여행 중에 생활권에서 찍은 사진은 그대로 일상이다.
 */
function settle(found: Group[], daily: P[]): { events: Group[]; left: P[] } {
  const left = [...daily];
  const trips = found.filter((g) => g.kind === 'TRAVEL_ABROAD');
  let events = found.filter((g) => {
    if (g.kind !== 'TRAVEL_DOMESTIC' || g.photos[0]!.day !== g.photos.at(-1)!.day) return true;
    const [first, last] = [g.photos[0]!, g.photos.at(-1)!];
    const around = trips.find((t) => { const m = onDay(t, first.day).photos; return m.some((p) => p.ms < first.ms) && m.some((p) => p.ms > last.ms); });
    if (around) { for (const p of g.photos) { p.joined = stored`해외여행 중간에 찍혀 그 여행을 따름`; around.photos.push(p); } return false; }
    if (g.photos.length < A.dayTripMin) { left.push(...g.photos); return false; }
    return true;
  });
  const byDay = Map.groupBy(left, (p) => p.day);
  // 그날 대부분이 다른 내용이면, 미술관 라벨이 붙은 몇 장만으로 전시를 만들지 않는다.
  events = events.filter((g) => {
    if (!indoor(g)) return true;
    const rest = byDay.get(g.photos[0]!.day) ?? [], all = [...g.photos, ...rest];
    if (all.filter(ROLE[g.kind]!).length >= all.length * A.day.weakShare) return true;
    byDay.set(g.photos[0]!.day, all);
    return false;
  });
  const out: P[] = [];
  for (const [day, rest] of byDay) {
    rest.sort((a, b) => a.ms - b.ms);
    const mains = events.map((g) => onDay(g, day)).filter((m) => m.photos.length), main = mainOf(events, day);
    if (!main) {
      const art = rest.filter(ROLE.EXHIBITION!).length / rest.length, museum = rest.some(signal(rest, 'EXHIBITION'));
      if (rest.length >= A.day.minPhotos && art >= (museum ? A.day.weakShare : A.day.dominantShare))
        events.push({ kind: 'EXHIBITION', photos: rest, warnings: museum ? [] : [stored`미술관 표시는 없지만 작품 사진이 많아 전시로 보았습니다.`] });
      else out.push(...rest);
      continue;
    }
    const role = ROLE[main.group.kind], like = role ? rest.filter(role).length : 0;
    const dominant = main.photos.length + like >= (rest.length + mains.reduce((n, m) => n + m.photos.length, 0)) * A.day.dominantShare;
    for (const p of rest) {
      const near = mains.reduce((a, b) => (gapTo(b, p) < gapTo(a, p) ? b : a)), close = gapTo(near, p) <= A.day.joinHours * HOUR, to = close ? near : main;
      const trip = to.group.kind.startsWith('TRAVEL'), leaving = p.ms < to.photos[0]!.ms && to.group.photos.every((o) => o.joined || o.day >= day);
      const back = trip && !leaving && (isFar(to, p) || (!p.at && !close && to.group.photos.every((o) => o.ms < p.ms || o.joined)));
      if (!back && (close || dominant)) { p.joined = stored`같은 날의 주된 활동을 따름`; to.group.photos.push(p); } else out.push(p);
    }
  }
  return { events, left: out };
}

/** 일행이 보낸 사진: 메신저로 받았고, 활동 시간대에 온 비슷한 사진이거나 그날 안에 온 같은 활동의 사진 */
function fromCompanion(p: P, main: Main): boolean {
  if (!(A.messengerApps as readonly string[]).includes(p.sourceApp ?? '') || isFar(main, p)) return false;
  const same = ROLE[main.group.kind]?.(p) ?? false;
  return same || (gapTo(main, p) <= A.day.joinHours * HOUR && COMPANION_THEMES.includes(themeOf(p)));
}

/** 앞뒤 사진 모두와 비행기보다 빠르게 떨어져 있으면 GPS 가 틀린 것이다. */
function dropImpossible(own: P[]): void {
  const located = own.filter((p) => p.at);
  const jump = (a: P, b: P) => { const km = distanceKm(a.at!, b.at!); return km > A.suspectKm && km / Math.max((b.ms - a.ms) / HOUR, 1 / 60) > A.maxSpeedKmh; };
  const bad = located.filter((p, i) => i > 0 && i < located.length - 1 && jump(located[i - 1]!, p) && jump(p, located[i + 1]!) && !jump(located[i - 1]!, located[i + 1]!));
  for (const p of bad) { p.at = null; p.where = 'unlocated'; p.suspect = true; }
}
function fillCountry(own: P[]): void {
  const known = own.filter((p) => p.at?.country);
  for (const p of own) if (p.at && !p.at.country) p.at.country = known.find((k) => distanceKm(k.at!, p.at!) <= A.splitKm)?.at!.country ?? null;
}
function infer(own: P[], abroad: Abroad): void {
  let before: P | null = null;
  const prev = own.map((p) => { const b = before; if (p.where === 'located') before = p; return b; });
  let after: P | null = null;
  for (let i = own.length - 1; i >= 0; i--) {
    const p = own[i]!;
    if (p.where === 'located') { after = p; continue; }
    const b = prev[i]!, near = [b, after].filter((x): x is P => x !== null).sort((x, y) => Math.abs(x.ms - p.ms) - Math.abs(y.ms - p.ms));
    const first = near[0], gap = first ? Math.abs(first.ms - p.ms) : Infinity;
    const agree = b && after && distanceKm(b.at!, after.at!) < A.splitKm;
    const sameAbroad = b && after && abroad(b.at!.country) && b.at!.country === after.at!.country;
    if (gap > (sameAbroad ? A.inferAbroadHours : A.inferHours) * HOUR) continue;
    const other = near[1], rival = other && Math.abs(other.ms - p.ms) <= A.inferHours * HOUR;
    p.at = { ...first!.at! }; p.source = first!;
    p.where = agree || sameAbroad || !rival ? 'inferred' : 'ambiguous';
  }
}

/** 해마다 가장 여러 날 사진을 찍은 구역을 생활권으로 본다. */
function homes(own: P[], abroad: Abroad): (p: P) => Point | null {
  const cells = new Map<string, { days: Set<number>; photos: P[] }>();
  const add = (key: string, p: P) => { const c = cells.get(key) ?? { days: new Set(), photos: [] }; c.days.add(p.day); c.photos.push(p); cells.set(key, c); };
  const years = new Set<string>();
  for (const p of own) {
    if (p.where !== 'located' || abroad(p.at!.country)) continue;
    const cell = `${Math.round(p.at!.lat / A.homeCellDegrees)},${Math.round(p.at!.lon / A.homeCellDegrees)}`, year = dateOf(p).slice(0, 4);
    years.add(year); add(`${year}|${cell}`, p); add(`|${cell}`, p);
  }
  const best = (year: string) => center([...cells].filter(([k]) => k.startsWith(`${year}|`)).sort((a, b) => b[1].days.size - a[1].days.size)[0]?.[1].photos ?? []);
  const all = best(''), byYear = new Map([...years].map((y) => [y, best(y)]));
  return (p) => byYear.get(dateOf(p).slice(0, 4)) ?? all;
}

/** 같은 날 사진을 시간순으로 보며 장소가 바뀌는 곳에서 나눈다. */
function segment(own: P[], home: (p: P) => Point | null, abroad: Abroad): Segment[] {
  const out: Segment[] = [];
  let last: P | null = null;
  for (const p of own) {
    const s = out.at(-1);
    const moved = s && last && (Boolean(last.at) !== Boolean(p.at) || (last.at && p.at && (distanceKm(last.at, p.at) >= A.splitKm || last.at.country !== p.at.country)));
    if (!s || s.day !== p.day || moved) out.push({ day: p.day, photos: [p], center: null, country: null, zone: 'none' });
    else s.photos.push(p);
    last = p;
  }
  for (const s of out) {
    s.center = center(s.photos); s.country = s.photos[0]!.at?.country ?? null;
    const h = home(s.photos[0]!);
    s.zone = !s.center ? 'none' : abroad(s.country) ? 'abroad' : h && distanceKm(h, s.center) >= A.awayKm ? 'away' : 'home';
  }
  return out;
}

/** 활동 신호가 모여 있는 시간대를 찾아 그 사이의 사진까지 함께 묶는다. */
function spans(photos: P[], kind: Kind): P[][] {
  const rule = A.activity[kind], signalled = photos.filter(signal(photos, kind)), clusters: P[][] = [];
  for (const p of signalled) {
    const c = clusters.at(-1);
    if (c && p.ms - c.at(-1)!.ms <= A.clusterGapMinutes * 60_000) c.push(p); else clusters.push([p]);
  }
  const taken = new Set<P>(), out: P[][] = [];
  for (const c of clusters) {
    if (c.length < rule.min) continue;
    const margin = rule.marginMinutes * 60_000, inside = photos.filter((p) => !taken.has(p) && p.ms >= c[0]!.ms - margin && p.ms <= c.at(-1)!.ms + margin);
    const chosen = c.length >= inside.length * rule.share ? inside : c.filter((p) => !taken.has(p));
    chosen.forEach((p) => taken.add(p));
    out.push(chosen);
  }
  return out;
}
function signal(photos: P[], kind: Kind): (p: P) => boolean {
  if (kind === 'PERFORMANCE') return (p) => has(p, ACTIVITY_LABELS.performance);
  if (kind === 'EXHIBITION') return (p) => has(p, ACTIVITY_LABELS.exhibition) || placesMatching(p, EXHIBITION_PLACE).length > 0;
  const alt = photos.flatMap((p) => p.altitude ?? []), low = Math.min(...alt), high = Math.max(...alt);
  const climbed = alt.length >= A.climbMinPhotos && (high - low >= A.climbRangeMeters || high >= A.climbTopMeters);
  // 정상석·꽃·사람처럼 산 라벨이 없는 사진도 높이 올라가 찍었으면 등산이다.
  const mountain = (p: P) => has(p, ACTIVITY_LABELS.mountain) && has(p, ACTIVITY_LABELS.hikingScene, 3);
  return (p) => has(p, ACTIVITY_LABELS.hiking) || mountain(p) || (climbed && p.altitude !== null && p.altitude >= Math.min(low + A.climbStartMeters, A.climbTopMeters));
}

/** 생활권 밖 구간을 날짜를 넘어 잇는다. 하루 종일 생활권에 있었다면 여행이 끝난 것이다. */
function trips(segments: Segment[]): Segment[][] {
  const zones = new Map<number, Set<Segment['zone']>>();
  for (const s of segments) zones.set(s.day, (zones.get(s.day) ?? new Set()).add(s.zone));
  const homeOnly = (day: number) => { const z = zones.get(day); return z !== undefined && z.has('home') && !z.has('away') && !z.has('abroad'); };
  const out: Segment[][] = [];
  for (const s of segments) {
    if (s.zone !== 'away' && s.zone !== 'abroad') continue;
    const trip = out.findLast((t) => {
      const l = t.at(-1)!;
      if (l.zone !== s.zone || s.day - l.day > (s.zone === 'abroad' ? A.abroadGapDays : A.tripGapDays)) return false;
      for (let d = l.day + 1; d < s.day; d++) if (homeOnly(d)) return false;
      return s.zone === 'abroad' ? l.country === s.country : distanceKm(l.center!, s.center!) <= A.tripLinkKm;
    });
    if (trip) trip.push(s); else out.push([s]);
  }
  return out;
}
function edgeWarnings(trip: Segment[]): string[] {
  const edge = [...trip[0]!.photos.slice(0, 1), ...trip.at(-1)!.photos.slice(-1)];
  return edge.some((p) => p.where !== 'located') ? [stored`시작이나 끝 사진에 위치가 없어 여행 날짜가 정확하지 않을 수 있습니다.`] : [];
}
function merge(groups: Group[], km: number, gapDays: number): Group[] {
  const out: Group[] = [];
  for (const g of groups.sort((a, b) => a.photos[0]!.ms - b.photos[0]!.ms)) {
    const c = center(g.photos);
    const same = out.findLast((o) => { const oc = center(o.photos); return o.kind === g.kind && g.photos[0]!.day - o.photos.at(-1)!.day <= gapDays && (!c || !oc || distanceKm(c, oc) <= km); });
    if (same) same.photos.push(...g.photos); else out.push({ ...g, photos: [...g.photos] });
  }
  return out;
}
const nearest = (groups: Group[], p: P) => groups.reduce((best, g) => {
  const d = (x: Group) => Math.min(...x.photos.map((o) => Math.abs(o.ms - p.ms)));
  return d(g) < d(best) ? g : best;
});

const ROLE: Partial<Record<CategoryCode, (p: P) => boolean>> = {
  HIKING: (p) => has(p, ACTIVITY_LABELS.hikingScene) || (p.altitude ?? 0) >= A.climbTopMeters,
  EXHIBITION: (p) => has(p, ACTIVITY_LABELS.exhibition) || placesMatching(p, EXHIBITION_PLACE).length > 0 || themeOf(p) === 'ART',
  PERFORMANCE: (p) => has(p, ACTIVITY_LABELS.performance),
};

/** 사건 이름. {0} 은 장소다. */
const TITLES: Partial<Record<CategoryCode, string>> = {
  TRAVEL_ABROAD: msg('{0} 여행'), TRAVEL_DOMESTIC: msg('{0} 여행'), HIKING: msg('{0} 등산'), EXHIBITION: msg('{0} 전시'), PERFORMANCE: msg('{0} 공연'),
};

function describe({ kind, photos, warnings }: Group): EventDraft {
  photos.sort((a, b) => a.ms - b.ms);
  const days = [...new Set(photos.map((p) => p.day))].sort((a, b) => a - b), core = photos.filter((p) => !p.joined), located = core.filter((p) => p.where === 'located');
  const gaps = photos.slice(1).filter((p, i) => p.day === photos[i]!.day), steady = gaps.filter((p) => p.ms - photos[photos.indexOf(p) - 1]!.ms <= A.timeGapHours * HOUR);
  const mid = center(located), role = ROLE[kind], labelled = core.filter((p) => p.labels.length);
  const radius = kind === 'HIKING' ? A.hikeLinkKm : kind === 'TRAVEL_DOMESTIC' ? A.tripLinkKm : A.splitKm;
  const share = (n: number, of: number) => (of ? n / of : null);
  const scores: Record<keyof typeof A.weights, number | null> = {
    time: share(steady.length, gaps.length),
    gps: kind === 'TRAVEL_ABROAD' ? share(located.length, located.length) : mid && share(located.filter((p) => distanceKm(p.at!, mid) <= radius).length, located.length),
    day: 1 - photos.filter((p) => p.where === 'ambiguous' || p.suspect).length / photos.length,
    image: role ? share(labelled.filter(role).length, labelled.length) : null,
    link: days.length > 1 ? days.length / (days.at(-1)! - days[0]! + 1) : null,
  };
  const used = (Object.keys(A.weights) as (keyof typeof A.weights)[]).filter((k) => scores[k] !== null);
  let confidence = used.reduce((s, k) => s + scores[k]! * A.weights[k], 0) / used.reduce((s, k) => s + A.weights[k], 0);
  const notes = [...warnings], missing = core.length - located.length, hub = photos.filter((p) => p.joined === HUB_REASON).length, joined = photos.length - core.length - hub, suspect = photos.filter((p) => p.suspect).length;
  if (suspect) notes.push(stored`GPS 가 잘못된 것으로 보이는 사진이 ${suspect}장 있습니다.`);
  if (!located.length) notes.push(stored`위치가 있는 사진이 없습니다.`);
  if (notes.length) confidence = Math.min(confidence, A.uncertainCap);

  const country = top(located.map((p) => p.at!.country)), province = top(located.map((p) => p.province));
  const named = (rule: typeof MOUNTAIN_PLACE) => top(core.flatMap((p) => placesMatching(p, rule)));
  const area = province ?? country;
  const place = kind === 'HIKING' ? named(MOUNTAIN_PLACE) ?? area : kind === 'EXHIBITION' ? named(EXHIBITION_PLACE) ?? area
    : kind === 'TRAVEL_ABROAD' ? country : area;
  const evidence = [
    stored`${days.length}일 동안 ${photos.length}장`,
    ...(located.length ? [stored`위치가 있는 사진 ${located.length}장${country ? ` (${[country, province].filter(Boolean).join(' ')})` : ''}`] : []),
    ...(missing ? [stored`위치가 없어 앞뒤 사진으로 판단한 사진 ${missing}장`] : []),
    ...(hub ? [stored`여행 전후 공항·역·터미널에서 찍은 사진 ${hub}장`] : []),
    ...(joined ? [stored`같은 날의 활동이라 함께 넣은 사진 ${joined}장`] : []),
    ...(role && scores.image !== null ? [stored`${CATEGORIES[kind]} 장면으로 인식된 사진 ${Math.round(scores.image * 100)}%`] : []),
  ];
  return draft(kind, place ? c(TITLES[kind] ?? '{0}', place) : c(kind.startsWith('TRAVEL') ? msg('여행') : CATEGORIES[kind]), photos, confidence, evidence, notes, null, place);
}

function monthly(category: CategoryCode, photos: P[], reason: string | null = null): EventDraft[] {
  return Object.entries(Object.groupBy(photos, (p) => dateOf(p).slice(0, 7))).map(([month, ps]) => {
    const list = ps!.sort((a, b) => a.ms - b.ms), scores = list.map((p) => (reason ? A.assign.located : A.assign[p.where]));
    return draft(category, c`${Number(month.slice(0, 4))}년 ${Number(month.slice(5))}월 ${c(CATEGORIES[category])}`, list, scores.reduce((a, b) => a + b, 0) / list.length,
      [stored`${new Set(list.map((p) => p.day)).size}일 동안 ${list.length}장`], [], reason);
  });
}
function draft(category: CategoryCode, title: string, photos: P[], confidence: number, evidence: string[], warnings: string[], reason: string | null, place: string | null = null): EventDraft {
  const dates = photos.filter((p) => p.local).map((p) => dayName(p.day)).sort();
  return { category, title, place, startDate: dates[0] ?? null, endDate: dates.at(-1) ?? null, confidence: Math.round(confidence * 100) / 100, evidence, warnings,
    photos: photos.map((p) => ({ photoId: p.id, confidence: !p.local ? 0 : p.joined ? A.assign.inferred : A.assign[p.where], reason: p.suspect ? stored`GPS 가 잘못된 것으로 보여 앞뒤 사진을 따름` : p.joined ?? reason ?? REASONS[p.where] })) };
}

/** 기본 분류 전략(결정 0004): 사진 앱의 위치와 라벨을 규칙으로 판단한다. */
export const ruleClassifier: PhotoClassifier = { version: A.version, group: analyze };
