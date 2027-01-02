import { STORAGE } from '@photo-organizer/foundation';

/** 저장하는 값의 타입. 이름과 저장 위치는 `STORAGE.keys` 에 있다. */
type Values = { sidebarExpanded: string[]; regroupNoticeDismissed: string; gatewayToken: string };
type Key = keyof Values;
type Area = (typeof STORAGE.keys)[Key]['area'];

/** 저장된 값은 사용자가 고쳤거나 깨졌을 수 있어 읽을 때마다 검사한다. 못 쓰는 값이면 기본값을 준다. */
const READ: { [K in Key]: (saved: unknown) => Values[K] } = {
  sidebarExpanded: (saved) => (Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : []),
  regroupNoticeDismissed: (saved) => (typeof saved === 'string' ? saved : ''),
  gatewayToken: (saved) => (typeof saved === 'string' ? saved : ''),
};

/**
 * localStorage 와 sessionStorage 를 드나드는 유일한 통로. 다른 곳에서 직접 쓰면 `check-boundaries` 가 막는다.
 * 만들 때 표에 없는 이 앱의 옛 값을 지운다. 저장소가 막혀 있어도 화면은 기본값으로 돈다.
 */
export class BrowserStorage {
  readonly #open: Record<Area, () => Storage>;

  constructor(open: Record<Area, () => Storage> = { local: () => localStorage, session: () => sessionStorage }) {
    this.#open = open;
    this.#removeUnknown('local');
    this.#removeUnknown('session');
  }

  get<K extends Key>(key: K): Values[K] {
    const { area, name } = STORAGE.keys[key];
    let saved: unknown = null;
    try { saved = JSON.parse(this.#open[area]().getItem(name) ?? 'null'); } catch { /* 깨졌거나 막혔으면 기본값 */ }
    return READ[key](saved);
  }

  set<K extends Key>(key: K, value: Values[K]): void {
    const { area, name } = STORAGE.keys[key];
    try { this.#open[area]().setItem(name, JSON.stringify(value)); } catch { /* 저장하지 못해도 지금 화면은 그대로 쓴다 */ }
  }

  #removeUnknown(area: Area): void {
    const known = new Set<string>(Object.values(STORAGE.keys).filter((k) => k.area === area).map((k) => k.name));
    try {
      const store = this.#open[area]();
      const names = Array.from({ length: store.length }, (_, i) => store.key(i) ?? '');
      for (const name of names) if (name.startsWith(STORAGE.prefix) && !known.has(name)) store.removeItem(name);
    } catch { /* 막혀 있으면 지울 것도 없다 */ }
  }
}

export const browserStorage = new BrowserStorage();
