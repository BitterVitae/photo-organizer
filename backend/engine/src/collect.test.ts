import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Store } from '@photo-organizer/store';
import { resolveCaptureDate } from '@photo-organizer/library';
import { extractMetadata } from './metadata.ts';
import { PhotosLibrarySource } from '@photo-organizer/library';
import { FakeLibrary, id, PNG, type FakeAsset } from '@photo-organizer/library/testing';

const day = '2024-02-18T03:00:00Z';
function setup(t: TestContext, assets: FakeAsset[]) {
  const lib = new FakeLibrary(assets), store = new Store(':memory:');
  t.after(() => { store.close(); lib.dispose(); });
  const scan = async () => store.applyScan(await new PhotosLibrarySource(lib.root).read(), (a) => resolveCaptureDate(a.capturedAtMs, a.tzOffsetSeconds));
  const photo = (n: number) => store.db.prepare('SELECT * FROM photos WHERE photo_id=?').get(id(n)) as Record<string, unknown>;
  return { lib, store, scan, photo };
}

test('가려진 사진과 휴지통은 읽지 않고, 원본은 그대로 둔다', async (t) => {
  const { lib, store, scan, photo } = setup(t, [{ n: 1, utc: day }, { n: 2, utc: day, hidden: true }, { n: 3, utc: day, trashed: true }]);
  const before = lib.fingerprint();
  assert.equal((await scan()).seen, 1);
  assert.deepEqual(await extractMetadata(store), { done: 1, failed: 0 });
  assert.equal(photo(1).metadata_status, 'done');
  assert.equal(lib.fingerprint(), before);
});
test('다시 실행해도 중복 작업을 하지 않는다', async (t) => {
  const { store, scan } = setup(t, [{ n: 1, utc: day }]);
  await scan(); await extractMetadata(store);
  assert.deepEqual(await scan(), { seen: 1, added: 0, changed: 0, missing: 0 });
  assert.deepEqual(await extractMetadata(store), { done: 0, failed: 0 });
});
test('iCloud 에만 있는 원본은 다운로드 대기로 두고, 받아지면 처리한다', async (t) => {
  const { lib, store, scan, photo } = setup(t, [{ n: 1, utc: day, local: false }]);
  await scan();
  assert.equal(photo(1).metadata_status, 'waiting_download');
  lib.writeOriginal(1);
  assert.equal((await scan()).changed, 1);
  await extractMetadata(store);
  assert.equal(photo(1).metadata_status, 'done');
});
test('저장 공간 최적화로 원본이 내려가도 해시를 잃지 않는다', async (t) => {
  const { lib, store, scan, photo } = setup(t, [{ n: 1, utc: day }]);
  await scan(); await extractMetadata(store);
  const hash = photo(1).file_hash;
  lib.removeOriginal(1);
  await scan();
  assert.deepEqual([photo(1).file_hash, photo(1).metadata_status, photo(1).original_state], [hash, 'done', 'cloud_only']);
});
test('같은 내용의 파일은 해시가 같고, 바뀐 파일은 다시 계산한다', async (t) => {
  const { lib, store, scan, photo } = setup(t, [{ n: 1, utc: day }, { n: 2, utc: day }]);
  await scan(); await extractMetadata(store);
  assert.equal(photo(1).file_hash, photo(2).file_hash);
  lib.writeOriginal(2, Buffer.concat([PNG, Buffer.from([0])]));
  assert.equal((await scan()).changed, 1);
  await extractMetadata(store);
  assert.notEqual(photo(1).file_hash, photo(2).file_hash);
});
test('보관함에서 사라진 사진은 지우지 않고 표시한다', async (t) => {
  const { lib, store, scan, photo } = setup(t, [{ n: 1, utc: day }]);
  await scan();
  const empty = new FakeLibrary([]); t.after(() => empty.dispose());
  const r = store.applyScan(await new PhotosLibrarySource(empty.root).read(), () => { throw new Error('unused'); });
  assert.equal(r.missing, 1);
  assert.ok(photo(1).missing_since);
  await scan();
  assert.equal(photo(1).missing_since, null);
  assert.ok(lib.root);
});
test('장소·장면 라벨만 저장하고 인물·글자 분류는 버린다', async (t) => {
  const { store, scan } = setup(t, [{ n: 1, utc: day, labels: [[12, '대한민국'], [1600, '하이킹'], [1203, '비밀글자'], [1300, '이름']] }]);
  await scan();
  const rows = store.db.prepare('SELECT kind, value FROM photo_labels ORDER BY kind').all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ kind: 'activity', value: '하이킹' }, { kind: 'country', value: '대한민국' }]);
});
test('해시를 못 구한 채 원본이 내려간 사진은 다운로드 대기로 돌아간다', async (t) => {
  const { lib, store, scan, photo } = setup(t, [{ n: 1, utc: day }, { n: 2, utc: day }]);
  await scan();
  store.saveError(id(2), '읽기 실패', null);
  lib.removeOriginal(1); lib.removeOriginal(2);
  await scan(); store.retryErrors();
  assert.deepEqual([photo(1).metadata_status, photo(2).metadata_status], ['waiting_download', 'waiting_download']);
  assert.deepEqual(await extractMetadata(store), { done: 0, failed: 0 });
});
test('읽는 도중 파일이 모두 없어져도 멈추지 않고 그 사진만 실패로 남긴다', async (t) => {
  const { lib, store, scan, photo } = setup(t, [{ n: 1, utc: day }]);
  await scan(); lib.removeOriginal(1);
  assert.deepEqual(await extractMetadata(store), { done: 0, failed: 1 });
  assert.equal(photo(1).metadata_status, 'error');
});
test('해외에서 시간대를 바꾸지 않은 사진은 현지 날짜로 맞추고, 맞는 사진과 찍은 순간은 그대로 둔다', async (t) => {
  const SPAIN: [number, string][] = [[12, '스페인']], madrid = { lat: 40.41, lon: -3.7, labels: SPAIN }, evening = '2024-09-06T18:00:00Z';
  const { store, scan, photo } = setup(t, [
    { n: 1, utc: evening, ...madrid }, { n: 2, utc: evening, tz: 7200, ...madrid }, { n: 3, utc: '2024-09-06T19:00:00Z' }, { n: 4, utc: '2024-09-09T19:00:00Z' },
    { n: 5, utc: evening, lat: 28.1, lon: -15.4, labels: SPAIN }, { n: 6, utc: evening, tz: 3600, ...madrid }, { n: 7, utc: '2024-01-06T18:00:00Z', ...madrid }, { n: 8, utc: evening, lat: 1, lon: 1, labels: [[12, '모르는 나라']] }, { n: 9, utc: evening, ...madrid }]);
  await scan(); await extractMetadata(store);
  // 가짜 사진에는 EXIF 가 없어 촬영 시각이 적힌 것처럼 바꾼다. 9번은 시간대 없이 시각만 적는 폰이다.
  store.db.exec(`UPDATE photos SET date_source='exif_original', time_zoned=(photo_id<>'${id(9)}'), camera=CASE WHEN photo_id='${id(5)}' THEN '다른 폰' ELSE '폰' END`);
  store.correctTimes();
  const local = (n: number) => photo(n).captured_local;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(local), ['2024-09-06T20:00:00', '2024-09-06T20:00:00', '2024-09-06T21:00:00', '2024-09-10T04:00:00', '2024-09-06T19:00:00', '2024-09-06T20:00:00', '2024-01-06T19:00:00', '2024-09-07T03:00:00', '2024-09-07T03:00:00']);
  assert.deepEqual([photo(1).captured_date, photo(1).captured_at], ['2024-09-06', new Date(evening).toISOString()]);
  assert.deepEqual(store.correctTimes(), []);
  assert.equal((await scan()).changed, 0);
});
