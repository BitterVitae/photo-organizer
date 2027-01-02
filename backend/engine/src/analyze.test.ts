import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIRPORT_PLACE, ANALYSIS, CONFIDENCE_BANDS, GROUND_HUB_PLACE, NOT_HUB_PLACE, placesMatching } from '@photo-organizer/foundation';
import type { AnalysisPhoto } from '@photo-organizer/api';
import { analyze } from './analyze.ts';

type Spot = Pick<AnalysisPhoto, 'lat' | 'lon' | 'country' | 'province'>;
const SEOUL: Spot = { lat: 37.56, lon: 126.98, country: '대한민국', province: '서울특별시' };
const BUSAN: Spot = { lat: 35.16, lon: 129.16, country: '대한민국', province: '부산광역시' };
const JEJU: Spot = { lat: 33.45, lon: 126.56, country: '대한민국', province: '제주특별자치도' };
const TOKYO: Spot = { lat: 35.68, lon: 139.76, country: '일본', province: '도쿄도' };
const SORAK: Spot = { lat: 38.12, lon: 128.46, country: '대한민국', province: '강원도' };
const NOWHERE: Spot = { lat: null, lon: null, country: null, province: null };

let n = 0;
const shot = (at: string, spot: Spot, more: Partial<AnalysisPhoto> = {}): AnalysisPhoto =>
  ({ id: `P${n++}`, local: `${at}:00`, altitude: null, places: [], labels: [], contents: [], isScreenshot: false, sourceApp: null, ...spot, ...more });
const day = (date: string, spot: Spot, hours = [9, 11, 13, 15, 17], more: Partial<AnalysisPhoto> = {}) => hours.map((h) => shot(`${date}T${String(h).padStart(2, '0')}:00`, spot, more));
/** 생활권을 정해 줄 평소 사진 */
const life = Array.from({ length: 20 }, (_, i) => day(`2026-03-${String(i + 1).padStart(2, '0')}`, SEOUL, [12])).flat();
const run = (...photos: AnalysisPhoto[][]) => {
  const input = [...life, ...photos.flat()], events = analyze(input), ids = events.flatMap((e) => e.photos.map((p) => p.photoId));
  assert.equal(ids.length, input.length); assert.equal(new Set(ids).size, input.length); // 모든 사진이 정확히 한 사건에
  return { events, trips: events.filter((e) => e.category.startsWith('TRAVEL')), of: (p: AnalysisPhoto) => events.find((e) => e.photos.some((x) => x.photoId === p.id))! };
};
const busan5 = () => ['01', '02', '03', '04', '05'].map((d) => day(`2026-01-${d}`, BUSAN)).flat();

