import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { AlbumItem, AlbumLayout, AnalysisPhoto, LayoutPart, PhotoClassifier } from '@photo-organizer/api';
import { LIMITS } from '@photo-organizer/foundation';
import { PhotosLibrarySource, resolveCaptureDate } from '@photo-organizer/library';
import { FakeLibrary, id, type FakeAsset } from '@photo-organizer/library/testing';
import { Events, readPhotos, Store, SyncPlans, albumPaths, customLayout, eventLayout, monthLayout, nestedLayout, yearCategoryLayout } from '@photo-organizer/store';
import { classify } from './classify.ts';
import { extractMetadata } from './metadata.ts';

const KOREA: [number, string][] = [[12, '대한민국']], JAPAN: [number, string][] = [[12, '일본']];
const home = (n: number): FakeAsset => ({ n, utc: `2024-03-${String(n).padStart(2, '0')}T03:00:00Z`, lat: 37.5, lon: 127, labels: KOREA });
const trip = (n: number, d: number): FakeAsset => ({ n, utc: `2024-05-0${d}T03:00:00Z`, lat: 35.7, lon: 139.7, labels: [...JAPAN, [1500, '음식']] });
async function setup(t: TestContext) {
  const lib = new FakeLibrary([...[1, 2, 3, 4, 5].map(home), trip(11, 1), trip(12, 2), trip(13, 3)]), store = new Store(':memory:');
  t.after(() => { store.close(); lib.dispose(); });
  store.applyScan(await new PhotosLibrarySource(lib.root).read(), (a) => resolveCaptureDate(a.capturedAtMs, a.tzOffsetSeconds));
  const events = new Events(store);
  classify(events);
  const travel = () => events.list('TRAVEL_ABROAD');
  return { lib, store, events, travel, paths: () => [...events.newAlbums().keys()].filter((p) => !p.includes('맛집')).sort() };
}

