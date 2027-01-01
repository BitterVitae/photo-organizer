import { execFileSync } from 'node:child_process';
import { languageOf, systemLanguage, type Language } from '@photo-organizer/foundation';

/** Mac 에서 고른 첫 번째 언어. 터미널의 LANG 은 Mac 의 언어와 다를 수 있어 먼저 보지 않는다. */
export function macLanguage(): Language {
  try { return languageOf(/"?([A-Za-z][\w-]*)"?/.exec(execFileSync('/usr/bin/defaults', ['read', '-g', 'AppleLanguages'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))?.[1]); }
  catch { return systemLanguage(); }
}