test('5일간 부산 여행은 한 사건이 된다', () => {
  const { trips } = run(busan5());
  assert.deepEqual(trips.map((t) => [t.title, t.category, t.startDate, t.endDate, t.photos.length]), [['부산광역시 여행', 'TRAVEL_DOMESTIC', '2026-01-01', '2026-01-05', 25]]);
  assert.ok(trips[0]!.confidence >= CONFIDENCE_BANDS[0].min);
});
test('여행 중에 찍힌 서울 사진은 빠지고 여행은 이어진다', () => {
  const seoul = shot('2026-01-03T20:00', SEOUL), { trips, of } = run(busan5(), [seoul]);
  assert.equal(trips.length, 1);
  assert.equal(of(seoul).category, 'DAILY');
});
test('같은 날 부산과 서울은 두 사건이고, 귀가 뒤 사진은 여행이 아니다', () => {
  const back = day('2026-01-05', SEOUL, [19, 21]), { trips, of } = run(day('2026-01-04', BUSAN), day('2026-01-05', BUSAN, [9, 11]), back);
  assert.equal(trips[0]!.photos.length, 7);
  assert.ok(back.every((p) => of(p).category === 'DAILY'));
});
test('위치 없는 사진은 앞뒤 사진으로 판단하고 이유를 남긴다', () => {
  const lost = shot('2026-01-02T12:00', NOWHERE), far = shot('2026-01-20T12:00', NOWHERE), { trips, of } = run(busan5(), [lost, far]);
  assert.equal(of(lost), trips[0]);
  assert.match(of(lost).photos.find((p) => p.photoId === lost.id)!.reason, /앞뒤/);
  assert.equal(of(far).category, 'DAILY');
});
test('GPS 가 잘못된 사진이 있으면 자동 확정 후보가 되지 않는다', () => {
  const wrong = shot('2026-01-02T12:00', { lat: -33.8, lon: 151.2, country: '오스트레일리아', province: null });
  const { trips, of } = run(busan5(), [wrong]);
  assert.equal(of(wrong), trips[0]);
  assert.equal(trips.length, 1);
  assert.ok(trips[0]!.confidence <= ANALYSIS.uncertainCap && trips[0]!.warnings.length > 0);
});
test('이어진 두 여행은 나눈다', () => {
  const { trips } = run(day('2026-01-01', BUSAN), day('2026-01-02', BUSAN), day('2026-01-03', JEJU), day('2026-01-04', JEJU), day('2026-01-05', TOKYO));
  assert.deepEqual(trips.map((t) => t.title).sort(), ['부산광역시 여행', '일본 여행', '제주특별자치도 여행']);
});
test('사이에 집에서 보낸 날이 있으면 같은 곳이라도 다른 여행이다', () => {
  const { trips } = run(day('2026-01-01', BUSAN), day('2026-01-02', SEOUL), day('2026-01-03', BUSAN));
  assert.equal(trips.length, 2);
});
test('등산은 여행과 나누고, 그날의 식사는 등산에 붙인다', () => {
  const hike = ['08:00', '09:00', '10:00', '11:00', '12:00'].map((t) => shot(`2026-05-02T${t}`, SORAK, { labels: ['하이킹', '산'], places: ['설악산'] }));
  const meal = shot('2026-05-02T15:00', SORAK, { labels: ['음식'] }), { trips, of } = run(hike, [meal]);
  assert.equal(trips.length, 0);
  assert.deepEqual([of(hike[0]!).title, of(hike[0]!).category], ['설악산 등산', 'HIKING']);
  assert.equal(of(meal), of(hike[0]!));
});
test('생활권 안의 미술관은 전시로, 그날의 점심은 그 전시에, 다른 날은 일상으로 나눈다', () => {
  const art = ['14:00', '14:10', '14:20', '14:30'].map((t) => shot(`2026-04-10T${t}`, SEOUL, { labels: ['박물관', '그림'], places: ['리움미술관'] }));
  const lunch = shot('2026-04-10T12:00', SEOUL), next = shot('2026-04-11T12:00', SEOUL), { of } = run(art, [lunch, next]);
  assert.equal(of(art[0]!).title, '리움미술관 전시');
  assert.equal(of(lunch), of(art[0]!)); assert.equal(of(next).category, 'DAILY');
});
test('해외에서는 전시와 등산도 여행에 둔다', () => {
  const { trips } = run(day('2026-06-01', TOKYO, [9, 10, 11, 12], { labels: ['박물관'] }), day('2026-06-02', TOKYO));
  assert.equal(trips[0]!.photos.length, 9);
});
test('캡처·받은 사진·날짜 없는 사진은 사건의 근거로 쓰지 않는다', () => {
  const capture = shot('2026-01-02T12:00', NOWHERE, { isScreenshot: true }), got = shot('2026-01-09T12:00', TOKYO, { sourceApp: 'com.iwilab.KakaoTalk' });
  const friend = shot('2026-01-02T11:10', BUSAN, { sourceApp: 'com.iwilab.KakaoTalk' }), undated = { ...shot('2026-01-02T12:00', BUSAN), local: null };
  const { trips, of } = run(busan5(), [capture, got, friend, undated]);
  assert.deepEqual([capture, got, friend, undated].map((p) => of(p).category), ['CAPTURE', 'RECEIVED', 'TRAVEL_DOMESTIC', 'UNKNOWN']);
  assert.equal(trips.length, 1);
});
test('산 라벨이 없어도 높이 올라가 찍은 사진은 등산이다', () => {
  const climb = [300, 600, 900, 1200, 1500, 1700].map((altitude, i) => shot(`2026-05-09T${String(8 + i).padStart(2, '0')}:00`, SORAK, { altitude, labels: ['사람'] }));
  const { trips, of } = run(climb);
  assert.equal(trips.length, 0);
  assert.equal(of(climb[5]!).category, 'HIKING');
});

