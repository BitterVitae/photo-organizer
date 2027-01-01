import { contentsOf, type Seen } from './contents.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeWhen, type Condition, type RuleStep, type Step, type When } from '@photo-organizer/api';
import type { AnalysisPhoto, PhotoClassifier } from '@photo-organizer/api';
import { ruleClassifier } from './analyze.ts';
import { abroadOnly, customClassifier, busyDays, byDay, byMonth, byRegion, bySession, joinedTrips, tripsOnly, workTrips } from './groupings.ts';

type Spot = Pick<AnalysisPhoto, 'lat' | 'lon' | 'country' | 'province' | 'places'>;
const SEOUL: Spot = { lat: 37.56, lon: 126.98, country: '대한민국', province: '서울특별시', places: ['중구'] };
const BUSAN: Spot = { lat: 35.16, lon: 129.16, country: '대한민국', province: '부산광역시', places: ['해운대구'] };
const JEJU: Spot = { lat: 33.45, lon: 126.56, country: '대한민국', province: '제주특별자치도', places: ['제주시'] };
const TOKYO: Spot = { lat: 35.68, lon: 139.76, country: '일본', province: '도쿄도', places: ['시부야구'] };
let n = 0;
const seen = (p: Seen): AnalysisPhoto => ({ ...p, contents: contentsOf([p]).get(p.id)! });
const day = (date: string, spot: Spot, hours = [9, 11, 13, 15, 17], more: Partial<AnalysisPhoto> = {}): AnalysisPhoto[] =>
  hours.map((h) => seen({ id: `P${n++}`, local: `${date}T${String(h).padStart(2, '0')}:00:00`, altitude: null, labels: [], isScreenshot: false, sourceApp: null, ...spot, ...more }));
const d = (i: number) => String(i).padStart(2, '0');
const life = Array.from({ length: 20 }, (_, i) => day(`2026-03-${d(i + 1)}`, SEOUL, [12])).flat();
const capture = day('2026-03-02', SEOUL, [10], { isScreenshot: true });
// 2026-01-06 은 화요일, 01-10 은 토요일이다.
const busan = [6, 7, 8].flatMap((i) => day(`2026-01-${d(i)}`, BUSAN)), jeju = [10, 11].flatMap((i) => day(`2026-01-${d(i)}`, JEJU)), tokyo = [1, 2, 3, 4].flatMap((i) => day(`2026-02-${d(i)}`, TOKYO));
const busy = day('2026-03-25', SEOUL, Array.from({ length: 20 }, (_, i) => i + 4)), all = [...life, ...capture, ...busan, ...jeju, ...tokyo, ...busy];
const shape = (s: PhotoClassifier, photos = all) => {
  const events = s.group(photos), ids = events.flatMap((e) => e.photos.map((p) => p.photoId));
  assert.deepEqual([ids.length, new Set(ids).size], [photos.length, photos.length], '모든 사진이 정확히 한 사건에 든다');
  return events.map((e) => [e.category, e.title, e.photos.length] as const).sort((a, b) => (a.join() < b.join() ? -1 : 1));
};
const CAPTURE = ['CAPTURE', '2026년 3월 캡처', 1], MARCH = ['DAILY', '2026년 3월 일상', 40];
const B = ['TRAVEL_DOMESTIC', '부산광역시 여행', 15], J = ['TRAVEL_DOMESTIC', '제주특별자치도 여행', 10], T = ['TRAVEL_ABROAD', '일본 여행', 20];

