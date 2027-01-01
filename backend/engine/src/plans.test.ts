import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test, type TestContext } from 'node:test';
import { SYNC } from '@photo-organizer/foundation';
import { readAlbums, readPhotos, Store } from '@photo-organizer/store';
import { resolveCaptureDate } from '@photo-organizer/library';
import { extractMetadata } from './metadata.ts';
import { PhotosLibrarySource } from '@photo-organizer/library';
import type { OriginalExporter } from './exporter.ts';
import { SyncPlans } from '@photo-organizer/store';
import { forgetLostFiles, runPlan } from './runner.ts';
import { FakeLibrary, id, PNG, type FakeAsset } from '@photo-organizer/library/testing';

const day = '2024-02-18T03:00:00Z';
const cloud = (n: number): FakeAsset => ({ n, utc: day, local: false });
const good: OriginalExporter = { async export(_, dir) { writeFileSync(join(dir, 'IMG.PNG'), PNG); writeFileSync(join(dir, 'IMG.MOV'), 'live'); } };
const broken: OriginalExporter = { async export() { throw new Error('오프라인'); } };

async function setup(t: TestContext, assets: FakeAsset[]) {
  const lib = new FakeLibrary(assets), store = new Store(':memory:'), out = mkdtempSync(join(tmpdir(), 'managed-'));
  t.after(() => { store.close(); lib.dispose(); rmSync(out, { recursive: true, force: true }); });
  const scan = async () => { store.applyScan(await new PhotosLibrarySource(lib.root).read(), (a) => resolveCaptureDate(a.capturedAtMs, a.tzOffsetSeconds)); await extractMetadata(store); };
  await scan();
  const plans = new SyncPlans(store), originals = join(out, 'Originals');
  const albumsDir = join(out, 'Albums');
  const tree = () => existsSync(albumsDir) ? [...new Set((readdirSync(albumsDir, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile()).map((f) => `${relative(albumsDir, f.parentPath)}:${Number(f.name.split('_')[2]!.slice(0, 8))}`))].sort() : [];
  const photo = (n: number) => store.db.prepare('SELECT * FROM photos WHERE photo_id=?').get(id(n)) as Record<string, string | null>;
  return { lib, store, scan, plans, originals, photo, albumsDir, tree, run: (p: number, e = good) => runPlan(plans, p, { stagingDir: join(out, 'staging'), albumsDir }, e) };
}

test('승인 전에는 실행되지 않고 파일도 생기지 않는다', async (t) => {
  const { plans, originals, run } = await setup(t, [{ n: 1, utc: day }]);
  const p = plans.propose(originals)!;
  await assert.rejects(run(p.planId), /승인되지 않아/);
  for (const typed of ['', 'y', 'ㅇㅇ', 'yes']) assert.throws(() => plans.approve(p.planId, typed));
  await assert.rejects(run(p.planId), /승인되지 않아/);
  assert.equal(existsSync(originals), false);
});
test('승인하면 복사·다운로드하고 원본은 그대로 둔다', async (t) => {
  const { lib, store, plans, originals, run, photo } = await setup(t, [{ n: 1, utc: day }, cloud(2)]);
  const before = lib.fingerprint(), p = plans.propose(originals)!;
  assert.deepEqual([p.copyCount, p.exportCount], [1, 1]);
  plans.approve(p.planId, SYNC.approvalWord);
  assert.deepEqual(await run(p.planId), { done: 2, failed: 0, stopped: false });
  assert.equal(plans.get(p.planId).status, 'done');
  assert.equal(lib.fingerprint(), before);
  assert.deepEqual(readFileSync(photo(1).managed_path!), PNG);
  assert.equal(readdirSync(dirname(photo(2).managed_path!)).filter((f) => f.endsWith('.mov')).length, 1);
  assert.equal(photo(2).metadata_status, 'pending');
  await extractMetadata(store);
  assert.equal(photo(2).metadata_status, 'done');
  assert.equal(plans.propose(originals), null);
});
test('승인은 그 계획에만 적용되고, 나중에 생긴 사진은 새 승인이 필요하다', async (t) => {
  const { plans, originals, run } = await setup(t, [{ n: 1, utc: day }, { n: 2, utc: day }]);
  const first = plans.propose(originals, 1)!;
  plans.approve(first.planId, SYNC.approvalWord);
  await run(first.planId);
  const second = plans.propose(originals)!;
  assert.equal(second.total, 1);
  await assert.rejects(run(second.planId), /승인되지 않아/);
});
test('연달아 실패하면 멈추고, 다시 실행하면 이어서 끝낸다', async (t) => {
  const count = SYNC.maxConsecutiveFailures + 2;
  const { plans, originals, run } = await setup(t, Array.from({ length: count }, (_, i) => cloud(i + 1)));
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  assert.deepEqual(await run(p.planId, broken), { done: 0, failed: SYNC.maxConsecutiveFailures, stopped: true });
  assert.equal((await run(p.planId)).done, count);
  assert.equal(plans.get(p.planId).status, 'done');
});
test('이미 있는 다른 파일을 덮어쓰지 않는다', async (t) => {
  const { store, plans, originals, run } = await setup(t, [{ n: 1, utc: day }]);
  const p = plans.propose(originals)!;
  const target = (store.db.prepare('SELECT target_path t FROM file_operations').get() as { t: string }).t;
  mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, '사용자 파일');
  plans.approve(p.planId, SYNC.approvalWord);
  assert.equal((await run(p.planId)).failed, 1);
  assert.equal(readFileSync(target, 'utf8'), '사용자 파일');
});
test('취소한 계획은 승인하거나 실행할 수 없다', async (t) => {
  const { plans, originals, run } = await setup(t, [{ n: 1, utc: day }]);
  const p = plans.propose(originals)!;
  plans.cancel(p.planId);
  assert.throws(() => plans.approve(p.planId, SYNC.approvalWord));
  await assert.rejects(run(p.planId));
});
test('iCloud 에서 사라져도 관리 폴더의 파일은 남는다', async (t) => {
  const { store, plans, originals, run, photo } = await setup(t, [{ n: 1, utc: day }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  await run(p.planId);
  store.applyScan({ assets: [], albums: [], otherAlbums: [], albumPaths: [], albumIds: [], albumItems: new Set() }, () => { throw new Error('unused'); });
  assert.ok(photo(1).missing_since);
  assert.ok(existsSync(photo(1).managed_path!));
});

test('관리 폴더는 iCloud 앨범과 같은 구조가 되고, 앨범을 옮기면 승인 후 따라간다', async (t) => {
  const { lib, scan, plans, originals, run, tree, photo } = await setup(t, [
    { n: 1, utc: day, albums: ['2024/2024 등산', '2024/2024 여행 일본'] }, { ...cloud(2), albums: ['2024/2024 전시'] }]);
  const first = plans.propose(originals)!;
  assert.deepEqual([first.addCount, first.removeCount], [3, 0]);
  plans.approve(first.planId, SYNC.approvalWord);
  await run(first.planId);
  assert.deepEqual(tree(), ['2024/2024 등산:1', '2024/2024 여행 일본:1', '2024/2024 전시:2']);

  lib.setAlbums({ 1: ['2024/2024 등산'], 2: ['2024/2024 등산'] });
  await scan();
  const second = plans.propose(originals)!;
  assert.deepEqual([second.total, second.addCount, second.removeCount], [0, 1, 2]);
  await assert.rejects(run(second.planId), /승인되지 않아/);
  assert.equal(tree().length, 3);
  plans.approve(second.planId, SYNC.approvalWord);
  await run(second.planId);
  assert.deepEqual(tree(), ['2024/2024 등산:1', '2024/2024 등산:2']);
  assert.ok(existsSync(photo(2).managed_path!));
  assert.equal(plans.propose(originals), null);
});
test('연도 폴더 밖의 앨범과 빈 앨범은 사진 앱 순서로 보이지만 동기화하지 않는다', async (t) => {
  const { lib, store, scan, plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day }, { n: 2, utc: day }]);
  lib.setAlbums({ 1: ['2024/2024 등산', '가족/제주'], 2: ['고른 사진', '2024/2024 전시'] });
  lib.addEmptyAlbum('빈 앨범'); lib.moveAlbumFirst('고른 사진'); lib.moveAlbumFirst('2024/2024 전시'); await scan();
  assert.deepEqual(readAlbums(store).map((a) => [a.path, a.count]), [['고른 사진', 1], ['2024/2024 전시', 1], ['2024/2024 등산', 1], ['가족/제주', 1], ['빈 앨범', 0]]);
  assert.deepEqual(readPhotos(store, { album: '고른 사진', offset: 0 }).items.map((p) => p.id), [id(2)]);
  lib.sortByCreated('2024'); await scan();
  assert.deepEqual(readAlbums(store).slice(1, 3).map((a) => a.path), ['2024/2024 등산', '2024/2024 전시']);
  const p = plans.propose(originals)!; plans.approve(p.planId, SYNC.approvalWord); await run(p.planId);
  assert.deepEqual(tree(), ['2024/2024 등산:1', '2024/2024 전시:2']);
  assert.equal(plans.propose(originals), null);
  lib.hide(2); await scan();
  assert.equal(readAlbums(store)[0]!.count, 0);
});
test('연도 폴더를 못 찾으면 폴더를 비우지 않는다', async (t) => {
  const { lib, scan, plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day, albums: ['2024/2024 등산'] }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  await run(p.planId);
  lib.setAlbums({ 1: ['2024/2024 등산'] }, ['다른 폴더']);
  await scan();
  assert.equal(plans.propose(originals), null);
  assert.equal(tree().length, 1);
});
test('앨범 폴더에서 사용자가 고친 파일은 지우지 않는다', async (t) => {
  const { lib, scan, plans, originals, run, tree, albumsDir } = await setup(t, [{ n: 1, utc: day, albums: ['2024/2024 등산'] }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  await run(p.planId);
  const dir = join(albumsDir, '2024/2024 등산');
  writeFileSync(join(dir, readdirSync(dir)[0]!), '편집함');
  lib.setAlbums({ 1: ['2024/2024 전시'] });
  await scan();
  const q = plans.propose(originals)!;
  plans.approve(q.planId, SYNC.approvalWord);
  assert.equal((await run(q.planId)).failed, 1);
  assert.deepEqual(tree(), ['2024/2024 등산:1', '2024/2024 전시:1']);
});
test('EXIF 를 못 읽는 파일도 해시가 있으면 계획에 들어간다', async (t) => {
  const { lib, scan, store, plans, originals, photo } = await setup(t, [{ n: 1, utc: day }]);
  lib.writeOriginal(1, Buffer.from('사진이 아닌 내용')); await scan();
  store.saveError(id(1), 'EXIF 를 읽을 수 없음', photo(1).file_hash!);
  assert.equal(photo(1).metadata_status, 'error');
  assert.equal(plans.propose(originals)?.copyCount, 1);
});
test('시험할 사진 수는 앨범 폴더 변경에도 적용된다', async (t) => {
  const { lib, scan, plans, originals, run } = await setup(t, [1, 2, 3].map((n) => ({ n, utc: day, albums: ['2024/2024 등산'] })));
  const all = plans.propose(originals)!;
  plans.approve(all.planId, SYNC.approvalWord); await run(all.planId);
  lib.setAlbums({ 1: ['2024/2024 전시'], 2: ['2024/2024 전시'], 3: ['2024/2024 전시'] }); await scan();
  const trial = plans.propose(originals, 1)!;
  assert.deepEqual([trial.total, trial.addCount, trial.removeCount], [0, 1, 1]);
  const rest = plans.propose(originals)!;
  assert.deepEqual([rest.addCount, rest.removeCount], [2, 2]);
});
test('실패한 이유를 계획에서 볼 수 있다', async (t) => {
  const { plans, originals, run } = await setup(t, [cloud(1), cloud(2)]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  await run(p.planId, broken);
  assert.deepEqual(plans.get(p.planId).failures, [{ message: '오프라인', count: 2 }]);
  await run(p.planId);
  assert.deepEqual(plans.get(p.planId).failures, []);
});
test('계획을 만든 뒤 가린 사진은 복사하지 않는다', async (t) => {
  const { lib, scan, plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day, albums: ['2024/2024 등산'] }, { n: 2, utc: day }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  lib.hide(1); await scan();
  assert.equal((await run(p.planId)).done, 1);
  assert.deepEqual(tree(), []);
  assert.equal(plans.get(p.planId).status, 'done');
});
test('앨범 이름의 대소문자만 바꿔도 복제본이 남는다', async (t) => {
  const { lib, scan, plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day, albums: ['2024/Trip'] }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord); await run(p.planId);
  lib.setAlbums({ 1: ['2024/trip'] }); await scan();
  const q = plans.propose(originals)!;
  plans.approve(q.planId, SYNC.approvalWord); await run(q.planId);
  assert.deepEqual(tree(), ['2024/trip:1']);
});
test('대소문자만 다른 두 앨범은 한 폴더로 합쳐 한쪽에서 빼도 지우지 않는다', async (t) => {
  const { lib, scan, plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day, albums: ['2024/Trip', '2024/trip'] }]);
  const p = plans.propose(originals)!;
  assert.equal(p.addCount, 1);
  plans.approve(p.planId, SYNC.approvalWord); await run(p.planId);
  lib.setAlbums({ 1: ['2024/Trip'] }); await scan();
  assert.equal(plans.propose(originals), null);
  assert.equal(tree().length, 1);
});
test('복사할 원본이 내려갔으면 다운로드로 바꾸고, 복사 실패가 이어져도 나머지를 처리한다', async (t) => {
  const many = SYNC.maxConsecutiveFailures + 1;
  const { lib, scan, plans, originals, run } = await setup(t, Array.from({ length: many + 1 }, (_, i) => ({ n: i + 1, utc: day })));
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  for (let n = 1; n <= many; n++) lib.removeOriginal(n);
  assert.deepEqual(await run(p.planId), { done: 1, failed: many, stopped: false });
  await scan();
  assert.equal((await run(p.planId)).done, many);
});
test('라이브 포토의 동영상이 Mac 에 없으면 받아 오고, 못 받으면 저장됨으로 보지 않는다', async (t) => {
  const { plans, originals, run, photo } = await setup(t, [{ n: 1, utc: day, live: true }]);
  const p = plans.propose(originals)!;
  assert.equal(p.exportCount, 1);
  plans.approve(p.planId, SYNC.approvalWord);
  const still: OriginalExporter = { async export(_, dir) { writeFileSync(join(dir, 'IMG.PNG'), PNG); } };
  assert.equal((await run(p.planId, still)).failed, 1);
  assert.equal(photo(1).managed_path, null);
  assert.equal((await run(p.planId)).done, 1);
});
test('계획을 만든 뒤 내용이 바뀐 원본은 복사하지 않는다', async (t) => {
  const { lib, scan, plans, originals, run, photo } = await setup(t, [{ n: 1, utc: day }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  lib.writeOriginal(1, Buffer.concat([PNG, Buffer.from([0])])); await scan();
  assert.equal((await run(p.planId)).failed, 1);
  assert.equal(photo(1).managed_path, null);
});
const still: OriginalExporter = { async export(_, dir) { writeFileSync(join(dir, 'IMG.PNG'), PNG); } };
/** 사진 99 만 늘 실패해서 계획이 끝나지 않게 한다. */
const stuck: FakeAsset = { ...cloud(99), live: true };
test('받지 못하는 라이브 포토가 이어져도 앨범 정리는 끝낸다', async (t) => {
  const bad = Array.from({ length: SYNC.maxConsecutiveFailures + 1 }, (_, i): FakeAsset => ({ ...cloud(i + 10), live: true }));
  const { plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day, albums: ['2024/2024 등산'] }, ...bad]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  assert.deepEqual(await run(p.planId, still), { done: 2, failed: bad.length, stopped: false });
  assert.deepEqual(tree(), ['2024/2024 등산:1']);
});
test('사진 앱이 응답하지 않아 멈춰도 이미 받은 사진의 앨범은 정리한다', async (t) => {
  const { plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day, albums: ['2024/2024 등산'] }, ...Array.from({ length: SYNC.maxConsecutiveFailures }, (_, i) => cloud(i + 10))]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  assert.equal((await run(p.planId, broken)).stopped, true);
  assert.equal(tree().length, 1);
});
test('끝나지 않은 계획이 있어도 이미 넣은 사진의 앨범 변경은 새 계획에 들어가고, 이름의 대소문자만 바꿔도 지워지지 않는다', async (t) => {
  const { lib, scan, plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day, albums: ['2024/Trip'] }, stuck]);
  const first = plans.propose(originals)!;
  plans.approve(first.planId, SYNC.approvalWord); await run(first.planId, still);
  lib.setAlbums({ 1: ['2024/trip'] }); await scan();
  const second = plans.propose(originals)!;
  assert.deepEqual([second.addCount, second.removeCount], [1, 1]);
  plans.approve(second.planId, SYNC.approvalWord); await run(second.planId, still);
  plans.cancel(first.planId);
  const third = plans.propose(originals);
  if (third) { plans.approve(third.planId, SYNC.approvalWord); await run(third.planId, still); }
  assert.equal(tree().length, 1);
});
test('대소문자만 다른 폴더가 둘 다 기록돼 있으면 빼더라도 같은 파일을 지우지 않는다', async (t) => {
  const { lib, scan, plans, originals, run, tree } = await setup(t, [{ n: 1, utc: day, albums: ['2024/Trip'] }]);
  const first = plans.propose(originals)!;
  lib.setAlbums({ 1: ['2024/trip'] }); await scan();
  const ready = plans.propose(originals); assert.equal(ready, null); // 사진이 아직 첫 계획에 있다.
  plans.approve(first.planId, SYNC.approvalWord); await run(first.planId);
  plans.store.db.prepare('INSERT INTO album_files SELECT photo_id, album_path FROM album_entries').run();
  const last = plans.propose(originals)!;
  assert.deepEqual([last.addCount, last.removeCount], [0, 1]);
  plans.approve(last.planId, SYNC.approvalWord); await run(last.planId);
  assert.equal(tree().length, 1);
});
test('라이브 포토의 동영상만 사라져도 다시 받고, 앨범 복제본이 사라지면 다시 넣는다', async (t) => {
  const { store, plans, originals, run, photo, albumsDir, tree } = await setup(t, [{ ...cloud(1), live: true, albums: ['2024/2024 등산'] }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord); await run(p.planId);
  rmSync(JSON.parse(photo(1).managed_extras!)[0]); rmSync(albumsDir, { recursive: true });
  await forgetLostFiles(store, albumsDir);
  const q = plans.propose(originals)!;
  assert.deepEqual([q.total, q.addCount], [1, 1]);
  plans.approve(q.planId, SYNC.approvalWord); await run(q.planId);
  assert.equal(tree().length, 1);
});
test('계획 뒤에 원본이 Mac 에 내려와도 저장한다', async (t) => {
  const { lib, scan, plans, originals, run, photo } = await setup(t, [cloud(1)]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord);
  lib.writeOriginal(1); await scan();
  assert.equal((await run(p.planId, broken)).done, 1);
  assert.ok(photo(1).managed_path);
});
test('다시 받는 원본은 날짜가 바뀌어도 전과 같은 이름을 쓴다', async (t) => {
  const { store, plans, originals, run, photo, albumsDir } = await setup(t, [{ n: 1, utc: day, albums: ['2024/2024 등산'] }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord); await run(p.planId);
  const before = photo(1).managed_path!;
  rmSync(before); await forgetLostFiles(store, albumsDir);
  store.db.prepare("UPDATE photos SET captured_local='2024-02-19T00:00:00'").run();
  const q = plans.propose(originals)!;
  assert.deepEqual([q.total, q.addCount], [1, 0]); // 앨범 복제본은 그대로 있다.
  plans.approve(q.planId, SYNC.approvalWord); await run(q.planId);
  assert.equal(photo(1).managed_path, before);
});
test('원본이 사라져 못 한 앨범 작업은 이유를 남긴다', async (t) => {
  const { lib, scan, store, plans, originals, run, photo, albumsDir } = await setup(t, [{ n: 1, utc: day }]);
  const p = plans.propose(originals)!;
  plans.approve(p.planId, SYNC.approvalWord); await run(p.planId);
  lib.setAlbums({ 1: ['2024/2024 등산'] }); await scan();
  const q = plans.propose(originals)!;
  plans.approve(q.planId, SYNC.approvalWord);
  rmSync(photo(1).managed_path!); await forgetLostFiles(store, albumsDir);
  assert.equal((await run(q.planId)).failed, 1);
  assert.equal(plans.get(q.planId).failures.length, 1);
});
