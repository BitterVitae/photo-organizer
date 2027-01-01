import { EN } from './en.ts';

/**
 * 문구는 한국어 원문이 열쇠다. 코드에는 한국어만 쓰고 영어는 en.ts 한 곳에 둔다.
 * 언어는 둘로 나뉜다. 화면 언어(t)는 언제든 바꾸고, 앨범·사건 이름의 언어(c)는 처음 정한 것을 지킨다.
 * 이름의 언어가 바뀌면 사진 앱에 같은 앨범이 다른 이름으로 또 생기기 때문이다.
 */
export const LANGUAGES = { en: 'English', ko: '한국어' } as const;
export type Language = keyof typeof LANGUAGES;
/** 값을 {0}, {1} 자리에 넣는다. 영어의 단수·복수처럼 값에 따라 달라지면 함수로 쓴다. */
export type Translation = string | ((...args: string[]) => string);
type Tag = (text: TemplateStringsArray | string, ...args: unknown[]) => string;

let ui: Language = 'ko', content: Language = 'ko';
export const language = (): Language => ui;
export const setLanguage = (to: Language): void => { ui = to; };
export const contentLanguage = (): Language => content;
export const setContentLanguage = (to: Language): void => { content = to; };
export const locale = (): string => (ui === 'ko' ? 'ko-KR' : 'en-US');
/** 한국어를 쓰는 Mac 이 아니면 영어다. */
export const languageOf = (tag: string | undefined): Language => (tag?.toLowerCase().startsWith('ko') ? 'ko' : 'en');
export const systemLanguage = (): Language => languageOf(Intl.DateTimeFormat().resolvedOptions().locale);

const keyOf = (text: TemplateStringsArray | string): string => typeof text === 'string' ? text : text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
function translate(to: Language, key: string, args: readonly string[]): string {
  const found: Translation = to === 'ko' ? key : EN[key] ?? key;
  return typeof found === 'function' ? found(...args) : found.replace(/\{(\d+)\}/g, (_, i: string) => args[Number(i)] ?? '');
}
const tag = (to: () => Language): Tag => (text, ...args) => translate(to(), keyOf(text), args.map(String));
/** 상수 표의 문구를 정해진 언어로 */
export const inLanguage = (to: Language, text: string): string => translate(to, text, []);
/** 화면·터미널·확인 창에 보여 줄 말 */
export const t: Tag = tag(() => ui);
/** 사진 앱과 폴더에 남는 이름 */
export const c: Tag = tag(() => content);
/** DB 에 저장할 말. 언어를 바꿔도 읽을 수 있게 원문으로 저장하고 보여 줄 때 localize 로 옮긴다. */
export const stored: Tag = tag(() => 'ko');
/** 상수 표의 문구. 보여 주는 곳에서 t 로 옮긴다. */
export const msg = <const T extends string>(text: T): T => text;

let patterns: { key: string; regex: RegExp }[] | undefined;
/** stored 로 저장한 말을 화면 언어로 옮긴다. 직접 만든 분류 전략의 문구처럼 모르는 말은 그대로 둔다. */
export function localize(text: string): string {
  if (ui === 'ko') return text;
  if (Object.hasOwn(EN, text)) return translate(ui, text, []);
  patterns ??= Object.keys(EN).filter((k) => k.includes('{0}')).sort((a, b) => b.length - a.length)
    .map((key) => ({ key, regex: new RegExp(`^${key.split(/\{\d+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)')}$`, 's') }));
  for (const { key, regex } of patterns) {
    const hit = regex.exec(text);
    if (hit) return translate(ui, key, hit.slice(1).map((a) => (Object.hasOwn(EN, a) ? translate(ui, a, []) : a)));
  }
  return text;
}
