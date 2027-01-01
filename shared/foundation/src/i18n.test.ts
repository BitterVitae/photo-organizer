import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EN } from './en.ts';
import { c, languageOf, localize, setContentLanguage, setLanguage, stored, t } from './i18n.ts';

const HANGUL = /[가-힣]/;
const root = new URL('../../../', import.meta.url).pathname;
const files = ['shared/*/src/**/*.ts', 'backend/*/src/**/*.ts', 'frontend/*/src/**/*.{ts,svelte}', 'scripts/*.{ts,mjs}'].flatMap((g) => globSync(g, { cwd: root }))
  .filter((f) => !/\.test\.ts$|testing\.ts$|foundation\/src\/(en|i18n|analysis)\.ts$|demo-library/.test(f));

/** 번역 함수에 넣은 원문을 꺼내고, 거기 들지 않은 한글은 남긴다. 안쪽에 또 든 `...` 도 따라간다. */
function scan(source: string): { keys: string[]; rest: string } {
  const keys: string[] = [];
  let rest = '';
  const template = (start: number): [string, number] => { // start 는 여는 ` 다음
    let key = '', i = start, n = 0;
    while (source[i] !== '`') {
      if (source[i] === '\\') { key += source[i + 1] === 'n' ? '\n' : source[i + 1]; i += 2; }
      else if (source.startsWith('${', i)) { key += `{${n++}}`; i = code(i + 2, true) + 1; }
      else key += source[i++];
    }
    return [key, i + 1];
  };
  const code = (start: number, inside = false): number => {
    let i = start, depth = 0;
    while (i < source.length) {
      const at = source.slice(i, i + 400), literal = /^(?:msg|t|c)\('((?:[^'\\]|\\.)*)'/.exec(at), before = source[i - 1] ?? ' ';
      if (at.startsWith('//') && /\s/.test(before)) { while (i < source.length && source[i] !== '\n') i++; }
      else if (at.startsWith('/*')) i = source.indexOf('*/', i) + 2;
      else if (at.startsWith('<!--')) i = source.indexOf('-->', i) + 3;
      else if (literal && !/[\w$.]/.test(before)) { keys.push(literal[1]!.replace(/\\(.)/g, '$1')); i += literal[0].length; }
      else if (/^(?:t|c|stored)`/.test(at) && !/[\w$.]/.test(before)) { const [key, end] = template(source.indexOf('`', i) + 1); keys.push(key); i = end; }
      else if (source[i] === '`') { const [key, end] = template(i + 1); rest += key; i = end; }
      else if (inside && source[i] === '{') { depth++; i++; }
      else if (inside && source[i] === '}') { if (depth-- === 0) return i; i++; }
      else rest += source[i++];
    }
    return i;
  };
  code(0);
  return { keys, rest };
}

test('모든 문구에 영어가 있고, 번역을 거치지 않는 한글과 쓰지 않는 번역이 없다', () => {
  const used = new Set<string>(), raw: string[] = [];
  for (const f of files) {
    const { keys, rest } = scan(readFileSync(root + f, 'utf8'));
    keys.forEach((k) => used.add(k));
    for (const line of rest.split('\n')) if (HANGUL.test(line) && !/^\s*--/.test(line)) raw.push(`${f}: ${line.trim()}`);
  }
  for (const k of scan(readFileSync(`${root}shared/foundation/src/analysis.ts`, 'utf8')).keys) used.add(k);
  assert.ok(used.size > 300, '문구를 찾지 못했다');
  const wanted = [...used].filter((k) => HANGUL.test(k));
  // 안내에 쓰는 언어 이름과, 이전 DB 를 옮기는 SQL 만 한글을 그대로 둔다.
  assert.deepEqual(raw.filter((l) => !/Language \/ 언어|\|\| '월'/.test(l)), []);
  assert.deepEqual(wanted.filter((k) => !Object.hasOwn(EN, k)), []);
  assert.deepEqual(Object.keys(EN).filter((k) => !used.has(k)), []);
});
test('영어 문구는 값을 빠뜨리지 않고 한글을 남기지 않는다', (ctx) => {
  ctx.after(() => setLanguage('ko'));
  setLanguage('en');
  for (const key of Object.keys(EN)) {
    const args = [...key.matchAll(/\{(\d+)\}/g)].map((_, i) => String(i + 3)), text = t(key, ...args);
    assert.doesNotMatch(text, HANGUL, key); assert.doesNotMatch(text, /undefined|\{\d\}/, key);
    if (key !== '{0}년 {1}월 {2}') for (const a of args) assert.ok(text.includes(a), `${key}: ${a}`);
  }
  assert.equal(t`{0}일 동안 {1}장`.length > 0, true);
  assert.equal(t`${1}일 동안 ${1}장`, '1 photo over 1 day'); assert.equal(t`${2}일 동안 ${'1,200'}장`, '1,200 photos over 2 days');
});
test('DB 에는 원문으로 저장하고 화면 언어로 보여 주며, 이름의 언어는 따로 둔다', (ctx) => {
  ctx.after(() => { setLanguage('ko'); setContentLanguage('ko'); });
  setLanguage('en');
  const saved = stored`${'등산'} 장면으로 인식된 사진 ${80}%`;
  assert.equal(saved, '등산 장면으로 인식된 사진 80%'); assert.equal(localize(saved), '80% of photos recognized as: Hikes');
  assert.equal(localize('내가 만든 전략의 이유'), '내가 만든 전략의 이유');
  assert.equal(c`${2026}년 ${3}월 ${c('일상')}`, '2026년 3월 일상');
  setContentLanguage('en'); assert.equal(c`${2026}년 ${3}월 ${c('일상')}`, 'Daily life, March 2026');
  setLanguage('ko'); assert.equal(localize(saved), saved);
  assert.deepEqual(['ko-KR', 'ko', 'en-US', 'ja-JP', undefined].map(languageOf), ['ko', 'ko', 'en', 'en', 'en']);
});