test('분석하면 사건과 사진 내용 분류가 저장되고 조회된다', async (t) => {
  const { store, events, travel } = await setup(t);
  assert.deepEqual(travel().map((e) => [e.title, e.count, e.status]), [['일본 여행', 3, 'candidate']]);
  assert.equal(events.classification().unassigned, 0);
  assert.equal(readPhotos(store, { eventId: travel()[0]!.eventId, offset: 0 }).total, 3);
  assert.equal(readPhotos(store, { theme: 'FOOD', offset: 0 }).total, 3);
});
test('확정하거나 고친 사건은 다시 분석해도 남고 사진이 겹치지 않는다', async (t) => {
  const { events, travel } = await setup(t), { eventId } = travel()[0]!;
  events.edit(eventId, { title: '도쿄' }); events.move([id(13)], null);
  classify(events);
  assert.deepEqual(travel().map((e) => [e.eventId, e.title, e.count, e.endDate]), [[eventId, '도쿄', 2, '2024-05-02']]);
  assert.equal(events.classification().unassigned, 1);
});
test('나누고 합치고 옮길 수 있고, 비게 된 사건은 없어진다', async (t) => {
  const { events, travel } = await setup(t), { eventId } = travel()[0]!;
  const made = events.split(eventId, [id(13)]).eventId;
  assert.deepEqual(travel().map((e) => e.count).sort(), [1, 2]);
  assert.throws(() => events.split(eventId, [id(1)]), /없는 사진/);
  assert.throws(() => events.split(made, [id(13)]), /모든 사진/);
  events.merge([eventId, made]);
  assert.deepEqual(travel().map((e) => [e.eventId, e.count]), [[eventId, 3]]);
  const daily = events.list('DAILY')[0]!;
  events.move([id(11), id(12), id(13)], daily.eventId);
  assert.equal(travel().length, 0);
  assert.equal(events.list('DAILY')[0]!.count, 8);
});
test('확정한 사건은 연도/카테고리/날짜와 이름으로 나뉘고, 확정을 풀면 빠진다', async (t) => {
  const { store, events, travel, paths } = await setup(t), { eventId } = travel()[0]!;
  assert.deepEqual(paths(), []);
  events.edit(eventId, { title: '../도쿄/여행' }); events.setStatus([eventId], 'confirmed');
  assert.deepEqual(paths(), ['05-01', '05-02', '05-03'].map((d) => `2024/해외여행/${d} __:도쿄:여행`));
  await extractMetadata(store);
  assert.equal(new SyncPlans(store).propose('/managed')!.addCount, 0); // 폴더는 사진 앱 앨범을 따라간다.
  events.albumAdded('2024/해외여행/05-01 __:도쿄:여행', 'A1', [id(11)]);
  assert.deepEqual([...events.newAlbums()].map(([path, ids]) => [path, ids.length]), [['2024/해외여행/05-02 __:도쿄:여행', 1], ['2024/해외여행/05-03 __:도쿄:여행', 1], ['2024/맛집·음식/05월', 3]]);
  events.albumAdded('2024/맛집·음식/05월', 'A2', [id(11), id(12), id(13)]);
  assert.equal(events.newAlbums().size, 2);
  events.setStatus([eventId], 'held');
  assert.deepEqual(paths(), []);
});
test('카테고리를 추가해 사건에 쓸 수 있다', async (t) => {
  const { events, travel } = await setup(t), { code } = events.addCategory('결혼식');
  events.edit(travel()[0]!.eventId, { category: code });
  assert.equal(events.list(code)[0]!.categoryName, '결혼식');
  assert.throws(() => events.addCategory('결혼식'), /이미 있는/);
  assert.throws(() => events.edit(events.list(code)[0]!.eventId, { category: 'NOPE' }), /없는 카테고리/);
});
test('상태가 다른 사건은 합치지 않고, 확정한 사건을 나누면 둘 다 확정이다', async (t) => {
  const { events, travel } = await setup(t), { eventId } = travel()[0]!;
  events.setStatus([eventId], 'confirmed');
  assert.throws(() => events.merge([eventId, events.list('DAILY')[0]!.eventId]), /상태가/);
  events.split(eventId, [id(13)]);
  assert.deepEqual(travel().map((e) => e.status), ['confirmed', 'confirmed']);
  assert.ok(travel().every((e) => e.evidence.every((x) => !x.includes('3장'))));
});
test('한 번에 고를 수 있는 사진은 모두 한 요청에 들어간다', () => {
  const body = JSON.stringify({ name: 'movePhotos', args: { photoIds: Array.from({ length: LIMITS.selection }, (_, i) => id(i)), eventId: null } });
  assert.ok(Buffer.byteLength(body) <= LIMITS.requestBytes);
});
test('월별 사건은 사진을 빼거나 옮겨도 월별이고, 이름을 고치거나 나누면 따로 만든다', async (t) => {
  const { events, paths } = await setup(t), daily = events.list('DAILY')[0]!;
  events.setStatus([daily.eventId], 'confirmed');
  assert.deepEqual(paths(), ['2024/일상/03월']);
  events.move([id(1)], null);
  assert.deepEqual(paths(), ['2024/일상/03월']);
  const made = events.split(daily.eventId, [id(2)]).eventId;
  assert.deepEqual(paths(), ['2024/일상/03-02 2024년 3월 일상 (나눔)', '2024/일상/03월']);
  events.edit(made, { title: '집들이' });
  assert.deepEqual(paths(), ['2024/일상/03-02 집들이', '2024/일상/03월']);
});
test('자정을 넘긴 하루 사건은 고쳐도 하루로 남는다', async (t) => {
  const { store, events, travel, paths } = await setup(t), { eventId } = travel()[0]!;
  store.db.prepare("UPDATE photos SET captured_local='2024-05-02T01:30:00', captured_date='2024-05-02' WHERE photo_id=?").run(id(12));
  events.edit(eventId, { title: '야경' }); events.move([id(13)], null); events.setStatus([eventId], 'confirmed');
  assert.deepEqual(paths(), ['2024/해외여행/05-01 야경']);
});
test('넣은 뒤 이름을 고치면 옛 앨범이 남는다고 알 수 있다', async (t) => {
  const { events, travel } = await setup(t), { eventId } = travel()[0]!;
  events.setStatus([eventId], 'confirmed');
  for (const [path, ids] of events.newAlbums()) events.albumAdded(path, `id:${path}`, ids);
  assert.deepEqual([events.newAlbums().size, events.staleAlbums()], [0, 0]);
  events.edit(eventId, { title: '도쿄' });
  assert.deepEqual([events.newAlbums().size, events.staleAlbums()], [3, 3]);
});
test('사용자가 지운 앨범만 다시 만들 수 있고, 남은 앨범에서 뺀 사진은 다시 넣지 않는다', async (t) => {
  const { lib, store, events, travel } = await setup(t), kept = '2024/해외여행/05-01 일본 여행';
  events.setStatus([travel()[0]!.eventId], 'confirmed');
  for (const [path, ids] of events.newAlbums()) events.albumAdded(path, `album:${path}`.replaceAll('/', '_') + '/L0/040', ids);
  store.db.prepare('UPDATE app_albums SET album_id=? WHERE album_path=?').run('kept/L0/040', kept);
  const source = await new PhotosLibrarySource(lib.root).read();
  store.applyScan({ ...source, albumIds: [] }, (a) => resolveCaptureDate(a.capturedAtMs, a.tzOffsetSeconds));
  assert.equal(events.newAlbums().size, 0); // 사진 앱이 아직 저장하지 않은 앨범은 지운 것이 아니다
  const ids = (store.db.prepare('SELECT album_id id FROM app_albums').all() as { id: string }[]).map((r) => r.id.split('/')[0]!);
  store.applyScan({ ...source, albumIds: ids }, (a) => resolveCaptureDate(a.capturedAtMs, a.tzOffsetSeconds));
  store.applyScan({ ...source, albumIds: ['kept'] }, (a) => resolveCaptureDate(a.capturedAtMs, a.tzOffsetSeconds));
  assert.equal(events.appAlbumId(kept), 'kept/L0/040');
  assert.deepEqual([...events.newAlbums().keys()].sort(), ['2024/맛집·음식/05월', '2024/해외여행/05-02 일본 여행', '2024/해외여행/05-03 일본 여행']);
});
test('규칙에 따른 이동은 수정 표시 없이 옮기고, 그사이 사건이 바뀌었으면 전부 그만둔다', async (t) => {
  const { events, travel } = await setup(t), to = travel()[0]!.eventId, daily = () => events.list('DAILY')[0]!, from = daily().eventId;
  const move = (n: number, source = from) => ({ photoId: id(n), from: source, to, confidence: 0.8, reason: '공항' });
  assert.throws(() => events.adopt([move(5)], 'v'), /다시 미리/, '확정하지 않은 사건');
  events.confirmShown(events.list().filter((e) => e.eventId === from || e.eventId === to));
  events.adopt([move(5)], 'v');
  assert.deepEqual([travel()[0]!.count, travel()[0]!.edited, travel()[0]!.status, travel()[0]!.startDate, daily().count, daily().edited], [4, false, 'confirmed', '2024-03-05', 4, false]);
  events.adopt([move(4)], 'v');
  assert.equal(daily().count, 3, '이어서 또 옮길 수 있다');
  assert.throws(() => events.adopt([move(3), move(4)], 'v'), /다시 미리/, '이미 옮긴 사진');
  assert.throws(() => events.adopt([1, 2, 3].map((n) => move(n)), 'v'), /비게/);
  assert.equal(daily().count, 3);
  events.edit(to, { title: '고침' });
  assert.throws(() => events.adopt([move(3)], 'v'), /다시 미리/, '사용자가 고친 사건');
});