/** 그날 전체를 보고 주된 활동을 먼저 정한 뒤, 나머지를 시간 순서로 붙인다(결정 0004). */
const museum = { labels: ['미술관', '예술'] }, food = { labels: ['음식'] }, peak = { labels: ['하이킹', '산'], altitude: 900 };
const KAKAO = 'com.iwilab.KakaoTalk';
test('여행 가기 전 식사와 준비는 그날의 여행이다', () => {
  const meal = shot('2026-01-01T07:00', SEOUL, food), lost = shot('2026-01-01T06:00', NOWHERE), { trips, of } = run(busan5(), [meal, lost]);
  assert.equal(of(meal), trips[0]); assert.equal(of(lost), trips[0]);
  assert.match(of(meal).photos.find((p) => p.photoId === meal.id)!.reason, /같은 날/);
  assert.equal(trips[0]!.title, '부산광역시 여행');
});
test('등산 전 식사와 뒤풀이는 그 등산이다', () => {
  const before = shot('2026-01-10T06:00', SEOUL, food), after = shot('2026-01-10T20:00', SEOUL, food), { of } = run(day('2026-01-10', SORAK, [9, 10, 11, 12, 13, 14], peak), [before, after]);
  assert.deepEqual([of(before).category, of(after).category], ['HIKING', 'HIKING']);
});
test('전시 전후와 사이의 식사는 전시이고, 다른 날은 일상이다', () => {
  const near = [shot('2026-01-10T12:30', SEOUL, food), shot('2026-01-10T15:30', SEOUL, food)], next = shot('2026-01-11T12:00', SEOUL, food);
  const { of } = run(day('2026-01-10', SEOUL, [13, 14, 15], museum), day('2026-01-10', SEOUL, [13, 14], museum), near, [next]);
  assert.ok(near.every((p) => of(p).category === 'EXHIBITION')); assert.equal(of(next).category, 'DAILY');
});
test('미술관 라벨이 적어도 작품 사진이 대부분인 날은 전시다', () => {
  const art = { labels: ['그림'] }, hint = shot('2026-01-10T13:00', SEOUL, museum), { of } = run(day('2026-01-10', SEOUL, [11, 12, 14, 15, 16], art), [hint]);
  assert.equal(of(hint).category, 'EXHIBITION'); assert.equal(of(hint).photos.length, 6);
  const only = day('2026-01-12', SEOUL, [11, 12, 14, 15, 16], art), e = run(only).of(only[0]!);
  assert.equal(e.category, 'EXHIBITION'); assert.ok(e.warnings.length > 0 && e.confidence < CONFIDENCE_BANDS[0].min); // 미술관이라는 증거가 없으면 확인을 받는다
});
test('음식이 대부분인 날에 미술관 라벨이 몇 장 있어도 전시가 아니다', () => {
  const meals = Array.from({ length: 30 }, (_, i) => shot(`2026-01-10T12:${String(i).padStart(2, '0')}`, SEOUL, food)), few = ['12:31', '12:32', '12:33'].map((t) => shot(`2026-01-10T${t}`, SEOUL, museum));
  const { of } = run(meals, few);
  assert.ok([...meals, ...few].every((p) => of(p).category === 'DAILY'));
});
test('등산하는 날 메신저로 받은 산·인물 사진은 그 등산이고, 문서나 다른 날 것은 받은 사진이다', () => {
  const got = (at: string, labels: string[], sourceApp = KAKAO) => shot(at, NOWHERE, { labels, sourceApp });
  const friend = got('2026-01-10T11:30', ['사람']), evening = got('2026-01-10T21:00', ['산', '능선']), paper = got('2026-01-10T11:40', ['영수증']), later = got('2026-01-12T11:00', ['산']), saved = got('2026-01-10T11:20', ['산'], 'com.burbn.instagram');
  const { of } = run(day('2026-01-10', SORAK, [9, 10, 11, 12, 13, 14], peak), [friend, evening, paper, later, saved]);
  assert.deepEqual([friend, evening, paper, later, saved].map((p) => of(p).category), ['HIKING', 'HIKING', 'RECEIVED', 'RECEIVED', 'RECEIVED']);
});
test('많이 찍은 당일 여행은 확인을 요구하지 않고, 여행인지 끝났는지 모르면 확인을 받는다', () => {
  const hours = Array.from({ length: ANALYSIS.dayTripSure }, (_, i) => 9 + i), sure = (...photos: AnalysisPhoto[][]) => { const t = run(...photos).trips[0]!; return [t.category, t.warnings.length === 0 && t.confidence >= CONFIDENCE_BANDS[0].min]; };
  assert.deepEqual(sure(day('2026-01-10', BUSAN, hours)), ['TRAVEL_DOMESTIC', true]);
  assert.deepEqual(sure(day('2026-01-10', BUSAN, hours.slice(1))), ['TRAVEL_DOMESTIC', false], '몇 장뿐이면 볼일일 수 있다');
  assert.deepEqual(sure(day('2026-04-10', BUSAN, hours)), ['TRAVEL_DOMESTIC', false], '그 뒤로 찍은 사진이 없으면 여행이 끝났는지 모른다');
  assert.deepEqual(sure([shot('2026-01-10T12:00', BUSAN)], day('2026-01-10', NOWHERE, hours.filter((h) => h !== 12).map((h) => h / 2 + 6).filter(Number.isInteger)), day('2026-01-10', NOWHERE, [11, 13, 14]), [shot('2026-01-10T12:10', NOWHERE), shot('2026-01-10T12:20', NOWHERE), shot('2026-01-10T12:30', NOWHERE)]), ['TRAVEL_DOMESTIC', false], '위치 있는 사진이 한 장뿐이면 확인을 받는다');
  const far = Array.from({ length: 12 }, (_, i) => shot(`2026-01-10T15:${String(i * 5).padStart(2, '0')}`, { ...BUSAN, lat: 35.18, lon: 128.94 }, { places: ['김해국제공항'] }));
  assert.deepEqual(sure(far), ['TRAVEL_DOMESTIC', false], '이어진 여행이 없는 공항 사진은 확인을 받는다');
});
test('해외여행 중간에 국내로 찍힌 사진은 그 해외여행이고, 몇 장뿐인 당일 외출은 일상이다', () => {
  const odd = shot('2026-01-10T12:00', BUSAN), few = shot('2026-01-20T12:00', BUSAN), { of } = run(day('2026-01-10', TOKYO), day('2026-01-11', TOKYO), [odd, few]);
  assert.equal(of(odd).category, 'TRAVEL_ABROAD'); assert.equal(of(few).category, 'DAILY');
});

