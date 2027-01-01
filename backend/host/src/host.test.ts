import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { describeSchedule, nextRun, SCHEDULE_FAILED, type EventInfo, type PlanSummary, type ScheduleInfo, type ScheduleRule } from '@photo-organizer/api';
import type { AlbumRequest, AlbumResult, AlbumWriter } from '@photo-organizer/engine';
import { ENV, GATEWAY, LIBRARY, SYNC } from '@photo-organizer/foundation';
import { Schedules } from '@photo-organizer/store';
import { FakeLibrary, id, type FakeAsset } from '@photo-organizer/library/testing';
import type { ApprovalRequest, Confirm } from './confirm.ts';
import { startGateway } from './gateway.ts';
import { withLock } from './lock.ts';
import { Host } from './host.ts';
import { resolvePaths } from './paths.ts';

const assets: FakeAsset[] = [{ n: 1, utc: '2024-02-18T03:00:00Z', albums: ['2024/2024 등산'] }, { n: 2, utc: '2024-02-19T03:00:00Z', hidden: true }];
function setup(t: TestContext, confirm: Confirm, albums: AlbumWriter = { add: async () => { throw new Error('unused'); } }, photos = assets, quickSync = false) {
  const lib = new FakeLibrary(photos, { thumbnails: true }), data = mkdtempSync(join(tmpdir(), 'host-'));
  const paths = resolvePaths({ [ENV.library]: lib.root, [ENV.dataDir]: data });
  const open = () => new Host({ paths, confirm, albums, quickSync, albumSettleMs: 1, exporter: { export: async () => { throw new Error('unused'); } } });
  const host = open();
  t.after(async () => { await host.close(); lib.dispose(); rmSync(data, { recursive: true, force: true }); });
  const ok = async (name: string, args: unknown = {}) => { const r = await host.handle(name, args); assert.ok(r.ok, r.ok ? '' : r.message); return r.value; };
  return { host, paths, ok, open, data, lib };
}