test('폴더 구성 전략을 바꾸면 같은 사건이 다른 앨범으로 가고, 연도로 시작하지 않으면 멈춘다', async (t) => {
  const { store, events } = await setup(t);
  events.confirmShown(events.list());
  const paths = (layout: AlbumLayout) => [...new Events(store, layout).newAlbums().keys()];
  const byMonth: AlbumLayout = { albumsFor: ({ category, photoDate }) => photoDate ? [[photoDate.slice(0, 4), photoDate.slice(5, 7), category.name]] : [] };
  assert.deepEqual(paths(byMonth), ['2024/03/일상', '2024/05/해외여행']);
  assert.deepEqual(paths({ albumsFor: () => [['2024', '../a/b']] }), ['2024/__:a:b'], '경로를 벗어나지 못한다');
  for (const bad of [['등산', '2024'], ['2024'], ['..', 'a'], []]) assert.throws(() => paths({ albumsFor: () => [bad] }), /연도로 시작/);
});
test('분류 전략을 바꿔 끼울 수 있고, 사진을 빠뜨리거나 겹치면 저장하지 않는다', async (t) => {
  const { events, store } = await setup(t), before = events.list();
  const all = (photos: AnalysisPhoto[]) => ({ title: '전부', category: 'DAILY', startDate: null, endDate: null, place: null, confidence: 1, evidence: [], warnings: [], photos: photos.map((p) => ({ photoId: p.id, confidence: 1, reason: '시험' })) });
  const custom = (group: PhotoClassifier['group']): PhotoClassifier => ({ version: 'custom-1', group, themeOf: () => 'OTHER' });
  assert.throws(() => classify(events, custom((p) => [all(p.slice(1))])), /1장을 빠뜨렸/);
  assert.throws(() => classify(events, custom((p) => [all(p), all(p.slice(0, 1))])), /두 번/);
  assert.throws(() => classify(events, custom((p) => [{ ...all(p), category: '없는코드' }])));
  assert.deepEqual(events.list(), before, '실패하면 그대로다');
  classify(events, custom((p) => [all(p)]));
  assert.deepEqual(events.list().map((e) => [e.title, e.count]), [['전부', 8]]);
  assert.equal((store.db.prepare('SELECT rules_version v FROM events').get() as { v: string }).v, 'custom-1');
});
test('여러 날 사건은 날짜마다, 사건 폴더 안에 날짜마다, 앨범 하나, 월별로 둘 수 있다', () => {
  const trip = { category: { code: 'BUSINESS', name: '출장' }, title: '부산 출장', startDate: '2026-12-31', endDate: '2027-01-02', collective: false, theme: null };
  const at = (layout: AlbumLayout, photoDate: string, more = {}) => albumPaths(layout, { ...trip, photoDate, ...more });
  assert.deepEqual([at(yearCategoryLayout, '2026-12-31'), at(yearCategoryLayout, '2027-01-02')], [['2026/출장/12-31 부산 출장'], ['2027/출장/01-02 부산 출장']]);
  assert.deepEqual([at(nestedLayout, '2026-12-31'), at(nestedLayout, '2027-01-02')], [['2026/출장/12-31 부산 출장/12-31'], ['2026/출장/12-31 부산 출장/2027-01-02']]);
  assert.deepEqual([at(eventLayout, '2026-12-31'), at(eventLayout, '2027-01-02')], [['2026/출장/12-31 부산 출장'], ['2026/출장/12-31 부산 출장']]);
  assert.deepEqual(at(monthLayout, '2027-01-02', { theme: 'FOOD' }), ['2027/01월/출장', '2027/01월/맛집·음식']);
  for (const layout of [nestedLayout, eventLayout]) {
    assert.deepEqual(at(layout, '2026-12-31', { endDate: '2026-12-31', theme: 'FOOD' }), ['2026/출장/12-31 부산 출장', '2026/맛집·음식/12월'], '하루짜리는 기본 구성과 같다');
    assert.deepEqual(at(layout, '2026-12-31', { collective: true }), ['2026/출장/12월']);
    assert.deepEqual(at(layout, '2026-12-31', { startDate: null, endDate: null }), ['2026/출장/12-31 부산 출장']);
  }
});
test('직접 고른 단계는 같은 뜻의 기본 구성과 결과가 같고, 이름 없는 사건도 둘 곳이 있다', () => {
  const trip: AlbumItem = { category: { code: 'BUSINESS', name: '출장' }, title: '부산 출장', startDate: '2026-12-31', endDate: '2027-01-02', collective: false, photoDate: '2027-01-02', theme: 'FOOD' };
  const daily: AlbumItem = { ...trip, category: { code: 'DAILY', name: '일상' }, title: '', startDate: '2026-12-01', endDate: '2026-12-31', collective: true, photoDate: '2026-12-05' };
  const items = [trip, { ...trip, photoDate: '2026-12-31' }, { ...trip, endDate: '2026-12-31', photoDate: '2026-12-31' }, daily, { ...trip, startDate: null, endDate: null }, { ...trip, photoDate: null }];
  const made = (...levels: LayoutPart[]) => customLayout({ levels, themes: true }), at = (layout: AlbumLayout, item: AlbumItem) => albumPaths(layout, { ...item, theme: null });
  for (const [mine, built] of [[made('category', 'eventDay'), yearCategoryLayout], [made('category', 'event'), eventLayout], [made('category', 'event', 'date'), nestedLayout], [made('month', 'category'), monthLayout]] as const)
    for (const item of items) assert.deepEqual(albumPaths(mine, item), albumPaths(built, item), JSON.stringify(item));
  assert.deepEqual([at(made('event'), daily), at(made('month', 'event'), daily), at(made('category', 'month', 'event'), daily), at(made('category', 'date'), daily)], [['2026/일상'], ['2026/12월/일상'], ['2026/일상/12월'], ['2026/일상/12-05']]);
  assert.deepEqual(at(made('month', 'event'), trip), ['2026/12월/12-31 부산 출장'], '한 사건은 시작한 달에 모은다');
  assert.deepEqual(albumPaths(customLayout({ levels: ['category'], themes: false }), trip), ['2027/출장']);
});
