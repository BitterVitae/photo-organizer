import { constants } from 'node:fs';
import { copyFile, link, mkdir, mkdtemp, readdir, rm, rmdir, stat, statfs, unlink } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { StopError } from '@photo-organizer/api';
import { LIBRARY, SYNC, t } from '@photo-organizer/foundation';
import { sha256 } from '@photo-organizer/library';
import type { OriginalExporter } from './exporter.ts';
import type { FolderOperation, Operation, Store, SyncPlans } from '@photo-organizer/store';

export type RunResult = { done: number; failed: number; stopped: boolean };

const normalExt = (path: string) => extname(path).toLowerCase().replace(/^\.jpeg$/, '.jpg');
const swapExt = (path: string, ext: string) => path.slice(0, path.length - extname(path).length) + ext;
/** 경로와 앨범 이름이 기록에 남지 않게 파일 시스템 오류는 번호만 남긴다. */
const reasonOf = (e: NodeJS.ErrnoException) => (e.syscall ? t`파일을 읽거나 쓰지 못했습니다. (${e.code})` : e.message);

/** 승인된 계획만 실행한다. 끝난 사진은 건너뛰므로 중단해도 이어서 할 수 있다. */
export async function runPlan(plans: SyncPlans, planId: number, dirs: { stagingDir: string; albumsDir: string }, exporter: OriginalExporter,
  onProgress?: (r: RunResult, total: number) => void): Promise<RunResult> {
  const plan = plans.get(planId);
  if (plan.status !== 'approved') throw new Error(t`계획 ${planId} 은(는) 승인되지 않아 실행할 수 없습니다. (상태: ${plan.status})`);
  // 강제 종료로 남은 임시 파일을 치운다. 이 폴더는 프로그램만 쓴다.
  await rm(dirs.stagingDir, { recursive: true, force: true });
  await mkdir(dirs.stagingDir, { recursive: true, mode: 0o700 });
  const disk = await statfs(dirs.stagingDir);
  if (disk.bavail * disk.bsize < plan.bytes + SYNC.reserveBytes) throw new StopError(t`디스크 여유 공간이 부족합니다.`);

  const files = plans.remaining(planId), total = files.length + plans.remainingFolders(planId).length;
  const result: RunResult = { done: 0, failed: 0, stopped: false };
  // 사진 앱에서 받는 일만 센다. 파일 하나하나의 문제로는 나머지를 멈추지 않는다.
  let streak = 0;
  const step = async (work: (staging: string) => Promise<void>, fail: (message: string) => void) => {
    const staging = await mkdtemp(join(dirs.stagingDir, 'item-'));
    try { await work(staging); result.done++; }
    catch (e) { fail(reasonOf(e as Error)); result.failed++; }
    finally { await rm(staging, { recursive: true, force: true }); }
    onProgress?.(result, total);
    result.stopped = streak >= SYNC.maxConsecutiveFailures;
  };
  const counted: OriginalExporter = {
    export: (id, folder) => exporter.export(id, folder).then(() => { streak = 0; }, (e: Error) => { streak++; throw e; }),
  };
  for (const op of files) {
    if (result.stopped) break;
    await step(async (staging) => {
      const { hash, extras } = await transfer(op, staging, counted);
      plans.complete(planId, op.photoId, hash, extras);
    }, (m) => plans.fail(planId, op.photoId, m));
  }
  // 원본을 다 받은 뒤에 읽어야 새로 받은 경로가 들어 있다.
  const waiting = new Set(plans.remaining(planId).map((o) => o.photoId));
  for (const op of plans.remainingFolders(planId)) {
    if (waiting.has(op.photoId)) continue; // 원본을 못 받은 이유는 그 사진에 이미 남아 있다.
    await step(async (staging) => {
      if (op.action === 'add' || !plans.sharesFolder(op)) await applyFolder(op, staging, dirs.albumsDir);
      plans.completeFolder(planId, op);
    }, (m) => plans.failFolder(planId, op, m));
  }
  if (plans.remaining(planId).length + plans.remainingFolders(planId).length === 0) plans.finish(planId);
  return result;
}

