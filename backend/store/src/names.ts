import { NAMING, type SavedNaming } from '@photo-organizer/api';
import { c, inLanguage, type Language, LANGUAGES, type Naming, THEME_ALBUMS, THEMES, themeKey, t, CATEGORIES, type CategoryCode, type Theme } from '@photo-organizer/foundation';
import { folderKey, folderName } from '@photo-organizer/library';
import type { Store } from './store.ts';

/** 저장한 적이 없거나 읽을 수 없으면 null */
export function readNaming(store: Store): SavedNaming | null {
  const saved = store.text('names');
  if (saved === null) return null;
  try { return NAMING.parse(JSON.parse(saved)); } catch { return null; }
}
/** 저장한 이름을 읽을 수 없다. 기본 이름으로 동기화하면 앨범이 또 생긴다. */
export const isNamingLost = (store: Store): boolean => store.text('names') !== null && readNaming(store) === null;

type Category = { code: string; name: string };
export const readCategories = (store: Store): Category[] => store.db.prepare('SELECT code, name FROM categories WHERE is_active ORDER BY sort_order').all() as Category[];

/** 카테고리를 지운 뒤의 이름. 그 이름으로 만든 앨범이 있으면 다른 항목이 쓰지 못하게 남기고, 없으면 풀어 준다. */
export function withoutCategory(store: Store, { code, name }: Category): SavedNaming {
  const { names, inAlbums, used } = readNaming(store) ?? { names: {}, inAlbums: false, used: {} };
  const albums = new Set((store.db.prepare('SELECT album_path path FROM app_albums').all() as { path: string }[]).flatMap((x) => x.path.split('/').map(folderKey)));
  const base = folderKey(folderName(name)), left = Object.entries(used).filter(([path, owner]) => owner.key !== code || albums.has(path));
  const kept = Object.fromEntries(left);
  if (albums.has(base) || left.some(([, owner]) => owner.key === code)) kept[base] ??= { key: code, name };
  return { names: Object.fromEntries(Object.entries(names).filter(([key]) => key !== code)), inAlbums, used: kept };
}

/**
 * 비운 이름과 모르는 키를 빼고, 두 항목이 한 앨범으로 섞이는 이름을 막는다.
 * 앨범은 경로로 찾으므로 다른 항목의 기본 이름이나 전에 앨범에 쓴 이름(used)도 쓸 수 없다. more 는 새로 더할 카테고리다.
 */
export function checkNaming(store: Store, { names, inAlbums }: Naming, more: Category[] = []): SavedNaming {
  const categories = [...readCategories(store), ...more], known = new Set([...categories.map((x) => x.code), ...Object.keys(THEMES).map((x) => themeKey(x as Theme))]);
  const kept = Object.fromEntries(Object.entries(names).flatMap(([key, text]) => { const name = text.normalize('NFC').trim(); return known.has(key) && name ? [[key, name] as const] : []; }));
  const items = [
    ...categories.map(({ code, name }) => ({ key: code, filed: name, shown: (to: Language) => Object.hasOwn(CATEGORIES, code) ? inLanguage(to, CATEGORIES[code as CategoryCode]) : name })),
    ...THEME_ALBUMS.map((x) => ({ key: themeKey(x), filed: c(THEMES[x]), shown: (to: Language) => inLanguage(to, THEMES[x]) })),
  ];
  const own = (key: string) => Object.hasOwn(kept, key) ? kept[key] : undefined, pathOf = (name: string) => folderKey(folderName(name));
  // 전부터 겹쳐 있던 이름 때문에 다른 이름까지 못 바꾸지 않도록, 이번에 정하거나 더한 것만 막는다.
  const touched = (key: string) => own(key) !== undefined || more.some((x) => x.code === key);
  for (const to of Object.keys(LANGUAGES) as Language[]) {
    const seen = new Map<string, string>();
    for (const { key, shown } of items) {
      const name = own(key) ?? shown(to), other = seen.get(pathOf(name));
      if (other !== undefined && (touched(key) || touched(other))) throw new Error(t`'${name}' 이름이 겹칩니다. 서로 다르게 정해 주세요.`);
      seen.set(pathOf(name), key);
    }
  }
  const made = store.db.prepare('SELECT 1 FROM app_albums LIMIT 1').get() !== undefined, used = { ...(made ? readNaming(store)?.used : {}) };
  const owners = new Map(items.map((x) => [pathOf(x.filed), { key: x.key, name: x.filed }]));
  for (const [path, owner] of Object.entries(used)) owners.set(path, owner);
  // 지웠던 카테고리를 같은 이름으로 다시 더하면 그 이름들을 이어받는다.
  for (const { code, name } of more) for (const path of [name, own(code) ?? name].map(pathOf)) {
    const gone = owners.get(path)?.key;
    if (gone === undefined || known.has(gone)) continue;
    for (const [at, owner] of Object.entries(used)) if (owner.key === gone) owners.set(at, used[at] = { key: code, name: owner.name });
  }
  for (const { key, filed } of items) {
    if (!touched(key)) continue;
    const name = (inAlbums ? own(key) : undefined) ?? filed, owner = owners.get(pathOf(name));
    // 대소문자만 다른 이름도 전에 만든 앨범과 같은 폴더가 된다.
    if (owner && (owner.key !== key || (made && owner.name !== name))) throw new Error(t`'${name}' 은(는) 앨범에 이미 쓰는 이름입니다. 다른 이름을 정해 주세요.`);
    if (inAlbums && own(key) !== undefined) used[pathOf(name)] = { key, name };
  }
  return { names: kept, inAlbums, used };
}
