import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { PATHS, t } from '@photo-organizer/foundation';

/** 사진 앱은 늘 실제 보관함을 연다. */
export const isPhotosAppLibrary = (library: string): boolean => library === join(homedir(), PATHS.library);
/** macOS 가 사진 앱 제어를 막았을 때의 번호 */
const NOT_ALLOWED = '-1743';
/** 시험용 보관함으로 실행 중이면 부르지 않는다. */
export async function runPhotosScript(library: string, script: string, args: string[], failure: string): Promise<string> {
  if (!isPhotosAppLibrary(library)) throw new Error(t`기본 사진 보관함이 아니어서 사진 앱을 쓸 수 없습니다.`);
  try { return (await promisify(execFile)('osascript', ['-e', script, ...args])).stdout.trim(); }
  catch (e) {
    const code = /\((-?\d+)\)\s*$/.exec((e as { stderr?: string }).stderr ?? '')?.[1];
    throw new Error(`${failure} (${code ?? t`알 수 없는 오류`})${code === NOT_ALLOWED ? t` 시스템 설정의 '개인정보 보호 및 보안 › 자동화' 에서 사진 앱 제어를 허용해 주세요.` : ''}`);
  }
}
