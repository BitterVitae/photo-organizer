import { access, mkdir, readdir, rename, rm, statfs, unlink } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { StopError } from '@photo-organizer/api';
import { LIBRARY, PATHS, SCHEDULE, SYNC, t } from '@photo-organizer/foundation';
import { cleanSnapshots } from '@photo-organizer/library';
import type { Store } from '@photo-organizer/store';
import type { AppPaths } from './paths.ts';

const sound = (db: DatabaseSync) => (db.prepare('PRAGMA quick_check(1)').get() as { quick_check: string }).quick_check === 'ok';
/** 자동 백업이 만든 이름만 맞는다. 사용자가 둔 다른 파일은 지우지 않는다. */
const BACKUP = /^auto-\d{8}T\d{9}Z\.db$/, PART = /^auto-\d{8}T\d{9}Z\.db\.part(-journal)?$/;

/** 쓰는 중인 DB 도 온전하게 복사되는 VACUUM INTO 를 쓴다. 다시 열어 확인한 뒤에만 이름을 붙이고 오래된 것을 지운다. 쓰다 만 것은 백업으로 세지 않는다. */
export async function backupDatabase(store: Store, paths: AppPaths, now = new Date()): Promise<string> {
  const dir = join(paths.databaseDir, PATHS.backupsDir), file = join(dir, `auto-${now.toISOString().replace(/[-:.]/g, '')}.db`);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  for (const name of await readdir(dir)) if (PART.test(name)) await unlink(join(dir, name));
  const part = `${file}.part`;
  try {
    store.db.prepare('VACUUM INTO ?').run(part);
    const copy = new DatabaseSync(part, { readOnly: true });
    try { if (!sound(copy)) throw new Error(t`백업한 DB 가 온전하지 않아 지웠습니다.`); } finally { copy.close(); }
    await rename(part, file);
  } catch (e) { await rm(part, { force: true }); throw e; }
  const old = (await readdir(dir)).filter((f) => BACKUP.test(f)).sort().slice(0, -SCHEDULE.keepBackups);
  for (const name of old) await unlink(join(dir, name));
  return t`DB 를 백업했습니다. 백업 ${Math.min((await readdir(dir)).filter((f) => BACKUP.test(f)).length, SCHEDULE.keepBackups)}개를 보관합니다.`;
}

export const isLowDisk = (disk: { bavail: number; bsize: number }): boolean => disk.bavail * disk.bsize < SYNC.reserveBytes;
/** 문제가 있으면 한꺼번에 모아 던진다. */
export async function checkHealth(store: Store, paths: AppPaths): Promise<string> {
  const readable = await access(join(paths.library, LIBRARY.mainDb), constants.R_OK).then(() => true, () => false);
  const disk = await statfs(paths.databaseDir);
  const problems = [
    sound(store.db) ? null : t`DB 가 손상됐습니다. 최근 백업으로 되돌려야 합니다.`,
    readable ? null : t`사진 보관함을 읽을 수 없습니다. 위치와 권한을 확인하세요.`,
    isLowDisk(disk) ? t`디스크 여유 공간이 ${SYNC.reserveBytes / 1024 ** 3} GB 보다 적습니다.` : null,
  ].filter((p) => p !== null);
  if (problems.length) throw new StopError(problems.join(' '));
  return t`DB, 사진 보관함, 디스크에 문제가 없습니다.`;
}

/** 꺼진 프로그램이 남긴 보관함 DB 복사본과 받다 만 파일만 지운다. 작업 잠금을 잡은 채 부른다. */
export async function cleanTemporary(paths: AppPaths): Promise<string> {
  cleanSnapshots();
  await rm(paths.stagingDir, { recursive: true, force: true });
  return t`임시 파일을 정리했습니다.`;
}