/** 앨범 폴더의 파일은 Originals 의 복제본(APFS clone)이라 용량을 거의 쓰지 않는다. */
async function applyFolder(op: FolderOperation, staging: string, albumsDir: string): Promise<void> {
  if (!op.managedPath) throw new Error(t`관리 폴더에서 원본이 사라졌습니다. 새 계획으로 다시 받은 뒤 이어서 실행하세요.`);
  const folder = join(albumsDir, op.albumPath);
  const sources = [op.managedPath, ...(op.managedExtras ? JSON.parse(op.managedExtras) as string[] : [])];
  if (op.action === 'add') {
    for (const source of sources) {
      const clone = join(staging, basename(source));
      await copyFile(source, clone, constants.COPYFILE_FICLONE);
      await place(clone, join(folder, basename(source)));
    }
    return;
  }
  // 빼기: Originals 에 같은 내용이 남아 있는 파일만 지운다. 사용자가 고친 파일은 그대로 둔다.
  const targets: string[] = [];
  for (const source of sources) {
    const target = join(folder, basename(source));
    if (!(await stat(target).catch(() => null))) continue;
    if ((await sha256(target)) !== (await sha256(source))) throw new Error(t`내용이 바뀐 파일이라 남겨 둡니다: ${basename(target)}`);
    targets.push(target);
  }
  for (const target of targets) await unlink(target);
  for (let dir = folder; dir !== albumsDir; dir = dirname(dir)) if (!(await rmdir(dir).then(() => true, () => false))) break;
}

async function transfer(op: Operation, staging: string, exporter: OriginalExporter): Promise<{ hash: string; extras: string[] }> {
  let primary: string, others: string[];
  if (op.method === 'copy') {
    primary = join(staging, 'primary' + extname(op.sourcePath));
    await copyFile(op.sourcePath, primary, constants.COPYFILE_FICLONE);
    others = [];
    if (op.livePairPath) {
      const pair = join(staging, 'pair' + extname(op.livePairPath));
      await copyFile(op.livePairPath, pair, constants.COPYFILE_FICLONE);
      others.push(pair);
    }
  } else {
    await exporter.export(op.photoId, staging);
    const files = (await readdir(staging)).map((f) => join(staging, f));
    const match = files.filter((f) => normalExt(f) === normalExt(op.sourcePath));
    if (match.length !== 1) throw new Error(t`내보낸 파일에서 원본을 찾지 못했습니다. (파일 ${files.length}개)`);
    primary = match[0]!;
    others = files.filter((f) => f !== primary);
  }
  if ((await stat(primary)).size === 0) throw new Error(t`빈 파일입니다.`);
  const hash = await sha256(primary);
  // 계획 때 iCloud 에만 있던 사진은 견줄 해시가 없어 지금 원본과 견준다.
  const expected = op.expectedHash ?? (op.method === 'copy' ? await sha256(op.sourcePath) : hash);
  if (hash !== expected) throw new Error(t`계획을 만든 뒤 원본이 바뀌었습니다. 이 계획을 취소하고 새로 만드세요.`);
  if (op.isLive && !others.some((f) => normalExt(f) === LIBRARY.livePairExt)) throw new Error(t`라이브 포토의 동영상을 받지 못했습니다.`);
  const extras = others.map((from) => ({ from, to: swapExt(op.targetPath, extname(from).toLowerCase()) }));
  if (new Set([op.targetPath, ...extras.map((x) => x.to)]).size !== extras.length + 1) throw new Error(t`저장할 파일 이름이 겹칩니다.`);
  for (const x of extras) await place(x.from, x.to);
  await place(primary, op.targetPath, hash);
  return { hash, extras: extras.map((x) => x.to) };
}

/** 이미 있는 파일은 절대 덮어쓰지 않는다. 내용이 같으면 전에 끝낸 것으로 본다. */
async function place(from: string, to: string, hash?: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true, mode: 0o700 });
  try { await link(from, to); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    if ((await sha256(to)) !== (hash ?? await sha256(from))) throw new Error(t`다른 내용의 파일이 이미 있습니다: ${basename(to)}`);
  }
}

const gone = (path: string) => stat(path).then(() => false, (e: NodeJS.ErrnoException) => e.code === 'ENOENT');
/** 관리 폴더에서 직접 지운 원본과 앨범 복제본을 찾아 다음 계획에 다시 넣는다. */
export async function forgetLostFiles(store: Store, albumsDir: string): Promise<void> {
  const lost: string[] = [];
  for (const f of store.managedFiles()) {
    if ((await Promise.all(f.paths.map(gone))).includes(true)) lost.push(f.id);
    for (const album of f.albums) if ((await Promise.all(f.paths.map((p) => gone(join(albumsDir, album, basename(p)))))).includes(true)) store.forgetAlbumFile(f.id, album);
  }
  store.forgetManaged(lost);
}
