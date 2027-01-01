import { CONTENT_ALBUMS, LEARNED, type Learned, type Mark } from '@photo-organizer/api';
import { THEME_ALBUMS, type Theme } from '@photo-organizer/foundation';
import type { Store } from './store.ts';

/** 읽을 수 없으면 사건 앨범만 만든다. 기본값으로 돌아가면 고르지 않은 앨범이 생긴다. */
export function readContentAlbums(store: Store): readonly Theme[] {
  if (!parseLearned(store)) return []; // 제외한 장면을 잊은 채 앨범에 넣지 않는다.
  const saved = store.text('contentAlbums');
  if (saved === null) return THEME_ALBUMS;
  try { return CONTENT_ALBUMS.parse(JSON.parse(saved)); } catch { return []; }
}
const parseLearned = (store: Store): Learned | null => { try { return LEARNED.parse(JSON.parse(store.text('contentLabels') ?? '{}')); } catch { return null; } };
export const readLearned = (store: Store): Learned => parseLearned(store) ?? {};
export const readMarks = (store: Store): Mark[] => (store.db.prepare('SELECT photo_id photoId, theme, fits FROM content_marks ORDER BY photo_id, theme').all() as { photoId: string; theme: Mark['theme']; fits: number }[]).map((m) => ({ ...m, fits: m.fits === 1 }));

/** 부르는 쪽에서 트랜잭션으로 묶는다. */
export function saveContents(store: Store, contents: ReadonlyMap<string, readonly Theme[]>): void {
  store.db.exec('DELETE FROM photo_themes');
  const add = store.db.prepare('INSERT INTO photo_themes (photo_id, theme) VALUES (?,?)');
  for (const [id, themes] of contents) for (const theme of themes) add.run(id, theme);
}
/** 예시로 정하고 그 사진에 바로 쓴다. 바뀐 내용을 돌려준다. */
export function markContent(store: Store, { photoId, theme, fits }: Mark): Theme[] {
  const { db } = store;
  return store.transaction(() => {
    db.prepare('INSERT OR REPLACE INTO content_marks (photo_id, theme, fits) VALUES (?,?,?)').run(photoId, theme, Number(fits));
    if (fits) db.prepare('INSERT OR IGNORE INTO photo_themes (photo_id, theme) VALUES (?,?)').run(photoId, theme);
    else db.prepare('DELETE FROM photo_themes WHERE photo_id=? AND theme=?').run(photoId, theme);
    db.prepare("DELETE FROM photo_themes WHERE photo_id=? AND theme='OTHER'").run(photoId);
    db.prepare("INSERT INTO photo_themes (photo_id, theme) SELECT ?, 'OTHER' WHERE NOT EXISTS (SELECT 1 FROM photo_themes WHERE photo_id=?)").run(photoId, photoId);
    return (db.prepare('SELECT theme FROM photo_themes WHERE photo_id=? ORDER BY theme').all(photoId) as { theme: Theme }[]).map((r) => r.theme);
  });
}