test('여행만, 해외여행만, 월별로 모은다', () => {
  assert.deepEqual(shape(tripsOnly), [CAPTURE, MARCH, T, B, J]);
  assert.deepEqual(shape(abroadOnly), [CAPTURE, ['DAILY', '2026년 1월 일상', 25], MARCH, T]);
  assert.deepEqual(shape(byMonth), [CAPTURE, ['DAILY', '2026년 1월 일상', 25], ['DAILY', '2026년 2월 일상', 20], MARCH]);
});
const custom = (...steps: Step[]) => customClassifier('x', { steps });
test('단계 하나는 같은 뜻의 기본 방식과 결과가 같고, 여러 개는 놓은 순서대로 이어진다', () => {
  const trips: Step = { use: 'keep', keep: ['TRAVEL_ABROAD', 'TRAVEL_DOMESTIC'] }, join: Step = { use: 'join', days: 3 }, busy20: Step = { use: 'busy', photos: 20 }, byDate: Step = { use: 'split', day: true, hours: 0 }, by3: Step = { use: 'split', day: false, hours: 3 };
  for (const [steps, built] of [[[], ruleClassifier], [[trips], tripsOnly], [[{ use: 'keep', keep: [] }], byMonth], [[join], joinedTrips], [[busy20], busyDays], [[{ use: 'work' }], workTrips], [[{ use: 'region' }], byRegion], [[byDate], byDay], [[by3], bySession]] as [Step[], PhotoClassifier][])
    assert.deepEqual(shape(custom(...steps)), shape(built), JSON.stringify(steps));
  assert.deepEqual(shape(custom({ use: 'keep', keep: ['TRAVEL_DOMESTIC'] }, join, busy20)).filter(([c]) => c !== 'DAILY'), [CAPTURE, ['OUTING', '중구', 20], ['TRAVEL_DOMESTIC', '부산광역시·제주특별자치도 여행', 25]]);
  assert.notDeepEqual(shape(custom({ use: 'work' }, join)), shape(custom(join, { use: 'work' })), '순서가 다르면 결과도 다르다');
  const night = [...life, ...day('2026-03-28', SEOUL, [9, 10, 23]), ...day('2026-03-29', SEOUL, [4])], both = shape(custom({ use: 'split', day: true, hours: 6 }), night);
  assert.equal(both.length, 20 + 3, '함께 켜면 둘 중 하나만 끊겨도 나뉜다');
  assert.equal(shape(custom(byDate, { use: 'split', day: false, hours: 6 }), night).length, both.length, '나눈 것을 다음 단계가 다시 합치지 않는다');
});
test('규칙은 괄호대로 그리고·또는·아님을 따지고, 먼저 놓은 단계가 이긴다', () => {
  const all = (...items: When['items']): When => ({ on: 'group', not: false, join: 'and', items }), any = (...items: When['items']): When => ({ ...all(...items), join: 'or' });
  const rule = (title: string, when: When, more: Partial<RuleStep> = {}): RuleStep => ({ use: 'rule', title, category: 'USER_x', span: 'visit', perDay: 1, when, ...more });
  const by = (...steps: Step[]) => shape(custom(...steps)).filter(([c]) => c === 'USER_x').map(([, title, n]) => [title, n]);
  const at = (text: string): Condition => ({ on: 'place', not: false, text }), on = (date: string): Condition => ({ on: 'dates', not: false, from: date, to: date });
  const B7 = on('2026-01-07'), busanPlace = at('부산'), jejuPlace = at('제주');
  assert.deepEqual(by(rule('부산', all(busanPlace))), [['부산', 15]]);
  assert.deepEqual(by(rule('부산 하루', all(busanPlace, B7))), [['부산 하루', 5]]);
  assert.deepEqual(by(rule('그날 말고', all(busanPlace, { ...B7, not: true }))), [['그날 말고', 5], ['그날 말고', 5]], '날이 끊기면 사건도 나뉜다');
  // 괄호 위치만 다르다: (제주 또는 부산) 그리고 7일 / 제주 또는 (부산 그리고 7일)
  assert.deepEqual([by(rule('가', all(any(jejuPlace, busanPlace), B7))), by(rule('나', any(jejuPlace, all(busanPlace, B7))))], [[['가', 5]], [['나', 10], ['나', 5]]]);
  assert.deepEqual(by(rule('다', all(at('특별자치도'), { ...any(busanPlace, on('2026-01-10')), not: true }))), [['다', 5]], '괄호 전체를 뒤집는다');
  assert.equal(describeWhen(all(busanPlace, any({ ...jejuPlace, not: true }, B7))), "장소에 '부산' 그리고 (장소에 '제주' 아님 또는 2026-01-07 ~ 2026-01-07)");
  assert.deepEqual(by(rule('먼저', all(B7)), rule('나중', all(busanPlace), { span: 'day' })), [['나중', 5], ['나중', 5], ['먼저', 5]]);
  assert.deepEqual(by(rule('지킴', all(busanPlace)), { use: 'split', day: true, hours: 0 }), [['지킴', 15]], '규칙으로 뺀 사건은 뒤 단계가 나누지 않는다');
  const isTripResult: Condition = { on: 'category', not: false, is: 'TRAVEL_DOMESTIC' }, none: Step = { use: 'keep', keep: [] };
  assert.deepEqual([by(rule('여행', all(isTripResult)), none).length, by(none, rule('여행', all(isTripResult))).length], [2, 0], '앞 단계의 결과를 본다');
  assert.deepEqual(by(rule('많은 날', all({ on: 'category', not: false, is: 'DAILY' }), { span: 'month', perDay: 20 })), [['2026년 3월 많은 날', 20]]);
  assert.deepEqual(by(rule('캡처', all({ on: 'category', not: false, is: 'CAPTURE' }))), [['캡처', 1]]);
  const many = Array.from({ length: 200 }, (_, i): Condition => ({ on: 'scene', not: true, text: `없는 장면 ${i}` }));
  assert.deepEqual(by(...Array.from({ length: 60 }, (_, i) => rule(`빈 ${i}`, all({ on: 'scene', not: false, text: `없음 ${i}` }))), rule('조건 많이', all(busanPlace, ...many))), [['조건 많이', 15]]);
  const hours = (from: number, to: number) => by(rule('시각', all(B7, { on: 'hours', not: false, from, to }))).reduce((n, [, x]) => n + Number(x), 0);
  assert.equal(hours(6, 12) + hours(12, 6), 5, '자정을 넘기는 시각은 나머지 시간이다');
});
test('단계를 어떤 순서로 놓아도 앞 단계의 뜻을 지킨다', () => {
  const byDate: Step = { use: 'split', day: true, hours: 0 }, region: Step = { use: 'region' }, work: Step = { use: 'work' }, busy20: Step = { use: 'busy', photos: 20 };
  const pick = (title: string, items: When['items'], more: Partial<RuleStep> = {}): RuleStep => ({ use: 'rule', title, category: 'USER_x', span: 'visit', perDay: 1, when: { on: 'group', not: false, join: 'and', items }, ...more });
  const has = (list: ReturnType<typeof shape>, category: string) => list.filter(([c]) => c === category).map(([, title, n]) => [title, n]);
  const seoul = shape(custom(pick('서울', [{ on: 'place', not: false, text: '서울' }], { span: 'month' }), region));
  assert.deepEqual([has(seoul, 'TRAVEL_DOMESTIC'), has(seoul, 'TRAVEL_ABROAD').length], [[['부산광역시 여행', 15], ['제주특별자치도 여행', 10]], 1], '규칙이 사진을 빼도 사는 지역은 그대로다');
  const days = has(shape(custom(byDate, region)), 'TRAVEL_DOMESTIC'); assert.deepEqual([days.length, days.every(([, n]) => n === 5)], [5, true], '나눈 날짜를 지역 단계가 합치지 않는다');
  const weekend = [...life, ...[9, 10, 11].flatMap((i) => day(`2026-01-${d(i)}`, BUSAN))];
  assert.deepEqual([shape(custom(byDate, work), weekend), shape(custom(work, byDate), weekend)].map((x) => [has(x, 'BUSINESS').length, has(x, 'TRAVEL_DOMESTIC').length]), [[0, 3], [0, 3]], '주말여행의 금요일은 출장이 아니다');
  assert.equal(has(shape(custom(work, { use: 'keep', keep: [] })), 'BUSINESS').length, 1); assert.deepEqual(has(shape(custom(busy20, region)), 'OUTING'), [['중구', 20]]);
  const late = [...life, ...busy, ...day('2026-03-26', SEOUL, [9])]; assert.deepEqual(has(shape(custom(busy20, { use: 'split', day: false, hours: 12 }), late), 'OUTING').filter(([, n]) => Number(n) > 1), [['중구', 20]], '떼어 둔 날에 다음 날이 섞이지 않는다');
  const night = [...life, ...day('2026-03-28', SEOUL, [22, 23]), ...day('2026-03-29', SEOUL, [1, 12])];
  assert.deepEqual(has(shape(custom(pick('토요일', [{ on: 'weekdays', not: false, in: [6] }], { perDay: 3 })), night), 'USER_x'), [['토요일', 3]], '새벽은 전날이다');
  const withCapture = custom(pick('3월', [{ on: 'months', not: false, in: [3] }], { span: 'month' })); assert.deepEqual(has(shape(withCapture), 'CAPTURE').length, 1, '캡처는 직접 고를 때만 뺀다');
  const steps: Step[] = [byDate, { use: 'split', day: false, hours: 3 }, region, work, busy20, { use: 'join', days: 3 }, { use: 'keep', keep: ['HIKING'] }, pick('부산', [{ on: 'place', not: false, text: '부산' }])];
  const undated = { ...all[0]!, id: 'undated', local: null };
  for (const a of steps) for (const b of steps) for (const x of steps) shape(custom(a, b, x), [...all, undated]);
});
test('3일 안에 이어진 여행만 합친다', () => {
  assert.deepEqual(shape(joinedTrips), [CAPTURE, MARCH, T, ['TRAVEL_DOMESTIC', '부산광역시·제주특별자치도 여행', 25]]);
  assert.deepEqual(shape(joinedTrips, [...life, ...busan, ...[20, 21].flatMap((i) => day(`2026-01-${d(i)}`, JEJU))]).filter(([c]) => c !== 'DAILY').length, 2);
});
test('평일에만 다녀온 여행은 출장이고, 늘 직접 확인하게 한다', () => {
  assert.deepEqual(shape(workTrips), [['BUSINESS', '부산광역시 출장', 15], CAPTURE, MARCH, T, J]);
  const e = workTrips.group(all).find((x) => x.category === 'BUSINESS')!;
  assert.equal(e.warnings.length, 1); assert.ok(e.confidence <= 0.85);
});
test('많이 찍은 날만 나들이로 뗀다', () => {
  assert.deepEqual(shape(busyDays), [CAPTURE, ['DAILY', '2026년 3월 일상', 20], ['OUTING', '중구', 20], T, B, J]);
});
test('사는 지역은 월별로, 다른 지역은 찾아갈 때마다 나눈다', () => {
  const visit = day('2026-03-28', BUSAN, [14]), again = day('2026-04-20', BUSAN, [14]), lost = day('2026-03-28', { lat: null, lon: null, country: null, province: null, places: [] }, [15]);
  const events = shape(byRegion, [...all, ...visit, ...again, ...lost]);
  assert.deepEqual(events.filter(([c]) => c === 'DAILY'), [MARCH]);
  assert.equal(events.filter(([, title]) => title.startsWith('부산')).length, 3);
  assert.ok(events.some(([, title, count]) => title.startsWith('부산') && count === 2), '위치가 없는 사진은 바로 앞 사진의 지역을 따른다');
});
test('날짜마다, 촬영 간격마다 나눈다', () => {
  const byDays = shape(byDay);
  assert.equal(byDays.length, 1 + 20 + 1 + 3 + 2 + 4); assert.equal(byDays.filter(([, title]) => title === '부산광역시 여행').length, 3);
  const gaps = shape(bySession, [...life, ...day('2026-03-28', SEOUL, [9, 10, 15, 16, 23]), ...day('2026-03-29', SEOUL, [1])]);
  assert.deepEqual(gaps.filter(([, title]) => /9시|15시|23시/.test(title)), [['OUTING', '중구 15시', 2], ['OUTING', '중구 23시', 2], ['OUTING', '중구 9시', 2]]);
});
test('국내는 한국 사진이 있으면 한국, 없으면 가장 여러 날 찍은 나라다', () => {
  const nyc: Spot = { lat: 40.71, lon: -74, country: 'United States', province: 'New York', places: ['Manhattan'] }, boston: Spot = { lat: 42.36, lon: -71.06, country: 'United States', province: 'Massachusetts', places: ['Boston'] };
  const home = Array.from({ length: 20 }, (_, i) => day(`2026-03-${d(i + 1)}`, nyc, [12])).flat();
  const found = tripsOnly.group([...home, ...[6, 7, 8].flatMap((i) => day(`2026-01-${d(i)}`, boston)), ...tokyo]).filter((e) => e.category !== 'DAILY').map((e) => e.category).sort();
  assert.deepEqual(found, ['TRAVEL_ABROAD', 'TRAVEL_DOMESTIC']);
});
const NOWHERE: Spot = { lat: null, lon: null, country: null, province: null, places: [] };
test('지역마다 나눌 때 이름은 그 지역이고, 오간 지역은 한 사건이며, 등산은 쪼개지 않는다', () => {
  const gyeongju: Spot = { lat: 35.86, lon: 129.22, country: '대한민국', province: '경상북도', places: ['경주시'] }, yokohama: Spot = { lat: 35.44, lon: 139.64, country: '일본', province: '가나가와현', places: ['요코하마'] };
  const two = shape(byRegion, [...life, ...[6, 7].flatMap((i) => day(`2026-01-${d(i)}`, BUSAN)), ...day('2026-01-08', gyeongju)]).filter(([c]) => c !== 'DAILY');
  assert.deepEqual(two, [['TRAVEL_DOMESTIC', '경상북도 여행', 5], ['TRAVEL_DOMESTIC', '부산광역시 여행', 10]]);
  const japan = shape(byRegion, [...life, ...day('2026-02-01', TOKYO), ...day('2026-02-02', yokohama, [11, 13]), ...day('2026-02-02', TOKYO, [19]), ...day('2026-02-02', { ...TOKYO, province: null }, [20]), ...day('2026-02-03', TOKYO)]).filter(([c]) => c !== 'DAILY');
  assert.deepEqual(japan, [['TRAVEL_ABROAD', '가나가와현 여행', 2], ['TRAVEL_ABROAD', '도쿄도 여행', 12]]);
  const trail = { labels: ['하이킹'] }, hike = [...day('2026-04-11', BUSAN, [9, 10, 11], trail), ...day('2026-04-11', { ...BUSAN, province: '경상남도' }, [12, 13], trail)];
  assert.deepEqual(shape(byRegion, [...life, ...hike]).filter(([c]) => c !== 'DAILY').map(([c, , count]) => [c, count]), [['HIKING', 5]]);
});
test('지역마다 나눌 때 잘못된 GPS 는 쓰지 않고, 그날 첫 사진도 뒤 사진을 따르며, 이사한 해부터 사는 곳이 바뀐다', () => {
  const jump = [...day('2026-04-02', SEOUL, [12, 14]), ...day('2026-04-02', BUSAN, [13]).map((p) => ({ ...p, local: '2026-04-02T12:05:00' })), ...day('2026-04-02', SEOUL, [12]).map((p) => ({ ...p, local: '2026-04-02T12:10:00' }))];
  assert.deepEqual(shape(byRegion, [...life, ...jump]).map(([c]) => c), ['DAILY', 'DAILY']);
  const morning = [...day('2026-01-10', JEJU), ...day('2026-01-11', NOWHERE, [8]), ...day('2026-01-11', JEJU, [9, 11])];
  assert.deepEqual(shape(byRegion, [...life, ...morning]).filter(([c]) => c !== 'DAILY').map(([, , count]) => count), [8]);
  const before = Array.from({ length: 10 }, (_, i) => day(`2025-03-${d(i + 1)}`, BUSAN, [12])).flat();
  assert.deepEqual(shape(byRegion, [...before, ...life]).map(([c]) => c), ['DAILY', 'DAILY']);
});
test('자정을 넘긴 일은 전날 하루로 보고, 나뉜 여행에는 시각을 붙인다', () => {
  const late = [...day('2026-03-28', SEOUL, [22, 23]), ...day('2026-03-29', SEOUL, [1])], event = byDay.group(late)[0]!;
  assert.deepEqual([byDay.group(late).length, event.startDate, event.endDate], [1, '2026-03-28', '2026-03-28']);
  const night = [...day('2026-03-28', SEOUL, Array.from({ length: 12 }, () => 22)), ...day('2026-03-29', SEOUL, Array.from({ length: 10 }, () => 1))];
  assert.deepEqual(shape(busyDays, night).map(([c, , count]) => [c, count]), [['OUTING', 22]]);
  const trip = shape(bySession, [...life, ...day('2026-02-01', TOKYO, [9, 10, 15, 16])]).filter(([c]) => c === 'TRAVEL_ABROAD').map(([, title]) => title);
  assert.deepEqual(trip, ['일본 여행 15시', '일본 여행 9시']);
});
test('영어 이름으로 된 사진도 한국이 국내이고, 한국어 Mac 의 영어 상호로 전시를 만들지 않는다', () => {
  const nyc: Spot = { lat: 40.71, lon: -74, country: 'United States', province: 'New York', places: [] }, seoul: Spot = { ...SEOUL, country: 'South Korea', province: 'Seoul' };
  const found = tripsOnly.group([...Array.from({ length: 12 }, (_, i) => day(`2026-05-${d(i + 1)}`, nyc, [12])).flat(), ...day('2026-03-01', seoul), ...day('2026-03-02', seoul)]);
  assert.deepEqual(found.map((e) => e.category).sort(), ['DAILY', 'TRAVEL_ABROAD']);
  const cafe = (spot: Spot) => byDay.group(day('2026-03-28', { ...spot, places: ['Cafe Gallery'] }, [13, 13, 13, 13])).map((e) => e.category);
  assert.deepEqual([cafe(SEOUL), cafe(seoul)], [['OUTING'], ['EXHIBITION']]);
});
