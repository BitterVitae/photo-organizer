import { readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PATHS } from '@photo-organizer/foundation';

export const snapshotPrefix = (): string => join(tmpdir(), `${PATHS.snapshotPrefix}${process.pid}-`);

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}
/** 강제로 꺼진 프로그램이 남긴 보관함 DB 복사본을 지운다. 인물 이름처럼 읽지 않기로 한 정보도 들어 있다. */
export function cleanSnapshots(): void {
  for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith(PATHS.snapshotPrefix)) continue;
    const pid = Number(/^(\d+)-/.exec(name.slice(PATHS.snapshotPrefix.length))?.[1] ?? 0);
    if (pid === 0 || !alive(pid)) rmSync(join(tmpdir(), name), { recursive: true, force: true });
  }
}
