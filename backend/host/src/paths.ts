import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { ENV, PATHS, t } from '@photo-organizer/foundation';

export type AppPaths = { library: string; dataDir: string; databaseDir: string; databaseFile: string; lockFile: string; tokenFile: string; originalsDir: string; albumsDir: string; stagingDir: string };

/** 심볼릭 링크와 대소문자를 풀어 실제 위치를 구한다. 아직 없는 부분은 있는 데까지만 푼다. */
function realLocation(path: string): string {
  try { return realpathSync.native(path); }
  catch { return dirname(path) === path ? path : join(realLocation(dirname(path)), basename(path)); }
}

export function resolvePaths(env: NodeJS.ProcessEnv = process.env, home = homedir()): AppPaths {
  const library = resolve(env[ENV.library] ?? join(home, PATHS.library));
  const dataDir = resolve(env[ENV.dataDir] ?? join(home, PATHS.dataDir));
  if ((realLocation(dataDir) + sep).startsWith(realLocation(library) + sep)) {
    throw new Error(t`데이터 폴더는 사진 보관함 안에 둘 수 없습니다.`);
  }
  const databaseDir = join(dataDir, PATHS.databaseDir);
  return { library, dataDir, databaseDir, databaseFile: join(databaseDir, PATHS.databaseFile),
    lockFile: join(databaseDir, PATHS.lockFile), tokenFile: join(databaseDir, PATHS.tokenFile),
    originalsDir: join(dataDir, PATHS.originalsDir), albumsDir: join(dataDir, PATHS.albumsDir), stagingDir: join(dataDir, PATHS.stagingDir) };
}