const INCHEON: Spot = { lat: 37.46, lon: 126.44, country: '대한민국', province: '인천광역시' };
const airport = (at: string, more: Partial<AnalysisPhoto> = {}) => shot(at, INCHEON, { places: ['인천국제공항'], ...more });
const japan = () => ['11', '12', '13'].map((d) => day(`2026-06-${d}`, TOKYO)).flat();
test('출국 전날 밤과 귀국한 다음 날의 공항 사진은 그 여행이고, 집에서 찍은 사진은 일상이다', () => {
  const out = airport('2026-06-10T22:00'), meal = shot('2026-06-10T21:00', INCHEON, { labels: ['음식'] }), back = airport('2026-06-14T10:00');
  const before = shot('2026-06-10T12:00', SEOUL), home = shot('2026-06-14T12:00', SEOUL), { trips, of } = run(japan(), [out, meal, back, before, home]);
  assert.equal(trips.length, 1);
  for (const p of [out, meal, back]) assert.equal(of(p), trips[0]);
  assert.deepEqual([trips[0]!.title, trips[0]!.startDate, trips[0]!.endDate], ['일본 여행', '2026-06-10', '2026-06-14']);
  assert.match(trips[0]!.photos.find((p) => p.photoId === back.id)!.reason, /공항/);
  for (const p of [before, home]) assert.equal(of(p).category, 'DAILY');
  assert.ok(trips[0]!.confidence >= CONFIDENCE_BANDS[0].min);
});
test('위치가 없어도 공항 장면이면 여행에 붙고, 국내여행의 공항도 같다', () => {
  const scene = shot('2026-06-10T23:00', NOWHERE, { labels: ['공항'] });
  assert.equal(run(japan(), [scene]).of(scene).category, 'TRAVEL_ABROAD');
  const gimpo = shot('2026-05-20T19:00', SEOUL, { places: ['김포공항'] }), jeju = [...day('2026-05-21', JEJU), ...day('2026-05-22', JEJU)];
  assert.equal(run(jeju, [gimpo]).of(gimpo).title, '제주특별자치도 여행');
});
test('여행과 이어지지 않은 공항 사진과 이름만 공항인 곳은 여행에 넣지 않는다', () => {
  const pickup = airport('2026-06-20T15:00'), market = shot('2026-06-10T20:00', SEOUL, { places: ['공항시장'] }), station = shot('2026-06-10T20:10', SEOUL, { places: ['김포공항역'] });
  const { of } = run(japan(), [pickup, market, station]);
  for (const p of [pickup, market, station]) assert.equal(of(p).category, 'DAILY');
});
test('이어진 두 여행 사이의 공항 사진은 시간이 가까운 여행에 붙는다', () => {
  const near = airport('2026-06-14T09:00'), busan = [...day('2026-06-15', BUSAN), ...day('2026-06-16', BUSAN)], { of } = run(japan(), busan, [near]);
  assert.equal(of(near).title, '일본 여행');
});
test('생활권에서 먼 공항이라 당일 여행처럼 묶인 사진도, 시차로 시각이 뒤바뀐 출국 사진도 그 여행이다', () => {
  const far = ['05:00', '05:20', '05:40', '06:00'].map((t) => shot(`2026-06-11T${t}`, BUSAN, { places: ['김해국제공항'] }));
  const trip = run(japan(), far);
  assert.equal(trip.trips.length, 1); assert.ok(far.every((p) => trip.of(p) === trip.trips[0]));
  const LA: Spot = { lat: 34.05, lon: -118.24, country: '미국', province: '캘리포니아' };
  const leave = airport('2026-07-01T20:00'), { of } = run(day('2026-07-01', LA, [15, 17]), day('2026-07-02', LA), [leave]);
  assert.equal(of(leave).title, '미국 여행');
});
test('기차·버스로 간 타지 일정도 출발역과 도착 터미널이 들어가고, 평소의 역과 근처 사진은 일상이다', () => {
  const trip = () => [...day('2026-06-16', BUSAN), ...day('2026-06-17', BUSAN)];
  const first = Math.min(...trip().map((p) => Number(p.local!.slice(11, 13)))), last = Math.max(...trip().map((p) => Number(p.local!.slice(11, 13))));
  const hh = (n: number) => String(n).padStart(2, '0');
  const leave = shot(`2026-06-16T${hh(first - 3)}:00`, SEOUL, { labels: ['기차역'] }), back = shot(`2026-06-17T${hh(last + 3)}:30`, SEOUL, { places: ['서울고속버스터미널'] });
  const subway = shot(`2026-06-16T${hh(first - 3)}:10`, NOWHERE, { labels: ['기차역', '시내 철도'] }), dayBefore = shot('2026-06-15T12:00', SEOUL, { labels: ['기차역'] });
  const { trips, of } = run(trip(), [leave, back, dayBefore]);
  assert.equal(trips.length, 1);
  for (const p of [leave, back]) assert.equal(of(p), trips[0]);
  assert.equal(of(dayBefore).category, 'DAILY');
  assert.ok(!/역·터미널/.test(run(trip(), [subway]).of(subway).photos.find((p) => p.photoId === subway.id)!.reason));
});
const DAEJEON: Spot = { lat: 36.35, lon: 127.38, country: '대한민국', province: '대전광역시' };
test('공항이 생활권에서 멀어 이틀에 걸친 국내여행처럼 묶여도 그 여행 하나다', () => {
  const live = Array.from({ length: 20 }, (_, i) => day(`2026-03-${String(i + 1).padStart(2, '0')}`, DAEJEON)).flat();
  const hubs = [airport('2026-06-10T22:00'), airport('2026-06-11T07:00'), airport('2026-06-13T22:00')], photos = [...live, ...japan(), ...hubs];
  const trips = analyze(photos).filter((e) => e.category.startsWith('TRAVEL'));
  assert.equal(trips.length, 1); assert.equal(trips[0]!.title, '일본 여행');
  for (const h of hubs) assert.ok(trips[0]!.photos.some((p) => p.photoId === h.id));
});
test('여행 다음 날의 다른 당일 여행은 공항 사진이 많아도 먹히지 않는다', () => {
  const jeju = ['09:00', '09:10', '18:00'].map((t) => shot(`2026-06-14T${t}`, JEJU, { places: ['제주국제공항'] })), beach = ['12:00', '13:00', '14:00'].map((t) => shot(`2026-06-14T${t}`, JEJU));
  const { of } = run(japan(), jeju, beach);
  for (const p of [...jeju, ...beach]) assert.equal(of(p).category, 'TRAVEL_DOMESTIC');
});
test('전날 공항 사진이 붙어도 출발일 아침 사진은 여행에 남는다', () => {
  const morning = shot('2026-06-11T07:30', SEOUL), trip = [...day('2026-06-11', TOKYO, [12, 15, 18]), ...day('2026-06-12', TOKYO)];
  assert.equal(run(trip, [morning]).of(morning).category, 'TRAVEL_ABROAD');
  assert.equal(run(trip, [morning, airport('2026-06-10T14:00')]).of(morning).category, 'TRAVEL_ABROAD');
});
test('공항 근처의 집, 위치를 모르는 귀가 뒤 사진, 귀가 뒤 마중 나간 공항은 일상이다', () => {
  const MAGOK: Spot = { ...SEOUL, lat: 37.56, lon: 126.82 }, GIMPO: Spot = { ...SEOUL, lat: 37.56, lon: 126.80 };
  const jeju = [...day('2026-05-21', JEJU), ...day('2026-05-22', JEJU)], gimpo = shot('2026-05-22T21:30', GIMPO, { places: ['김포국제공항'] }), house = shot('2026-05-22T23:00', MAGOK);
  const near = run(jeju, [gimpo, house]);
  assert.equal(near.of(gimpo).category, 'TRAVEL_DOMESTIC'); assert.equal(near.of(house).category, 'DAILY');
  const back = airport('2026-06-14T09:00'), unknown = shot('2026-06-14T10:30', NOWHERE, { labels: ['음식'] }), home = shot('2026-06-14T12:00', SEOUL), pickup = airport('2026-06-14T20:00');
  const { of } = run(japan(), [back, unknown, home, pickup]);
  assert.equal(of(back).category, 'TRAVEL_ABROAD');
  for (const p of [unknown, home, pickup]) assert.equal(of(p).category, 'DAILY');
});
test('마지막 날을 전시로 보내도 돌아오는 역은 여행이다', () => {
  const show = [13, 14, 15, 16, 17].map((h) => shot(`2026-06-17T${h}:00`, BUSAN, { places: ['부산시립미술관'], labels: ['미술관'] })), station = shot('2026-06-17T20:30', SEOUL, { labels: ['기차역'] });
  assert.equal(run(day('2026-06-16', BUSAN), day('2026-06-17', BUSAN, [10]), show, [station]).of(station).category, 'TRAVEL_DOMESTIC');
});
test('출발·도착 지점의 이름만 알아본다', () => {
  const kind = (x: string, country = '대한민국') => { const p = { country, places: [x] }; return placesMatching(p, AIRPORT_PLACE, NOT_HUB_PLACE).length ? 'air' : placesMatching(p, GROUND_HUB_PLACE, NOT_HUB_PLACE).length ? 'ground' : null; };
  for (const x of ['인천국제공항', '인천공항 제1여객터미널', '인천공항제1여객터미널', '제주공항국내선', '김포공항(국내선)', 'Narita Airport']) assert.equal(kind(x), 'air', x);
  for (const x of ['동서울터미널', '서울고속버스터미널', '목포연안여객선터미널', '시외버스공용터미널', '죽암휴게소']) assert.equal(kind(x), 'ground', x);
  for (const x of ['롯데몰 김포공항', '인천국제공항철도', '인천국제공항고속도로', '인천공항1터미널역', '김포공항역', '공항시장', '공항동', '고속터미널 지하상가', '고속터미널(경부선)역', '버스터미널사거리', 'Airport Hotel', '서울역', 'Central Bus Terminal']) assert.equal(kind(x), null, x);
  const en = (x: string) => kind(x, 'South Korea');
  assert.deepEqual(['Incheon International Airport', 'Seoul Express Bus Terminal', 'Gimpo International Airport Station', 'Express Bus Terminal Station'].map(en), ['air', 'ground', null, null]);
});
test('경유지 공항은 나라가 달라도 그 여행이고, 공항 밖에서 찍었거나 이어진 여행이 없으면 따로다', () => {
  const PARIS: Spot = { lat: 49.01, lon: 2.55, country: '프랑스', province: '일드프랑스' }, cdg = { places: ['파리 샤를 드골 국제공항'] };
  const madrid: Spot = { lat: 40.41, lon: -3.7, country: '스페인', province: '마드리드' }, spain = ['11', '12', '13'].map((d) => day(`2026-06-${d}`, madrid)).flat();
  const going = [shot('2026-06-10T18:00', PARIS, cdg), shot('2026-06-11T06:00', PARIS, cdg)], coming = [shot('2026-06-14T09:00', PARIS, cdg)];
  const { trips, of } = run([airport('2026-06-10T09:00')], going, spain, coming);
  assert.deepEqual(trips.map((t) => [t.title, t.photos.length]), [['스페인 여행', 19]]);
  assert.match(of(going[0]!).photos.find((p) => p.photoId === going[0]!.id)!.reason, /공항/);
  const louvre = shot('2026-06-14T15:00', { ...PARIS, lat: 48.86, lon: 2.34 });
  assert.equal(run(spain, coming, [louvre]).trips.length, 2);
  assert.deepEqual(run(coming).trips.map((t) => t.title), ['프랑스 여행']);
  assert.deepEqual(run(spain, coming, [shot('2026-06-14T10:30', NOWHERE)]).trips.map((t) => t.photos.length), [17], '공항에서 위치를 따온 비행 중 사진');
  const fukuoka: Spot = { lat: 33.59, lon: 130.45, country: '일본', province: '후쿠오카현' };
  assert.deepEqual(run([shot('2026-06-12T18:00', fukuoka, { places: ['후쿠오카 국제공항'] })], day('2026-06-13', BUSAN), day('2026-06-14', BUSAN)).trips.map((t) => t.category).sort(), ['TRAVEL_ABROAD', 'TRAVEL_DOMESTIC']);
});
