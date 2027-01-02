import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { type NameOptions, type Setup, type Overview, type ContentInfo, type PhotoPage,  type ConditionHints, type GroupingPreview, DEFAULT_SCHEDULE, nextRun, SCHEDULE_FAILED, SCHEDULE_SYNCED, type Classification, type EventInfo, type PlanSummary, type RunInfo, type ScheduleInfo, type ScheduleRule, type StrategyOptions } from '@photo-organizer/api';
import type { AlbumRequest, AlbumResult, AlbumWriter } from '@photo-organizer/engine';
import { LIMITS, contentLanguage, ENV, GATEWAY, language, LIBRARY, SCHEDULE, setContentLanguage, setLanguage, setNames, SYNC, MAC_SETTINGS } from '@photo-organizer/foundation';
import { readContentAlbums, Events, Schedules, Store } from '@photo-organizer/store';
import { FakeLibrary, id, type FakeAsset } from '@photo-organizer/library/testing';
import type { ApprovalRequest, Confirm } from './confirm.ts';
import { startGateway } from './gateway.ts';
import { withLock } from './lock.ts';
import { Host } from './host.ts';
import { resolvePaths } from './paths.ts';
import { readChoice, strategiesOf } from './strategies.ts';

const assets: FakeAsset[] = [{ n: 1, utc: '2024-02-18T03:00:00Z', albums: ['2024/2024 등산'] }, { n: 2, utc: '2024-02-19T03:00:00Z', hidden: true }];
function setup(t: TestContext, confirm: Confirm, albums: AlbumWriter = { add: async () => { throw new Error('unused'); } }, photos = assets, quickSync = false, openUrl?: (url: string) => Promise<void>) {
  const lib = new FakeLibrary(photos, { thumbnails: true }), data = mkdtempSync(join(tmpdir(), 'host-'));
  const paths = resolvePaths({ [ENV.library]: lib.root, [ENV.dataDir]: data });
  const open = () => new Host({ paths, confirm, albums, quickSync, ...(openUrl ? { openUrl } : {}), albumSettleMs: 1, exporter: { export: async () => { throw new Error('unused'); } } });
  const host = open();
  t.after(async () => { await host.close(); lib.dispose(); rmSync(data, { recursive: true, force: true }); });
  const ok = async (name: string, args: unknown = {}) => { const r = await host.handle(name, args); assert.ok(r.ok, r.ok ? '' : r.message); return r.value; };
  return { host, paths, ok, open, data, lib };
}

