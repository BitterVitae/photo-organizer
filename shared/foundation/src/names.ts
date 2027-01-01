import { CATEGORIES, THEMES, type CategoryCode, type Theme } from './analysis.ts';
import { c, msg, t } from './i18n.ts';

/**
 * 사용자가 정한 카테고리와 사진 내용의 이름(결정 0011). 코드와 DB 는 바뀌지 않는 키로만 가리키고, 이름은 보여 주거나 앨범을 만들 때 여기서 찾는다.
 * inAlbums 가 꺼져 있으면 화면에서만 쓰고 앨범과 폴더는 기본 이름 그대로다.
 */
export type Names = Readonly<Record<string, string>>;
export type Naming = { names: Names; inAlbums: boolean };
export const themeKey = (theme: Theme): string => `THEME:${theme}`;
/** 이름 앞에 붙이기를 권하는 이모지 */
export const EMOJI: Readonly<Record<string, string>> = {
  ...{ TRAVEL_ABROAD: '✈️', TRAVEL_DOMESTIC: '🚆', HIKING: '⛰️', EXHIBITION: '🖼️', PERFORMANCE: '🎤', BUSINESS: '💼', OUTING: '🧺', DAILY: '☕', CAPTURE: '📱', RECEIVED: '📥', UNKNOWN: '❔' } satisfies Record<CategoryCode, string>,
  ...Object.fromEntries(Object.entries({ FOOD: '🍽️', DOCUMENT: '📄', ANIMAL: '🐾', FASHION: '👕', NATURE: '🌿', CITY: '🏙️', VEHICLE: '🚗', ART: '🎨', OTHER: '✨' } satisfies Record<Theme, string>).map(([theme, emoji]) => [themeKey(theme as Theme), emoji])),
};
/** 이모지 고르는 판. 여기 없는 것은 ⌃⌘스페이스로 직접 넣는다. */
export const EMOJI_GROUPS: readonly { name: string; emoji: readonly string[] }[] = [
  { name: msg('여행'), emoji: ['✈️', '🌏', '🧳', '🚆', '🚢', '🏖️', '🏝️', '🏨', '🗺️', '🗼', '🏯', '🎡', '⛺', '♨️'] },
  { name: msg('활동'), emoji: ['⛰️', '🥾', '🎤', '🎬', '🖼️', '🎨', '🎮', '📚', '⚽', '🏃', '🚴', '🏊', '⛷️', '🎣'] },
  { name: msg('사람과 기념일'), emoji: ['👨‍👩‍👧', '👶', '👫', '🧑‍🤝‍🧑', '💍', '👰', '🎂', '🎉', '🎁', '🎓', '❤️', '👕', '💼', '🏫'] },
  { name: msg('음식'), emoji: ['🍽️', '☕', '🍰', '🍜', '🍣', '🍕', '🍔', '🥩', '🍱', '🍺', '🍷', '🍎', '🧺', '🍳'] },
  { name: msg('동물과 자연'), emoji: ['🐾', '🐶', '🐱', '🐰', '🐦', '🌿', '🌸', '🍁', '🌻', '🌊', '🌅', '🌙', '⭐', '❄️'] },
  { name: msg('도시와 물건'), emoji: ['🏙️', '🏠', '🚗', '🚲', '📱', '📷', '💻', '📄', '🧾', '📥', '🛍️', '📌', '✨', '❔'] },
];
const firstLetter = (text: string): string => new Intl.Segmenter().segment(text)[Symbol.iterator]().next().value?.segment ?? '';
/** 그림으로 보이는 글자. ™ 처럼 글자로 보이는 것은 아니다. */
const PICTURE = /\p{Emoji_Presentation}|\ufe0f|\u20e3/u;
export const hasEmoji = (text: string): boolean => PICTURE.test(text);
/** 이모지를 모두 뺀 이름 */
export const plainName = (name: string): string => [...new Intl.Segmenter().segment(name)].map((x) => isEmoji(x.segment) ? ' ' : x.segment).join('').replace(/\s+/gu, ' ').trim();
/** 이모지 하나인지 */
export const isEmoji = (text: string): boolean => PICTURE.test(text) && firstLetter(text) === text;
/** 이름 맨 앞의 이모지. 없으면 빈 글자 */
export const emojiOf = (name: string): string => { const first = firstLetter(name.trim()); return isEmoji(first) ? first : ''; };
/** 맨 앞의 이모지를 바꾼다. 빈 글자를 주면 뗀다. */
export const withEmoji = (name: string, emoji: string): string => { const text = name.trim().slice(emojiOf(name).length).trim(); return emoji ? `${emoji} ${text}`.trim() : text; };

let now: Naming = { names: {}, inAlbums: false };
/** 화면은 바뀌면 다시 그려지는 값을 넘겨 여기에 담게 한다. */
export const shareNames = (holder: Naming): void => { now = Object.assign(holder, now); };
export const currentNames = (): Naming => ({ names: now.names, inAlbums: now.inAlbums });
export const setNames = (next: Naming): void => { now.names = next.names; now.inAlbums = next.inAlbums; };
const own = (key: string): string | undefined => Object.hasOwn(now.names, key) ? now.names[key] : undefined;

/** 기본 카테고리는 화면 언어로, 사용자가 더한 카테고리는 saved 그대로 */
export const baseCategory = (code: string, saved = code): string => Object.hasOwn(CATEGORIES, code) ? t(CATEGORIES[code as CategoryCode]) : saved;
/** 화면에 보여 줄 이름 */
export const categoryName = (code: string, saved?: string): string => own(code) ?? baseCategory(code, saved);
export const themeName = (theme: Theme): string => own(themeKey(theme)) ?? t(THEMES[theme]);
/** 사진 앱과 폴더에 쓸 이름. saved 는 DB 에 있는 이름이다. */
export const filedCategory = (code: string, saved: string): string => (now.inAlbums ? own(code) : undefined) ?? saved;
export const filedTheme = (theme: Theme): string => (now.inAlbums ? own(themeKey(theme)) : undefined) ?? c(THEMES[theme]);
