import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANALYSIS, CONFIDENCE_BANDS } from '@photo-organizer/foundation';
import { analyze, type AnalysisPhoto } from './analyze.ts';

type Spot = Pick<AnalysisPhoto, 'lat' | 'lon' | 'country' | 'province'>;
const SEOUL: Spot = { lat: 37.56, lon: 126.98, country: '대한민국', province: '서울특별시' };
const BUSAN: Spot = { lat: 35.16, lon: 129.16, country: '대한민국', province: '부산광역시' };
const JEJU: Spot = { lat: 33.45, lon: 126.56, country: '대한민국', province: '제주특별자치도' };
const TOKYO: Spot = { lat: 35.68, lon: 139.76, country: '일본', province: '도쿄도' };
const SORAK: Spot = { lat: 38.12, lon: 128.46, country: '대한민국', province: '강원도' };
const NOWHERE: Spot = { lat: null, lon: null, country: null, province: null };

let n = 0;
const shot = (at: string, spot: Spot, more: Partial<AnalysisPhoto> = {}): AnalysisPhoto =>
  ({ id: `P${n++}`, local: `${at}:00`, altitude: null, places: [], labels: [], isScreenshot: false, sourceApp: null, ...spot, ...more });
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
test('해외여행 중간에 국내로 찍힌 사진은 그 해외여행이고, 몇 장뿐인 당일 외출은 일상이다', () => {
  const odd = shot('2026-01-10T12:00', BUSAN), few = shot('2026-01-20T12:00', BUSAN), { of } = run(day('2026-01-10', TOKYO), day('2026-01-11', TOKYO), [odd, few]);
  assert.equal(of(odd).category, 'TRAVEL_ABROAD'); assert.equal(of(few).category, 'DAILY');
});