test('시작하기 전에 보관함과 iCloud 상태를 읽기만 해서 알려 준다', async (t) => {
  const opened: string[] = [], { ok, lib, paths, host } = setup(t, async () => '', undefined, undefined, false, async (url) => { opened.push(url); });
  const main = join(paths.library, LIBRARY.mainDb), check = async () => await ok('checkSetup') as Setup, before = [readFileSync(main), readdirSync(join(main, '..')).sort()];
  const first = await check(); assert.deepEqual([first.library, first.photos, first.cloud, first.macApp, first.albums], ['ok', 1, 'on', false, false], '가린 사진은 세지 않는다');
  assert.deepEqual([readFileSync(main), readdirSync(join(main, '..')).sort()], before, '보관함을 바꾸지 않는다');
  assert.equal((await ok('getOverview') as Overview).lastCollectedAt, null);
  lib.neverSynced(); assert.equal((await check()).cloud, 'none');
  chmodSync(main, 0); assert.equal((await check()).library, 'denied'); chmodSync(main, 0o600);
  writeFileSync(main, '망가진 파일'.repeat(200)); assert.equal((await check()).library, 'broken');
  rmSync(main); assert.equal((await check()).library, 'missing');
  await ok('openMacSetting', { setting: 'photos' }); assert.deepEqual(opened, [MAC_SETTINGS.photos]);
  assert.equal((await host.handle('openMacSetting', { setting: 'https://example.com' })).ok, false); assert.equal(opened.length, 1, '정해 둔 설정만 연다');
});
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
const RULE: ScheduleRule = { ...DEFAULT_SCHEDULE, cron: '0 0 */3 * * *' };
const later = (hours: number) => new Date(Date.now() + hours * 3_600_000);
/** 켜 둔 확인 창 생략까지 준비한 Mac 앱 */
async function quickApp(t: TestContext, confirm: (r: ApprovalRequest) => string, calls: AlbumRequest[] = [], photos = located) {
  const state: { lib?: FakeLibrary; saves: boolean } = { saves: true };
  const app = setup(t, async (r) => confirm(r), fakePhotosApp(state, calls), photos, true);
  state.lib = app.lib;
  await app.ok('setQuickSync', { on: true }); await app.host.idle();
  return app;
}
test('읽고 묶기만 하는 예약은 때가 됐을 때만 돌고, 앨범과 폴더는 건드리지 않는다', async (t) => {
  const shown: ApprovalRequest[] = [], notes: string[] = [];
  const { host, ok, paths } = setup(t, async (r) => { shown.push(r); return SYNC.approvalWord; });
  await ok('saveSchedule', { rule: RULE });
  const run = (at: Date) => host.runDueSchedule((m) => notes.push(m), at), item = async () => (await ok('listSchedules') as ScheduleInfo[])[0]!;
  await run(new Date(Date.parse((await item()).nextAt!) - 1000)); assert.equal((await item()).last, null);
  await run(later(10)); // 여러 번 놓쳤어도 한 번만 돈다.
  await run(later(10));
  const done = await item();
  assert.equal(done.last?.status, 'success', done.last?.message ?? ''); assert.match(done.last!.message!, /새 사진 1장/);
  assert.ok(Date.parse(done.nextAt!) > later(10).getTime());
  await run(later(14)); // 새 사진이 없으면 알리지 않는다.
  assert.deepEqual([notes.length, shown.length, existsSync(paths.originalsDir)], [1, 0, false]);
  assert.deepEqual((await ok('listEvents') as EventInfo[]).map((e) => e.status), ['candidate']);
  assert.deepEqual((await ok('listRuns') as RunInfo[]).map((r) => [r.status, r.processed]), [['success', 0], ['success', 1]]);
});
test('확인 창 생략을 켠 Mac 앱에서 저장한 동기화 예약은 묻지 않고 더하고, 알린다', async (t) => {
  const calls: AlbumRequest[] = [], shown: ApprovalRequest[] = [], notes: string[] = [];
  const { host, ok, paths } = await quickApp(t, (r) => { shown.push(r); return SYNC.approvalWord; }, calls);
  shown.length = 0;
  await ok('saveSchedule', { rule: { ...RULE, job: 'sync' } });
  await host.runDueSchedule((m) => notes.push(m), later(4));
  assert.equal(host.job.last?.ok, true, host.job.last?.message);
  assert.deepEqual([shown.length, calls.length, existsSync(paths.albumsDir)], [0, 1, true]);
  assert.deepEqual(notes, [SCHEDULE_SYNCED]);
});
test('생략을 껐거나 웹에서 저장한 동기화 예약은 묻고, 거절하면 바꾸지 않으며 다시 하지 않는다', async (t) => {
  const calls: AlbumRequest[] = [], shown: ApprovalRequest[] = [], notes: string[] = [];
  let answer: string = SYNC.approvalWord;
  const { host, ok, paths } = await quickApp(t, (r) => { shown.push(r); return answer; }, calls);
  shown.length = 0; answer = '';
  const web = new Host({ paths, confirm: async () => '', albums: { add: async () => { throw new Error('unused'); } }, exporter: { export: async () => { throw new Error('unused'); } } });
  t.after(() => web.close());
  assert.equal((await web.handle('saveSchedule', { rule: { ...RULE, job: 'sync' } })).ok, true);
  const item = async () => (await ok('listSchedules') as ScheduleInfo[])[0]!;
  await host.runDueSchedule((m) => notes.push(m), later(4));
  assert.deepEqual([shown.length, (await item()).asks, (await item()).retrying], [1, true, false]);
  await ok('setScheduleOn', { scheduleId: (await item()).scheduleId, on: true }); // Mac 앱에서 다시 켜면 생략을 따른다.
  assert.equal((await item()).asks, false);
  await ok('setQuickSync', { on: false });
  await host.runDueSchedule((m) => notes.push(m), later(4));
  assert.deepEqual([shown.length, calls.length, existsSync(paths.originalsDir)], [2, 0, false]);
  assert.deepEqual(notes, [SCHEDULE_FAILED], '같은 실패가 이어지면 다시 알리지 않는다');
});
test('이어서 복사하는 예약은 승인하지 않은 계획을 건드리지 않는다', async (t) => {
  const shown: ApprovalRequest[] = [];
  const { host, ok, paths } = setup(t, async (r) => { shown.push(r); return ''; });
  await ok('collect'); await host.idle(); await ok('createPlan');
  await ok('saveSchedule', { rule: { ...RULE, job: 'copy' } });
  await host.runDueSchedule(() => {}, later(4));
  assert.match(host.job.last?.message ?? '', /승인된 계획이 없습니다/);
  assert.deepEqual([shown.length, existsSync(paths.originalsDir), (await ok('listPlans') as PlanSummary[])[0]!.status], [0, false, 'proposed']);
  const db = new DatabaseSync(paths.databaseFile); db.exec("UPDATE sync_plans SET status='approved', unseen=1"); db.close();
  await host.runDueSchedule(() => {}, later(8));
  assert.equal(existsSync(paths.originalsDir), false, '확인 창 생략으로 승인된 계획은 생략할 수 없는 곳에서 잇지 않는다');
  const again = new DatabaseSync(paths.databaseFile); again.exec('UPDATE sync_plans SET unseen=0'); again.close();
  await host.runDueSchedule(() => {}, later(12));
  assert.equal((await ok('listPlans') as PlanSummary[])[0]!.status, 'done');
});
test('점검·백업·정리·현황 예약은 사진을 바꾸지 않고, 백업은 직접 둔 파일을 지우지 않는다', async (t) => {
  const { ok, host, paths } = setup(t, async () => '');
  await ok('collect'); await host.idle();
  const dir = join(paths.databaseDir, 'Backups'); mkdirSync(dir, { recursive: true });
  for (const name of ['mine.db', ...Array.from({ length: 9 }, (_, i) => `auto-2020010${i + 1}T000000000Z.db`)]) writeFileSync(join(dir, name), '');
  for (const job of ['backup', 'cleanup', 'report', 'health'] as const) {
    await ok('saveSchedule', { rule: { ...RULE, job } });
    const { scheduleId } = (await ok('listSchedules') as ScheduleInfo[]).at(-1)!;
    await ok('runSchedule', { scheduleId }); await host.idle();
    const [run] = await ok('listRuns') as RunInfo[];
    assert.deepEqual([run!.job, run!.scheduledAt], [job, null]);
    assert.equal(run!.status, 'success', run!.message ?? '');
  }
  const files = readdirSync(dir).sort();
  assert.equal(files.length, 8); assert.ok(files.includes('mine.db'));
  const copy = new DatabaseSync(join(dir, files.filter((f) => f.startsWith('auto-')).at(-1)!), { readOnly: true });
  assert.equal((copy.prepare('SELECT COUNT(*) n FROM photos').get() as { n: number }).n, 1); copy.close();
  assert.equal(existsSync(paths.originalsDir), false);
});
test('멈춘 동안과 배터리로 쓰는 동안에는 미루고, 풀리면 돈다', async (t) => {
  const { host, ok } = setup(t, async () => '');
  let battery = true;
  host.watchSchedules(() => {}, () => battery);
  await ok('saveSchedule', { rule: { ...RULE, job: 'copy' } });
  const last = async () => (await ok('listSchedules') as ScheduleInfo[])[0]!.last;
  await host.runDueSchedule(() => {}, later(4)); assert.equal(await last(), null);
  assert.deepEqual(await ok('getScheduler'), { paused: false, heavyOnBattery: false, onBattery: true });
  battery = false; await ok('setScheduler', { paused: true });
  await host.runDueSchedule(() => {}, later(4)); assert.equal(await last(), null);
  await ok('setScheduler', { paused: false });
  await host.runDueSchedule(() => {}, later(4)); assert.equal((await last())?.status, 'success');
});
test('실패하면 간격을 늘려 다시 하고, 그동안은 알리지 않는다', async (t) => {
  const notes: string[] = [], { host, ok, lib } = setup(t, async () => '');
  await ok('saveSchedule', { rule: { ...RULE, job: 'collect' } });
  const db = join(lib.root, LIBRARY.mainDb); renameSync(db, `${db}.x`);
  const item = async () => (await ok('listSchedules') as ScheduleInfo[])[0]!;
  await host.runDueSchedule((m) => notes.push(m), later(4));
  assert.deepEqual([(await item()).retrying, (await item()).last?.status, notes.length], [true, 'failed', 0]);
  assert.ok(Date.parse((await item()).nextAt!) <= Date.now() + SCHEDULE.retryMs[0]);
  renameSync(`${db}.x`, db);
  await host.runDueSchedule((m) => notes.push(m), new Date(Date.now() + SCHEDULE.retryMs[0] + 1000));
  assert.deepEqual([(await item()).retrying, (await item()).last?.status], [false, 'success']);
});
test('겹침과 누락 정책, 꺼진 프로그램의 기록을 남긴다', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'schedules-')), store = new Store(join(dir, 'a.db')), s = new Schedules(store);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const at = (time: string) => new Date(`2027-01-01T${time}+09:00`), rule = { ...RULE, job: 'collect' as const, cron: '0 */5 * * * *', timezone: 'Asia/Seoul' };
  const ok = { status: 'success' as const, message: '', processed: 0, failed: 0, retry: false }, statuses = () => s.runs().map((r) => r.status);
  s.save(undefined, rule, true, at('09:01:00'));
  s.finished(s.claim(at('09:05:10'))!, ok, at('09:12:00')); // 09:10 이 지났다.
  assert.deepEqual([statuses(), s.list()[0]!.nextAt], [['skipped', 'success'], at('09:15:00').toISOString()]);
  s.save(1, { ...rule, overlap: 'queue' }, true, at('09:13:00'));
  s.finished(s.claim(at('09:15:00'))!, ok, at('09:22:00'));
  assert.ok(s.claim(at('09:22:10')), '끝난 뒤 한 번 더 돈다'); // 끝내지 않고 꺼진다.
  s.save(1, { ...rule, misfire: 'skip' }, true, at('09:23:00'));
  assert.equal(s.claim(at('13:00:01')), null);
  assert.deepEqual(statuses().slice(0, 2), ['missed', 'stopped']);
  assert.throws(() => s.save(1, { ...rule, cron: '0 0 * * *' }, true)); assert.equal(s.list()[0]!.cron, rule.cron, '잘못된 식은 이전 예약을 바꾸지 않는다');
});
test('이전 예약을 Cron 식으로 옮긴다', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'schedules-')), file = join(dir, 'a.db');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  new Store(file).close();
  const db = new DatabaseSync(file);
  db.exec('DROP VIEW library_entries; DROP TABLE library_albums; DROP TABLE other_album_entries; DROP TABLE custom_strategies; DROP TABLE content_marks; DROP TABLE scheduled_jobs; DROP TABLE job_runs; ALTER TABLE photos DROP COLUMN time_zoned; CREATE TABLE schedules (schedule_id INTEGER PRIMARY KEY, rule TEXT NOT NULL, next_at TEXT, last_at TEXT, last_ok INTEGER, last_message TEXT); PRAGMA user_version = 10');
  const old = { action: 'sync', every: 'week', hours: 3, days: [1, 3], time: '07:05', on: true }, put = db.prepare('INSERT INTO schedules (rule, next_at, last_at, last_ok, last_message) VALUES (?,?,?,?,?)');
  put.run(JSON.stringify(old), '2027-01-04T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 1, '끝'); put.run(JSON.stringify({ ...old, action: 'check', every: 'hours', on: false }), null, null, null, null); put.run(JSON.stringify({ ...old, every: 'hours', hours: 1 }), null, null, null, null);
  db.close();
  const store = new Store(file), list = new Schedules(store).list(); store.close();
  assert.deepEqual(list.map((s) => [s.job, s.cron, s.on, s.asks, s.last?.message ?? null]), [['sync', '0 5 7 * * 1,3', true, true, '끝'], ['check', '0 0 */3 * * *', false, true, null], ['sync', '0 0 * * * *', true, true, null]]);
  for (const s of list) assert.ok(nextRun(s, new Date()));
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
  assert.deepEqual([(await first()).nextAt, (await first()).last], [before, null]);
  release(''); await host.idle();
  const { scheduleId } = await first();
  await ok('saveSchedule', { scheduleId, rule: { ...RULE, cron: '0 0 */6 * * *' } });
  await ok('setScheduleOn', { scheduleId, on: false });
  assert.equal((await first()).cron, '0 0 */6 * * *', '켜짐만 바뀐다');
  await host.runDueSchedule(() => {}, later(8));
  assert.deepEqual([(await first()).nextAt, (await first()).last], [null, null]);
  await ok('deleteSchedule', { scheduleId });
  for (const [name, args] of [['saveSchedule', { scheduleId, rule: RULE }], ['setScheduleOn', { scheduleId, on: true }], ['runSchedule', { scheduleId }]] as const) assert.equal((await host.handle(name, args)).ok, false, name);
  for (const bad of [{ cron: '0 0 * * *' }, { cron: '0 0 0 30 2 *' }, { job: 'approve' }, { timezone: 'Mars/Base' }, { overlap: 'parallel' }]) assert.equal((await host.handle('saveSchedule', { rule: { ...RULE, ...bad } })).ok, false);
  assert.deepEqual([await ok('addProfile', { profile: 'normal' }), await ok('addProfile', { profile: 'normal' })], [{ added: 5 }, { added: 0 }]);
});
test('정리 방식을 바꾸면 후보를 다시 묶고, 이미 만든 앨범이 있으면 구성을 바꾸기 전에 묻는다', async (t) => {
  const shown: ApprovalRequest[] = [];
  let answer: string = SYNC.approvalWord;
  const { host, ok } = await quickApp(t, (r) => { shown.push(r); return answer; });
  const current = async () => (await ok('getStrategies') as StrategyOptions).current, set = async (args: unknown) => { await ok('setStrategies', args); await host.idle(); };
  shown.length = 0;
  await set({ classifier: 'day', layout: 'nested' });
  assert.deepEqual([await current(), shown.length], [{ classifier: 'day', layout: 'nested' }, 0], '만든 앨범이 없으면 묻지 않는다');
  await ok('syncNew'); await host.idle(); assert.equal(host.job.last?.ok, true, host.job.last?.message);
  answer = '';
  await set({ classifier: 'day', layout: 'month' });
  assert.deepEqual([(await current()).layout, shown.length], ['nested', 1]);
  await set({ classifier: 'rules', layout: 'nested' }); assert.deepEqual([(await current()).classifier, shown.length], ['rules', 1]);
  assert.equal((await host.handle('setStrategies', { classifier: 'toString', layout: 'month' })).ok, false);
  const options = await ok('getStrategies') as StrategyOptions;
  assert.equal(options.classifiers.length, 10); assert.ok(options.layouts.every((l) => l.examples.length > 0));
});
test('직접 만든 정리 방식은 골라야 적용되고, 구성은 승인을 거치며, 쓰는 동안 지울 수 없다', async (t) => {
  const shown: ApprovalRequest[] = [];
  let answer: string = SYNC.approvalWord;
  const { host, ok } = await quickApp(t, (r) => { shown.push(r); return answer; });
  const options = async () => await ok('getStrategies') as StrategyOptions, set = async (args: unknown) => { await ok('setStrategies', args); await host.idle(); };
  const layout = { kind: 'layout', name: ' 월 안에 사건 ', rule: { levels: ['month', 'event'], themes: false } }, grouping = { kind: 'classifier', name: '여행만 크게', rule: { steps: [{ use: 'keep', keep: ['TRAVEL_ABROAD'] }, { use: 'join', days: 7 }, { use: 'rule', title: '2월', category: 'OUTING', span: 'day', perDay: 1, when: { on: 'group', not: false, join: 'and', items: [{ on: 'months', not: false, in: [2] }] } }] } };
  await ok('syncNew'); await host.idle(); assert.equal(host.job.last?.ok, true, host.job.last?.message);
  shown.length = 0;
  const before = (await options()).current, mine = (await ok('addStrategy', { strategy: layout }) as { id: string }).id, groups = (await ok('addStrategy', { strategy: grouping }) as { id: string }).id;
  const added = (await options()).layouts.find((l) => l.id === mine)!;
  assert.deepEqual([(await options()).current, added.name, added.note], [before, '월 안에 사건', '연도 › 월별 › 사건 이름, 사건마다 하나'], '더하기만 해서는 바뀌지 않는다');
  assert.ok((await ok('previewGrouping', { rule: grouping.rule }) as GroupingPreview).steps[2]!.matched! > 0); assert.ok(Array.isArray((await ok('getConditionHints') as ConditionHints).places));
  assert.equal((await host.handle('addStrategy', { strategy: { ...grouping, name: '없는 카테고리', rule: { steps: [{ ...grouping.rule.steps[2], category: 'NOPE' }] } } })).ok, false);
  assert.deepEqual(await ok('previewLayout', { rule: layout.rule }), added.examples);
  assert.equal((await host.handle('addStrategy', { strategy: { ...layout, name: '월 안에 사건' } })).ok, false);
  for (const rule of [{ levels: [], themes: true }, { levels: ['month', 'month'], themes: true }, { levels: ['event', 'eventDay'], themes: true }, { levels: ['../밖'], themes: true }, { levels: ['month'], themes: true, run: 'x' }])
    assert.equal((await host.handle('addStrategy', { strategy: { ...layout, name: '잘못', rule } })).ok, false);
  answer = ''; await set({ classifier: before.classifier, layout: mine });
  assert.deepEqual([(await options()).current.layout, shown.length], [before.layout, 1], '승인하지 않으면 그대로다');
  answer = SYNC.approvalWord; await set({ classifier: groups, layout: mine });
  assert.deepEqual((await options()).current, { classifier: groups, layout: mine });
  for (const id of [mine, groups]) assert.equal((await host.handle('deleteStrategy', { id })).ok, false);
  await set(before); for (const id of [mine, groups]) await ok('deleteStrategy', { id });
  assert.deepEqual([(await options()).layouts.length, (await options()).classifiers.length], [4, 10]);
  assert.equal((await host.handle('setStrategies', { classifier: groups, layout: before.layout })).ok, false);
  let deep: unknown = { on: 'months', not: false, in: [2] }; for (let i = 0; i < 20_000; i++) deep = { on: 'group', not: false, join: 'and', items: [deep] };
  assert.equal((await host.handle('previewGrouping', { rule: { steps: [{ ...grouping.rule.steps[2], when: deep }] } })).ok, false);
});
test('앨범이 늘기만 하는 구성 변경도 묻고, 읽을 수 없는 정리 방식이면 동기화하지 않는다', async (t) => {
  const shown: ApprovalRequest[] = [];
  let answer: string = SYNC.approvalWord;
  const { host, ok, paths } = await quickApp(t, (r) => { shown.push(r); return answer; }, [], [{ ...located[0]!, labels: [[1500, '음식']] }]);
  const add = async (name: string, themes: boolean) => (await ok('addStrategy', { strategy: { kind: 'layout', name, rule: { levels: ['category', 'eventDay'], themes } } }) as { id: string }).id, set = async (layout: string) => { await ok('setStrategies', { classifier: 'rules', layout }); await host.idle(); };
  const plain = await add('맛집 없이', false), food = await add('맛집도', true), current = async () => (await ok('getStrategies') as StrategyOptions).current.layout;
  await set(plain); await ok('syncNew'); await host.idle(); assert.equal(host.job.last?.ok, true, host.job.last?.message);
  shown.length = 0; answer = '';
  await set(food); assert.deepEqual([await current(), shown.length], [plain, 1]); assert.doesNotMatch(shown[0]!.details.join(), /옛 구성/);
  const db = new DatabaseSync(paths.databaseFile); db.prepare("UPDATE settings SET value='00000000-0000-4000-8000-000000000000' WHERE name='layout'").run(); db.close();
  await ok('syncNew'); await host.idle();
  assert.equal(host.job.last?.ok, false); assert.match(host.job.last!.message, /다시 고르세요/); assert.equal((await ok('getStrategies') as StrategyOptions).lost, true);
  const asked = async () => { const n = shown.length; await set('month'); return [shown.length - n, (await ok('getStrategies') as StrategyOptions).lost]; };
  const n = shown.length; await set('category'); assert.deepEqual([shown.length - n, (await ok('getStrategies') as StrategyOptions).lost], [1, true], '기본 구성으로 돌아가도 묻는다');
  answer = SYNC.approvalWord; assert.deepEqual(await asked(), [1, false]);
});
test('기본 정리 방식이 바뀌어도 쓰던 DB 는 전의 기본을 지키고, 새 DB 는 새 기본을 쓴다', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'defaults-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const upgraded = (name: string, used: boolean, chosen: boolean) => {
    const file = join(dir, name); new Store(file).close();
    const db = new DatabaseSync(file), { user_version: v } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (used) db.exec("INSERT OR IGNORE INTO categories (code, name, sort_order) VALUES ('DAILY','일상',1); INSERT INTO events (event_id, title, category, confidence, status, evidence, warnings, rules_version, created_at, updated_at) VALUES ('E','t','DAILY',1,'confirmed','[]','[]','rules-6','2026','2026')");
    if (chosen) db.exec("INSERT INTO settings (name, value) VALUES ('layout','month')");
    db.exec(`PRAGMA user_version = ${v - 1}`); db.close();
    const store = new Store(file), r = readChoice(store); store.close(); return r;
  };
  assert.deepEqual(upgraded('new.db', false, false), { classifier: 'busy', layout: 'nested' });
  assert.deepEqual(upgraded('used.db', true, false), { classifier: 'rules', layout: 'category' });
  assert.deepEqual(upgraded('chosen.db', true, true), { classifier: 'rules', layout: 'month' });
});
test('업데이트로 내용별 앨범이 늘면 확인 창 생략을 꺼서 다시 묻는다', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'contents-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const upgraded = (name: string, quick: string) => {
    const file = join(dir, name); new Store(file).close();
    const db = new DatabaseSync(file), { user_version: v } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    db.exec(`ALTER TABLE photos DROP COLUMN time_zoned; DROP TABLE content_marks; DROP TABLE photo_themes; CREATE TABLE photo_themes (photo_id TEXT PRIMARY KEY REFERENCES photos, theme TEXT NOT NULL) WITHOUT ROWID; CREATE INDEX themes_by_name ON photo_themes (theme);
      INSERT INTO app_albums (album_path, album_id) VALUES ('2024/등산/05월','A'); INSERT INTO settings (name, value) VALUES ('quickSync','${quick}'); PRAGMA user_version = ${v - 3}`); db.close();
    const store = new Store(file), r = [store.setting('quickSync'), readContentAlbums(store).length]; store.close(); return r;
  };
  for (const quick of ['on', 'off']) assert.deepEqual(upgraded(`${quick}.db`, quick), [false, 8]);
});
test('내용별 앨범을 바꿔 앨범이 달라지면 묻고, 거절하면 그대로다', async (t) => {
  const shown: ApprovalRequest[] = [];
  let answer: string = SYNC.approvalWord;
  const { host, ok } = await quickApp(t, (r) => { shown.push(r); return answer; }, [], [{ ...located[0]!, labels: [[1500, '음식']] }]);
  const on = async () => (await ok('getContents') as ContentInfo[]).filter((x) => x.album).map((x) => x.theme), set = async (albums: string[], labels = {}) => { await ok('setContents', { albums, labels }); await host.idle(); };
  await set(['CITY']); await ok('syncNew'); await host.idle(); assert.equal(host.job.last?.ok, true, host.job.last?.message);
  shown.length = 0; answer = '';
  await set(['CITY', 'FOOD']); assert.deepEqual([await on(), shown.length], [['CITY'], 1]);
  answer = SYNC.approvalWord; await set(['CITY', 'FOOD']); assert.deepEqual([await on(), host.job.last?.ok], [['FOOD', 'CITY'], true]);
  await set(['CITY', 'FOOD', 'ART']); assert.equal(shown.length, 2, '앨범이 그대로면 묻지 않는다');
  const { items } = await ok('listPhotos', { offset: 0 }) as PhotoPage;
  assert.ok((await ok('markContent', { photoId: items[0]!.id, theme: 'ART', fits: true }) as string[]).includes('ART'));
  assert.equal((await host.handle('markContent', { photoId: 'AAAAAAAA-0000-0000-0000-000000000000', theme: 'ART', fits: true })).ok, false);
  assert.equal((await host.handle('markContent', { photoId: items[0]!.id, theme: 'OTHER', fits: true })).ok, false);
});
test('확정한 사건은 골라서 승인했을 때만 다시 묶고, 직접 고친 사건은 그대로 둔다', async (t) => {
  const shown: ApprovalRequest[] = [];
  let answer = '';
  const { host, ok, paths } = setup(t, async (r) => { shown.push(r); return answer; }, undefined, [1, 2, 3].map((n) => ({ ...located[0]!, n, utc: `2024-0${n}-18T03:00:00Z` })));
  const events = async () => (await ok('listEvents') as EventInfo[]).map((e) => [e.title, e.status]).sort(), ids = async () => (await ok('listEvents') as EventInfo[]).map((e) => e.eventId);
  await ok('collect'); await host.idle(); await ok('analyze'); await host.idle();
  await ok('setEventStatus', { eventIds: await ids(), status: 'confirmed' }); await ok('editEvent', { eventId: (await ids())[0]!, title: '내가 고침' });
  const before = await events(), use = async (more: object) => { await ok('setStrategies', { classifier: 'day', layout: 'category', ...more }); await host.idle(); };
  const outdated = async () => (await ok('getStrategies') as StrategyOptions).outdated;
  assert.equal(before.length, 3); assert.equal((await ok('getStrategies') as StrategyOptions).regroupable, 2); assert.equal(await outdated(), 0);
  await use({}); assert.deepEqual([await events(), shown.length], [before, 0], '고르지 않으면 그대로다'); assert.equal(await outdated(), 2, '방식이 바뀌면 예전 방식으로 묶인 사건을 알린다');
  await use({ regroup: true }); assert.deepEqual([await events(), shown.length], [before, 1], '승인하지 않으면 그대로다');
  answer = SYNC.approvalWord; await use({ regroup: true });
  const after = await events(); assert.equal(host.job.last?.ok, true, host.job.last?.message); assert.equal(await outdated(), 0, '다시 묶으면 알릴 것이 없다');
  assert.deepEqual(after.filter(([, status]) => status === 'confirmed'), [['내가 고침', 'confirmed']]); assert.equal(after.length, 3);
  assert.equal(readdirSync(join(paths.databaseDir, 'Backups')).length, 1);
});
test('이름을 바꿔도 분류는 그대로고, 앨범에 쓰면 만든 앨범이 있을 때 묻는다', async (t) => {
  const shown: ApprovalRequest[] = [];
  let answer: string = SYNC.approvalWord;
  const { host, ok, paths: files } = await quickApp(t, (r) => { shown.push(r); return answer; });
  t.after(() => setNames({ names: {}, inAlbums: false }));
  const set = async (names: Record<string, string>, inAlbums: boolean) => { await ok('setNames', { names, inAlbums }); await host.idle(); return host.job.last?.ok; };
  const daily = async () => (await ok('getClassification') as Classification).categories.find((x) => x.code === 'DAILY')!.name, paths = async () => (await ok('getStrategies') as StrategyOptions).layouts[0]!.examples.join();
  await ok('syncNew'); await host.idle(); assert.equal(host.job.last?.ok, true, host.job.last?.message);
  shown.length = 0; answer = '';
  assert.equal(await set({ DAILY: ' ☕ 하루 ', TRAVEL_ABROAD: '' }, false), true);
  assert.deepEqual([await daily(), shown.length], ['☕ 하루', 0], '화면에만 쓰면 앨범이 그대로라 묻지 않는다');
  assert.doesNotMatch(await paths(), /하루/);
  assert.equal(await set({ DAILY: '하루' }, true), false); assert.deepEqual([await daily(), shown.length], ['☕ 하루', 1], '거절하면 바뀌지 않는다');
  assert.equal(await set({ DAILY: '등산' }, false), false); assert.match(host.job.last!.message, /겹칩니다/);
  assert.equal((await host.handle('setNames', { names: { DAILY: '하\n루' }, inAlbums: false })).ok, false);
  answer = SYNC.approvalWord;
  assert.equal(await set({ DAILY: '하루' }, true), true); assert.match(await paths(), /하루/);
  assert.equal(await set({ CAPTURE: '일상' }, true), false); assert.match(host.job.last!.message, /이미 쓰는/, '일상 앨범에 캡처가 섞인다');
  assert.equal(await set({ DAILY: '나날' }, true), true);
  assert.equal(await set({ CAPTURE: '하루' }, true), false, '전에 앨범에 쓴 이름도 막는다');
  assert.equal((await host.handle('addCategory', { name: '하루' })).ok, false);
  assert.equal(await set({ HIKING: '⛰️ 산' }, true), true); assert.equal(await daily(), '나날', '보내지 않은 이름은 그대로다');
  const [event] = await ok('listEvents') as EventInfo[]; assert.match(event!.title, /나날/);
  const db = new DatabaseSync(files.databaseFile); db.prepare("UPDATE settings SET value='{' WHERE name='names'").run(); db.close();
  await ok('syncNew'); await host.idle(); assert.equal(host.job.last?.ok, false); assert.match(host.job.last!.message, /저장된 이름/);
  assert.equal(await set({}, false), true); assert.equal(await daily(), '일상');
});
test('카테고리를 이모지와 함께 더하고, 쓰지 않는 것만 지운다', async (t) => {
  const { host, ok } = setup(t, async () => ''); t.after(() => setNames({ names: {}, inAlbums: false }));
  const item = async (code: string) => (await ok('getNames') as NameOptions).items.find((x) => x.key === code), add = async (args: object) => (await ok('addCategory', args) as { code: string }).code;
  const refused = async (name: string, args: object, why: RegExp) => { const r = await host.handle(name, args); assert.match(r.ok ? '성공' : r.message, why); };
  await ok('collect'); await host.idle(); await ok('analyze'); await host.idle();
  const code = await add({ name: '💍 결혼식' });
  assert.deepEqual(await item(code), { key: code, theme: false, base: '결혼식', name: '💍 결혼식', emoji: null, added: true }); assert.equal((await item('DAILY'))!.added, false);
  assert.equal((await ok('getClassification') as Classification).categories.find((x) => x.code === code)!.name, '💍 결혼식');
  for (const args of [{ name: '💍 ' }, { name: '가\n족' }, { name: '가'.repeat(LIMITS.categoryName + 1) }]) await refused('addCategory', args, /값이/);
  await refused('addCategory', { name: '결혼식' }, /이미 있는/);
  await refused('deleteCategory', { code: 'DAILY' }, /기본/);
  const [event] = await ok('listEvents') as EventInfo[]; await ok('editEvent', { eventId: event!.eventId, category: code });
  await refused('deleteCategory', { code }, /사건이 1개/);
  await ok('editEvent', { eventId: event!.eventId, category: 'DAILY' });
  const { id } = await ok('addStrategy', { strategy: { kind: 'classifier', name: '내 것', rule: { steps: [{ use: 'rule', title: '식', category: code, span: 'day', perDay: 1, when: { on: 'group', not: false, join: 'and', items: [{ on: 'months', not: false, in: [1] }] } }] } } }) as { id: string };
  await refused('deleteCategory', { code }, /정리 방식/);
  await ok('deleteStrategy', { id }); await ok('deleteCategory', { code });
  assert.equal(await item(code), undefined); await refused('deleteCategory', { code }, /없는/);
  assert.equal((await item(await add({ name: '결혼식' })))!.name, null, '지운 이름은 다시 쓸 수 있고 이모지는 남지 않는다');
});
test('지운 카테고리의 앨범이 있으면 다른 항목이 그 이름을 쓰지 못하고, 없으면 다시 쓸 수 있다', async (t) => {
  const { host, ok, paths } = await quickApp(t, () => SYNC.approvalWord); t.after(() => setNames({ names: {}, inAlbums: false }));
  const set = async (names: Record<string, string>, inAlbums: boolean) => { await ok('setNames', { names, inAlbums }); await host.idle(); return host.job.last!; };
  const add = async (name: string) => (await ok('addCategory', { name }) as { code: string }).code, album = (path: string) => { const db = new DatabaseSync(paths.databaseFile); db.prepare("INSERT INTO app_albums (album_path, album_id) VALUES (?, ?)").run(path, path); db.close(); };
  await ok('syncNew'); await host.idle();
  const family = await add('가족'); album('2026/03월/가족'); await ok('deleteCategory', { code: family });
  assert.match((await set({ OUTING: '가족' }, true)).message, /이미 쓰는/);
  const again = await add('👪 가족'); assert.equal((await set({}, true)).ok, true, '같은 이름으로 다시 더하면 이어서 쓴다'); await ok('deleteCategory', { code: again });
  assert.match((await set({ OUTING: '가족' }, true)).message, /이미 쓰는/, '두 번 지워도 막는다');
  await ok('deleteCategory', { code: await add('💍 결혼식') }); await add('💍 결혼식');
});
test('언어를 바꾸면 화면만 바뀌고, 이미 확정한 사건이 있으면 이름의 언어는 그대로다', async (t) => {
  const { host, ok } = setup(t, async () => '');
  t.after(() => { setLanguage('ko'); setContentLanguage('ko'); });
  await ok('syncNew'); await host.idle();
  await ok('setLanguage', { to: 'en' });
  const titles = async () => (await ok('listEvents') as EventInfo[]).map((e) => [e.title, e.categoryName]);
  assert.deepEqual(await titles(), [['Daily life, February 2024', 'Daily life']]);
  const [event] = await ok('listEvents') as EventInfo[];
  await ok('setEventStatus', { eventIds: [event!.eventId], status: 'confirmed' });
  await ok('setLanguage', { to: 'ko' });
  assert.deepEqual(await titles(), [['Daily life, February 2024', '일상']]);
  assert.deepEqual(await ok('getLanguage'), { setting: 'ko', language: 'ko' });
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
  assert.equal((await item()).last?.status, 'success');
  assert.equal(host.job.finished, 2);
});
test('크게 보기는 원본을 바꾸지 않고 JPEG 로 주며, 가린 사진은 주지 않는다', async (t) => {
  const { host, ok, paths } = setup(t, async () => '');
  await ok('collect'); await host.idle();
  const db = new DatabaseSync(paths.databaseFile, { readOnly: true }), { path } = db.prepare('SELECT file_path path FROM photos WHERE photo_id=?').get(id(1)) as { path: string }; db.close();
  writeFileSync(path, 'not an image');
  assert.ok(Buffer.from((await host.preview(id(1)))!).equals((await host.thumbnail(id(1)))!), '읽을 수 없는 원본이면 사진 앱의 미리보기를 쓴다');
  const image = readFileSync(new URL('../../../frontend/desktop/build/icon.png', import.meta.url)); writeFileSync(path, image);
  const before = statSync(path).mtimeMs, large = await host.preview(id(1));
  assert.deepEqual([...large!.slice(0, 3)], [0xff, 0xd8, 0xff]);
  assert.deepEqual([readFileSync(path).equals(image), statSync(path).mtimeMs], [true, before]);
  assert.equal(await host.preview(id(2)), null); assert.equal(await host.preview('../../etc/passwd'), null);
});
test('다시 해 봐도 계속 실패하면 한 번 알리고, 다음 차례에 같은 이유면 또 알리지 않는다', async (t) => {
  const notes: string[] = [], { host, ok, lib } = setup(t, async () => '');
  await ok('saveSchedule', { rule: { ...RULE, job: 'collect' } });
  const db = join(lib.root, LIBRARY.mainDb), counts: number[] = []; renameSync(db, `${db}.x`);
  for (let i = 1; i <= 2 * (SCHEDULE.retryMs.length + 1); i++) { await host.runDueSchedule((m) => notes.push(m), later(4 * i)); counts.push(notes.length); }
  assert.deepEqual(counts, [0, 0, 0, 1, 1, 1, 1, 1]);
});
test('다른 프로그램에서 언어와 구성을 바꾸면 켜져 있던 쪽도 새 이름과 구성을 쓴다', async (t) => {
  t.after(() => { setLanguage('ko'); setContentLanguage('ko'); });
  const { host, ok, paths } = setup(t, async () => '');
  await ok('collect'); await host.idle(); await ok('analyze'); await host.idle();
  const other = new DatabaseSync(paths.databaseFile), put = other.prepare('INSERT OR REPLACE INTO settings (name, value) VALUES (?,?)');
  for (const [name, value] of [['language', 'en'], ['contentLanguage', 'en'], ['layout', 'month']]) put.run(name!, value!);
  other.close();
  await ok('getOverview'); assert.deepEqual([language(), contentLanguage()], ['en', 'en']);
  const events = await ok('listEvents', {}) as EventInfo[]; await ok('setEventStatus', { eventIds: events.map((e) => e.eventId), status: 'confirmed' });
  const store = new Store(paths.databaseFile), wanted = new Events(store, strategiesOf(store, readChoice(store)).layout).newAlbums().size; store.close();
  assert.equal((await ok('getClassification') as Classification).newAlbums.albums, wanted);
});
test('쓰다 만 백업은 백업으로 세지 않고 치운다', async (t) => {
  const { ok, host, paths } = setup(t, async () => ''), dir = join(paths.databaseDir, 'Backups'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'auto-20270101T000000000Z.db.part'), 'x'); writeFileSync(join(dir, 'mine.db.part'), 'x');
  await ok('saveSchedule', { rule: { ...RULE, job: 'backup' } }); await ok('runSchedule', { scheduleId: 1 }); await host.idle();
  const left = readdirSync(dir).sort(); assert.equal(left.length, 2); assert.match(left[0]!, /^auto-.*Z\.db$/); assert.equal(left[1], 'mine.db.part');
});