test('승인 창에서 승인을 눌러야만 동기화한다', async (t) => {
  let answer = '';
  const shown: ApprovalRequest[] = [];
  const { host, paths, ok } = setup(t, async (request) => { shown.push(request); return answer; });
  await ok('collect'); await host.idle();
  const { planId } = await ok('createPlan') as PlanSummary;
  assert.equal((await host.handle('resumePlan', { planId })).ok, false);
  for (answer of ['취소', '']) { await ok('requestApproval', { planId }); await host.idle(); assert.equal(host.job.last?.ok, false); }
  assert.equal(existsSync(paths.originalsDir), false);
  answer = SYNC.approvalWord;
  await ok('requestApproval', { planId }); await host.idle();
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.equal(((await ok('listPlans')) as PlanSummary[])[0]?.status, 'done');
  assert.ok(existsSync(paths.originalsDir));
  assert.equal(shown.length, 3);
  assert.match(shown[2]?.details[0] ?? '', /사진 1개/);
});
test('모르는 명령과 잘못된 값을 거절한다', async (t) => {
  const { host } = setup(t, async () => '');
  for (const [name, args] of [['approve', {}], ['toString', {}], ['requestApproval', {}], ['requestApproval', { planId: 1, typed: SYNC.approvalWord }], ['listPhotos', { offset: -1 }]] as const)
    assert.equal((await host.handle(name, args)).ok, false, name);
});
test('작업은 창이나 프로그램이 달라도 한 번에 하나만 한다', async (t) => {
  let release = (_: string) => {};
  const { host, ok, open } = setup(t, () => new Promise((r) => { release = r; }));
  await ok('collect'); await host.idle();
  const { planId } = await ok('createPlan') as PlanSummary;
  await ok('requestApproval', { planId });
  assert.equal((await host.handle('collect', {})).ok, false);
  const other = open();
  await other.handle('collect', {}); await other.idle();
  assert.match(other.job.last?.message ?? '', /진행 중/);
  release(''); await host.idle();
  await other.handle('collect', {}); await other.idle();
  assert.equal(other.job.last?.ok, true);
  await other.close();
});
test('데이터 폴더를 사진 보관함 안에 둘 수 없다', () => {
  assert.throws(() => resolvePaths({ [ENV.library]: '/lib', [ENV.dataDir]: '/lib/data' }, '/home'));
});
test('게이트웨이는 토큰·주소·사이트를 확인하고, 가려진 사진은 내주지 않는다', async (t) => {
  const { host, ok, data } = setup(t, async () => '');
  await ok('collect'); await host.idle();
  writeFileSync(join(data, 'index.html'), 'page');
  const gateway = await startGateway(host, { token: 'secret', staticDir: data, port: 0 });
  t.after(() => gateway.close());
  const send = (path: string, { method = 'GET', headers = {}, body = '' }: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new Promise<{ status: number; text: string }>((done, fail) => {
      const req = request(gateway.url, { path, method, headers }, (res) => { let text = ''; res.on('data', (d) => (text += d)); res.on('end', () => done({ status: res.statusCode!, text })); });
      req.on('error', fail); req.end(body);
    });
  const auth = { Authorization: 'Bearer secret' }, body = JSON.stringify({ name: 'getOverview', args: {} });
  const good = await send(GATEWAY.callPath, { method: 'POST', headers: auth, body });
  assert.equal(JSON.parse(good.text).value.total, 1);
  assert.equal((await send(GATEWAY.callPath, { method: 'POST', body })).status, 401);
  assert.equal((await send(GATEWAY.callPath, { method: 'POST', headers: { ...auth, Origin: 'https://example.com' }, body })).status, 403);
  assert.equal((await send('/', { headers: { Host: 'example.com' } })).status, 403);
  assert.equal((await send('/')).text, 'page');
  assert.equal((await send('/%2e%2e/%2e%2e/etc/passwd')).status, 404);
  assert.equal((await send(GATEWAY.thumbnailPath + id(1), { headers: auth })).status, 200);
  assert.equal((await send(GATEWAY.thumbnailPath + id(1))).status, 401);
  assert.equal((await send(GATEWAY.thumbnailPath + id(2), { headers: auth })).status, 404);
});
test('다른 프로그램이 실행 중인 계획은 취소할 수 없다', async (t) => {
  let release = (_: string) => {};
  const { host, ok, open } = setup(t, () => new Promise((r) => { release = r; }));
  await ok('collect'); await host.idle();
  const { planId } = await ok('createPlan') as PlanSummary;
  await ok('requestApproval', { planId });
  const other = open();
  const refused = await other.handle('cancelPlan', { planId });
  release(''); await host.idle();
  assert.equal(refused.ok, false);
  assert.equal((await other.handle('cancelPlan', { planId })).ok, true);
  await other.close();
});
test('일부가 실패한 동기화는 성공으로 알리지 않는다', async (t) => {
  const { host, ok, paths } = setup(t, async () => SYNC.approvalWord);
  await ok('collect'); await host.idle();
  const { planId } = await ok('createPlan') as PlanSummary;
  mkdirSync(paths.dataDir, { recursive: true }); writeFileSync(paths.originalsDir, '폴더를 만들 수 없게 막는 파일');
  await ok('requestApproval', { planId }); await host.idle();
  assert.equal(host.job.last?.ok, false);
  assert.match(host.job.last?.message ?? '', /실패 [1-9]/);
});
test('작업하던 프로그램이 강제로 꺼져도 잠금이 남지 않는다', async (t) => {
  const { host, ok, paths } = setup(t, async () => '');
  const code = `const { withLock } = await import(${JSON.stringify(new URL('./lock.ts', import.meta.url).href)}); await withLock(${JSON.stringify(paths.lockFile)}, () => new Promise((r) => { console.log('locked'); setTimeout(r, 60000); }));`;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code]);
  await new Promise((r) => child.stdout.once('data', r));
  assert.equal((await host.handle('cancelPlan', { planId: 1 }) as { message: string }).message, '다른 창이나 프로그램에서 작업이 진행 중입니다.');
  await new Promise((r) => { child.once('exit', r); child.kill('SIGKILL'); });
  await ok('collect'); await host.idle();
  assert.equal(host.job.last?.ok, true);
});
test('심볼릭 링크나 대소문자로 돌려도 보관함 안에는 데이터를 둘 수 없다', (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'paths-'))), library = join(dir, 'Lib'), link = join(dir, 'link');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(library); symlinkSync(library, link);
  for (const data of [join(link, 'x/y'), join(dir, 'lib/data'), library])
    assert.throws(() => resolvePaths({ [ENV.library]: library, [ENV.dataDir]: data }), /보관함 안에/);
  assert.ok(resolvePaths({ [ENV.library]: library, [ENV.dataDir]: join(dir, 'Library-data') }));
});
test('확정한 사건만, 승인한 뒤에만 사진 앱 앨범으로 더하고 두 번 넣지 않는다', async (t) => {
  let answer = '취소';
  const calls: AlbumRequest[] = [];
  const { host, ok } = setup(t, async () => answer, { add: async (request) => { calls.push(request); return { taken: false, albumId: 'A1', missing: [] }; } });
  await ok('collect'); await host.idle(); await ok('analyze'); await host.idle();
  assert.equal((await host.handle('exportAlbums', {})).ok, false); // 확정한 사건이 없다
  const events = await ok('listEvents') as EventInfo[];
  await ok('setEventStatus', { eventIds: events.map((e) => e.eventId), status: 'confirmed' });
  await ok('exportAlbums'); await host.idle();
  assert.deepEqual([host.job.last?.ok, calls.length], [false, 0]);
  answer = SYNC.approvalWord;
  await ok('exportAlbums'); await host.idle();
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.deepEqual(calls, [{ path: ['2024', '일상', '02월'], albumId: null, photoIds: [id(1)] }]);
  assert.equal((await host.handle('exportAlbums', {})).ok, false);
});
test('사진을 찾지 못하거나 사용자가 만든 같은 이름의 앨범이 있으면 넣은 것으로 기록하지 않고 알린다', async (t) => {
  let result: AlbumResult = { taken: false, albumId: null, missing: [id(1)] };
  const { host, ok } = setup(t, async () => SYNC.approvalWord, { add: async () => result });
  await ok('collect'); await host.idle(); await ok('analyze'); await host.idle();
  await ok('setEventStatus', { eventIds: (await ok('listEvents') as EventInfo[]).map((e) => e.eventId), status: 'confirmed' });
  const run = async () => { await ok('exportAlbums'); await host.idle(); return host.job.last!; };
  const left = async () => (await ok('getClassification') as { newAlbums: { photos: number } }).newAlbums.photos;
  assert.equal((await run()).ok, false);
  result = { taken: true };
  const last = await run();
  assert.equal(last.ok, false); assert.match(last.message, /2024\/일상\/02월/);
  result = { taken: false, albumId: 'A1', missing: [id(1)] };
  assert.match((await run()).message, /찾지 못한 1장/);
  assert.equal(await left(), 1);
});
/** 위치가 있어 자동 분류 후보가 되는 사진 */
const located: FakeAsset[] = [{ ...assets[0]!, lat: 37, lon: 127 }];
/** 넣은 사진이 실제로 보관함에 나타나는 가짜 사진 앱. saves 가 false 면 저장이 늦는 상황이다. */
function fakePhotosApp(state: { lib?: FakeLibrary; saves: boolean }, calls: AlbumRequest[]): AlbumWriter {
  const uuid = (path: string) => Buffer.from(path).toString('hex');
  return { add: async (request) => {
    calls.push(request);
    const path = request.path.join('/');
    if (state.saves) {
      state.lib!.setAlbums({ 1: ['2024/2024 등산', path] });
      const db = new DatabaseSync(join(state.lib!.root, LIBRARY.mainDb));
      db.prepare('UPDATE ZGENERICALBUM SET ZUUID=? WHERE ZUUID=?').run(uuid(path), `album:${path}`); db.close();
    }
    return { taken: false, albumId: `${uuid(path)}/L0/040`, missing: [] };
  } };
}
test('새 사진 동기화는 승인 두 번으로 앨범과 폴더까지 맞추고, 다시 누르면 아무것도 하지 않는다', async (t) => {
  const state: { lib?: FakeLibrary; saves: boolean } = { saves: true }, calls: AlbumRequest[] = [], shown: ApprovalRequest[] = [];
  const { host, ok, paths, lib } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; }, fakePhotosApp(state, calls), located);
  state.lib = lib;
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.deepEqual([shown.length, calls.length], [2, 1]);
  assert.match(shown[0]!.details[0]!, /후보 1개 확정/);
  assert.ok(existsSync(join(paths.albumsDir, '2024/일상/02월')));
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.deepEqual([shown.length, calls.length], [2, 1]);
});
test('새 사진 동기화에서 거절하면 확정도 계획도 남기지 않는다', async (t) => {
  const state: { lib?: FakeLibrary; saves: boolean } = { saves: true }, calls: AlbumRequest[] = [], answers = ['취소', SYNC.approvalWord, '취소'];
  const { host, ok, paths, lib } = setup(t, async () => answers.shift()!, fakePhotosApp(state, calls), located);
  state.lib = lib;
  await ok('syncNew'); await host.idle();
  assert.deepEqual([host.job.last?.ok, calls.length, (await ok('listPlans') as PlanSummary[]).length], [false, 0, 0]);
  assert.deepEqual((await ok('listEvents') as EventInfo[]).map((e) => e.status), ['candidate']);
  await ok('syncNew'); await host.idle();
  assert.deepEqual([host.job.last?.ok, calls.length], [false, 1]);
  assert.deepEqual((await ok('listPlans') as PlanSummary[]).map((p) => p.status), ['cancelled']);
  assert.equal(existsSync(paths.originalsDir), false);
});
test('사진 앱 저장이 늦으면 방금 만든 앨범의 기록을 지우지 않고 멈춘다', async (t) => {
  const calls: AlbumRequest[] = [], state: { lib?: FakeLibrary; saves: boolean } = { saves: false };
  const { host, ok, paths, lib } = setup(t, async () => SYNC.approvalWord, fakePhotosApp(state, calls), located);
  state.lib = lib;
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, false); assert.match(host.job.last?.message ?? '', /아직 저장하는 중/);
  const db = new DatabaseSync(paths.databaseFile);
  t.after(() => db.close());
  assert.equal((db.prepare('SELECT COUNT(*) n FROM app_albums').get() as { n: number }).n, 1);
  assert.equal((await ok('listPlans') as PlanSummary[]).length, 0);
  // 저장되기 전에 다시 눌러도 기록이 남아 같은 사진을 또 넣지 않는다.
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.equal(calls.length, 1);
});
test('새 사진 동기화는 신뢰도가 낮은 사건을 확정하지 않고 알린다', async (t) => {
  const calls: AlbumRequest[] = [], shown: ApprovalRequest[] = [];
  const { host, ok } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; }, fakePhotosApp({ saves: true }, calls));
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.match(host.job.last?.message ?? '', /직접 확인할 사건 1개/);
  assert.deepEqual([shown.length, calls.length], [1, 0]);
  assert.match(shown[0]!.question, /동기화 계획/);
  assert.deepEqual((await ok('listEvents') as EventInfo[]).map((e) => e.status), ['candidate']);
});
test('승인 창이 떠 있는 동안 다른 프로그램에서 보류한 사건은 확정하지 않는다', async (t) => {
  const calls: AlbumRequest[] = [];
  let other: Host | undefined;
  const { host, ok, open } = setup(t, async ({ question }) => {
    if (/앨범/.test(question)) {
      const events = (await other!.handle('listEvents', {}) as { value: EventInfo[] }).value;
      assert.ok((await other!.handle('setEventStatus', { eventIds: events.map((e) => e.eventId), status: 'held' })).ok);
    }
    return SYNC.approvalWord;
  }, fakePhotosApp({ saves: true }, calls), located);
  other = open(); t.after(() => other!.close());
  await ok('syncNew'); await host.idle();
  assert.deepEqual((await ok('listEvents') as EventInfo[]).map((e) => e.status), ['held']);
  assert.equal(calls.length, 0); assert.match(host.job.last?.message ?? '', /바뀐 사건 1개/);
});
test('프로그램이 꺼져 승인 대기로 남은 계획도 다시 묻는다', async (t) => {
  const shown: ApprovalRequest[] = [];
  const { host, ok } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; });
  await ok('collect'); await host.idle(); await ok('createPlan');
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.equal(shown.length, 1);
  assert.deepEqual((await ok('listPlans') as PlanSummary[]).map((p) => p.status), ['done']);
});
test('사용자가 만든 같은 이름의 앨범에는 넣지 않고, 매번 승인을 묻지도 않는다', async (t) => {
  const calls: AlbumRequest[] = [], shown: ApprovalRequest[] = [];
  const photos: FakeAsset[] = [located[0]!, { n: 3, utc: '2023-05-01T03:00:00Z', albums: ['2024/일상/02월'] }];
  const { host, ok } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; }, fakePhotosApp({ saves: true }, calls), photos);
  await ok('collect'); await host.idle(); await ok('analyze'); await host.idle();
  const mine = (await ok('listEvents') as EventInfo[]).filter((e) => e.startDate?.startsWith('2024'));
  await ok('setEventStatus', { eventIds: mine.map((e) => e.eventId), status: 'confirmed' });
  for (let i = 0; i < 2; i++) { await ok('syncNew'); await host.idle(); assert.match(host.job.last?.message ?? '', /만들지 않은 같은 이름/); }
  assert.equal(calls.length, 0);
  assert.ok(shown.every((r) => /동기화 계획/.test(r.question)));
});
test('확인 창 생략은 Mac 앱에서 승인해야 켜지고, 켜면 더하기만 하는 동기화는 묻지 않는다', async (t) => {
  const state: { lib?: FakeLibrary; saves: boolean } = { saves: true }, calls: AlbumRequest[] = [], shown: ApprovalRequest[] = [];
  let answer = '취소';
  const { host, ok, paths, lib } = setup(t, async (r) => { shown.push(r); return answer; }, fakePhotosApp(state, calls), located, true);
  state.lib = lib;
  await ok('setQuickSync', { on: true }); await host.idle();
  assert.deepEqual(await ok('getQuickSync'), { available: true, on: false });
  answer = SYNC.approvalWord;
  await ok('setQuickSync', { on: true }); await host.idle();
  assert.deepEqual(await ok('getQuickSync'), { available: true, on: true });
  answer = '취소'; shown.length = 0;
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.deepEqual([shown.length, calls.length], [0, 1]);
  assert.match(host.job.last?.message ?? '', /확인 창 없이 사건 1개/);
  assert.ok(existsSync(join(paths.albumsDir, '2024/일상/02월')));
  // 앨범에서 빠진 사진이 생기면 폴더에서 빼는 계획이 되므로 묻는다.
  lib.setAlbums({ 1: ['2024/일상/02월'] });
  const db = new DatabaseSync(join(lib.root, LIBRARY.mainDb));
  db.prepare('UPDATE ZGENERICALBUM SET ZUUID=? WHERE ZUUID=?').run(Buffer.from('2024/일상/02월').toString('hex'), 'album:2024/일상/02월'); db.close();
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, false); assert.equal(shown.length, 1); assert.match(shown[0]!.question, /동기화 계획/);
  await ok('setQuickSync', { on: false });
  assert.deepEqual(await ok('getQuickSync'), { available: true, on: false }); assert.match(host.job.last?.message ?? '', /껐습니다/);
});
test('웹과 CLI 는 켤 수도 생략할 수도 없다', async (t) => {
  const shown: ApprovalRequest[] = [];
  const { host, ok, paths } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; }, fakePhotosApp({ saves: true }, []));
  assert.equal((await host.handle('setQuickSync', { on: true })).ok, false);
  const db = new DatabaseSync(paths.databaseFile); db.prepare("INSERT INTO settings VALUES ('quickSync','on')").run(); db.close();
  assert.deepEqual(await ok('getQuickSync'), { available: false, on: true });
  await ok('syncNew'); await host.idle();
  assert.equal(shown.length, 1, '웹은 켜져 있어도 묻는다');
});
test('생략을 켠 Mac 앱도 꺼지기 전에 남은 계획은 다시 묻는다', async (t) => {
  const shown: ApprovalRequest[] = [];
  const { host, ok } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; }, undefined, assets, true);
  await ok('setQuickSync', { on: true }); await host.idle();
  await ok('collect'); await host.idle(); await ok('createPlan'); shown.length = 0;
  await ok('syncNew'); await host.idle();
  assert.equal(shown.length, 1);
});
test('생략으로 승인한 계획이 중단되면 웹과 CLI 는 다시 묻고, 도중에 끄면 그 뒤는 묻는다', async (t) => {
  const state: { lib?: FakeLibrary; saves: boolean } = { saves: true }, shown: ApprovalRequest[] = [], photosApp = fakePhotosApp(state, []);
  let during = () => {}, answer: string = SYNC.approvalWord;
  const remote: FakeAsset = { ...located[0]!, local: false };
  const { host, ok, paths, lib } = setup(t, async (r) => { shown.push(r); return answer; }, { add: async (r) => { during(); return photosApp.add(r); } }, [remote], true);
  state.lib = lib;
  await ok('setQuickSync', { on: true }); await host.idle(); shown.length = 0;
  await ok('syncNew'); await host.idle(); // 가짜 내보내기가 실패해 승인된 계획이 남는다.
  assert.deepEqual([host.job.last?.ok, shown.length], [false, 0]);
  const plan = (await ok('listPlans') as PlanSummary[])[0]!;
  assert.equal(plan.status, 'approved');
  const web = new Host({ paths, confirm: async (r) => { shown.push(r); return answer; }, albums: photosApp, exporter: { export: async () => { throw new Error('unused'); } } });
  t.after(() => web.close());
  answer = '취소';
  await web.handle('resumePlan', { planId: plan.planId }); await web.idle();
  assert.equal(shown.length, 1); assert.match(web.job.last?.message ?? '', /승인하지 않았습니다/);
  await ok('cancelPlan', { planId: plan.planId });
  // 앨범에 넣는 도중에 끈다.
  const db = new DatabaseSync(paths.databaseFile); db.exec('DELETE FROM app_album_items'); db.close();
  let turnedOff = false;
  during = () => { void host.handle('setQuickSync', { on: false }).then((r) => { turnedOff = r.ok; }); };
  shown.length = 0;
  await ok('syncNew'); await host.idle();
  assert.equal(turnedOff, true); assert.equal(shown.length, 1); assert.match(shown[0]!.question, /동기화 계획/);
});
const RULE: ScheduleRule = { action: 'check', every: 'hours', hours: 3, days: [1], time: '21:00', on: true };
const later = (hours: number) => new Date(Date.now() + hours * 3_600_000);
test('읽고 분류만 하는 예약은 때가 됐을 때만 돌고, 앨범과 폴더는 건드리지 않는다', async (t) => {
  const shown: ApprovalRequest[] = [], notes: string[] = [];
  const { host, ok, paths } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; });
  await ok('saveSchedule', { rule: RULE });
  const run = (at: Date) => host.runDueSchedule((m) => notes.push(m), at);
  await run(later(2)); assert.equal(((await ok('listSchedules')) as ScheduleInfo[])[0]!.lastAt, null);
  await run(later(10)); // 여러 번 놓쳤어도 한 번만 돈다.
  await run(later(10));
  const [item] = await ok('listSchedules') as ScheduleInfo[];
  assert.equal(item!.lastOk, true, item!.lastMessage ?? ''); assert.match(item!.lastMessage!, /새 사진 1장/);
  assert.ok(Date.parse(item!.nextAt!) > later(12.9).getTime());
  await run(later(14)); // 새 사진이 없으면 알리지 않는다.
  assert.deepEqual([notes.length, shown.length, existsSync(paths.originalsDir)], [1, 0, false]);
  assert.deepEqual((await ok('listEvents') as EventInfo[]).map((e) => e.status), ['candidate']);
});
test('예약한 동기화는 확인 창 생략을 켰어도 묻고, 거절하면 아무것도 바꾸지 않는다', async (t) => {
  const calls: AlbumRequest[] = [], shown: ApprovalRequest[] = [], notes: string[] = [];
  let answer: string = SYNC.approvalWord;
  const { host, ok, paths } = setup(t, async (r) => { shown.push(r); return answer; }, fakePhotosApp({ saves: true }, calls), located, true);
  await ok('setQuickSync', { on: true }); await host.idle(); shown.length = 0; answer = '취소';
  await ok('saveSchedule', { rule: { ...RULE, action: 'sync' } });
  await host.runDueSchedule((m) => notes.push(m), later(4));
  assert.deepEqual([shown.length, calls.length, existsSync(paths.originalsDir)], [1, 0, false]);
  assert.deepEqual(notes, [SCHEDULE_FAILED]);
});
test('예약한 동기화의 폴더 계획도 확인 창 생략과 상관없이 묻는다', async (t) => {
  const shown: ApprovalRequest[] = [], state: { lib?: FakeLibrary; saves: boolean } = { saves: true };
  const { host, ok, lib } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; }, fakePhotosApp(state, []), located, true);
  state.lib = lib;
  await ok('setQuickSync', { on: true }); await host.idle(); shown.length = 0;
  await ok('saveSchedule', { rule: { ...RULE, action: 'sync' } });
  await host.runDueSchedule(() => {}, later(4));
  assert.equal(host.job.last?.ok, true, host.job.last?.message); assert.equal(shown.length, 2);
});
test('작업 중이면 예약을 넘기지 않고, 끄거나 지운 예약은 돌지 않는다', async (t) => {
  let release = (_: string) => {};
  const { host, ok, open } = setup(t, () => new Promise((r) => { release = r; }));
  await ok('collect'); await host.idle();
  const { planId } = await ok('createPlan') as PlanSummary;
  await ok('saveSchedule', { rule: RULE });
  const first = async () => (await ok('listSchedules') as ScheduleInfo[])[0]!, before = (await first()).nextAt;
  await ok('requestApproval', { planId });
  const other = open(); t.after(() => other.close());
  for (const h of [host, other]) await h.runDueSchedule(() => {}, later(4));
  assert.deepEqual([(await first()).nextAt, (await first()).lastAt], [before, null]);
  release(''); await host.idle();
  const { scheduleId } = await first();
  await ok('saveSchedule', { scheduleId, rule: { ...RULE, hours: 6 } });
  await ok('setScheduleOn', { scheduleId, on: false });
  assert.equal((await first()).hours, 6, '켜짐만 바뀐다');
  await host.runDueSchedule(() => {}, later(4));
  assert.deepEqual([(await first()).nextAt, (await first()).lastAt], [null, null]);
  await ok('deleteSchedule', { scheduleId });
  assert.equal((await host.handle('saveSchedule', { scheduleId, rule: RULE })).ok, false);
  assert.equal((await host.handle('setScheduleOn', { scheduleId, on: true })).ok, false);
  for (const bad of [{ hours: 2 }, { days: [] }, { days: [7] }, { time: '24:00' }]) assert.equal((await host.handle('saveSchedule', { rule: { ...RULE, ...bad } })).ok, false);
});
test('요일 예약은 다음에 오는 그 요일과 시각이다', () => {
  const week = (days: number[], time = '21:00'): ScheduleRule => ({ ...RULE, every: 'week', days, time }), friday = new Date(2027, 0, 1, 21, 0);
  assert.deepEqual(nextRun(week([5]), friday), new Date(2027, 0, 8, 21, 0));
  assert.deepEqual(nextRun(week([5], '21:01'), friday), new Date(2027, 0, 1, 21, 1));
  assert.deepEqual(nextRun(week([1, 3]), friday), new Date(2027, 0, 4, 21, 0));
  assert.deepEqual([week([0, 6]), week([1, 2, 3, 4, 5]), week([3, 0]), RULE].map(describeSchedule), ['주말 21:00', '평일 21:00', '매주 수·일 21:00', '3시간마다']);
});
test('잠금을 확인한 뒤 다른 프로그램이 끼어들어도 예약을 잃지 않는다', async (t) => {
  let release = () => {};
  const { host, ok, paths } = setup(t, async () => '');
  await ok('saveSchedule', { rule: RULE });
  const item = async () => (await ok('listSchedules') as ScheduleInfo[])[0]!, before = await item(), notes: string[] = [];
  // 예약이 됐는지 묻는 바로 그때 다른 프로그램이 잠금을 잡는다.
  const isDue = Schedules.prototype.isDue;
  let other = Promise.resolve();
  Schedules.prototype.isDue = function (now) { other = withLock(paths.lockFile, () => new Promise<void>((r) => { release = r; })); return isDue.call(this, now); };
  try { await host.runDueSchedule((m) => notes.push(m), later(4)); } finally { Schedules.prototype.isDue = isDue; }
  assert.deepEqual([await item(), notes], [before, []]);
  release(); await other;
  await host.runDueSchedule(() => {}, later(4));
  assert.equal((await item()).lastOk, true);
  assert.equal(host.job.finished, 2);
});
