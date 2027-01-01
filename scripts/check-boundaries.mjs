// 의존 방향 검사. 규칙은 .claude/rules/structure.md 와 같다.
import { setLanguage, systemLanguage, t } from '../shared/foundation/src/i18n.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

setLanguage(systemLanguage());

const ALLOWED = {
  'shared/foundation': [], 'shared/api': ['foundation'], 'backend/library': ['foundation', 'api'],
  'backend/store': ['foundation', 'api', 'library'], 'backend/engine': ['foundation', 'api', 'library', 'store'],
  'backend/host': ['foundation', 'api', 'library', 'store', 'engine'], 'frontend/ui': ['foundation', 'api'],
  'frontend/agent': ['foundation', 'api', 'engine', 'host'], 'frontend/desktop': ['foundation', 'api', 'engine', 'host', 'ui'],
};
// 시험 파일은 화면 묶음에 들어가지 않아 node: 를 쓸 수 있다.
const NO_NODE = ['shared/foundation', 'shared/api', 'frontend/ui'];
const errors = [];
for (const [pkg, allowed] of Object.entries(ALLOWED)) {
  for (const f of readdirSync(join(pkg, 'src'), { recursive: true })) {
    if (!/\.(ts|svelte)$/.test(f)) continue;
    const at = join(pkg, 'src', f);
    for (const [, name] of readFileSync(at, 'utf8').matchAll(/(?:from|import)\s*\(?'([^']+)'/g)) {
      const own = /^@photo-organizer\/([^/]+)/.exec(name)?.[1];
      if (own && !allowed.includes(own) && !(f.endsWith('.test.ts') && own === 'library')) errors.push(t`${at}: ${name} 을(를) 쓸 수 없는 층입니다.`);
      if (NO_NODE.includes(pkg) && ((name.startsWith('node:') && !f.endsWith('.test.ts')) || name === 'electron')) errors.push(t`${at}: 화면과 계약은 ${name} 을(를) 쓸 수 없습니다.`);
    }
  }
}
// 브라우저 저장소는 한 클래스로만 드나든다.
const STORAGE_OWNER = join('frontend/ui', 'src', 'browser-storage.ts');
for (const dir of ['frontend/ui/src', 'frontend/ui/web', 'frontend/desktop/src']) {
  for (const f of readdirSync(dir, { recursive: true })) {
    const at = join(dir, f);
    if (!/\.(ts|svelte|html)$/.test(f) || at === STORAGE_OWNER) continue;
    const used = /\b(?:localStorage|sessionStorage|indexedDB)\b/.exec(readFileSync(at, 'utf8'))?.[0];
    if (used) errors.push(t`${at}: ${used} 을(를) 직접 쓰지 말고 BrowserStorage 를 쓰세요.`);
  }
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(t`의존 방향 이상 없음`);
