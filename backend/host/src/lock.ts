import { t } from '@photo-organizer/foundation';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * 웹·Electron·CLI 가 같은 데이터 폴더에서 동시에 작업하지 못하게 한다.
 * SQLite 의 배타 잠금은 프로그램이 강제로 꺼져도 운영체제가 풀어 주므로 남은 잠금을 치울 필요가 없다.
 */
export async function withLock<T>(file: string, work: () => Promise<T>): Promise<T> {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  try {
    try { db.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE'); }
    catch (e) { throw /locked|busy/.test((e as Error).message) ? new Error(t`다른 창이나 프로그램에서 작업이 진행 중입니다.`) : e; }
    return await work();
  } finally { db.close(); }
}
