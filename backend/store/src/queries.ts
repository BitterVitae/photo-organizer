import type { AlbumInfo, Overview, PhotoFilter, PhotoItem, PhotoPage } from '@photo-organizer/api';
import { LIMITS, localize, type Theme } from '@photo-organizer/foundation';
import { readStatus } from './status.ts';
import { PLANNABLE, type Store } from './store.ts';

export function readOverview(store: Store): Overview {
  const row = store.db.prepare(`SELECT COUNT(*) total, COALESCE(SUM(managed_path IS NOT NULL),0) saved,
    COALESCE(SUM(original_state='cloud_only'),0) cloudOnly, COALESCE(SUM(managed_path IS NULL AND NOT ${PLANNABLE}),0) unverified,
    (SELECT MAX(finished_at) FROM scans) lastCollectedAt FROM photos WHERE missing_since IS NULL`).get() as Omit<Overview, 'groups'>;
  return { ...row, groups: readStatus(store) };
}

/** 사진 앱에 있는 앨범 전부. 연도 폴더 밖의 앨범과 빈 앨범도 있고, 순서도 사진 앱과 같다. */
export function readAlbums(store: Store): AlbumInfo[] {
  return (store.db.prepare(`SELECT a.album_path path, COUNT(p.photo_id) count, COALESCE(SUM(p.rowid*p.rowid),0) mark FROM library_albums a LEFT JOIN library_entries e USING (album_path)
    LEFT JOIN photos p ON p.photo_id=e.photo_id AND p.missing_since IS NULL GROUP BY a.album_path ORDER BY a.position`).all() as AlbumInfo[]).map((a) => ({ ...a }));
}

export function readPhotos(store: Store, { album, eventId, theme, unassigned, offset }: PhotoFilter & { offset: number }): PhotoPage {
  const where = `p.missing_since IS NULL AND ($album IS NULL OR EXISTS
    (SELECT 1 FROM library_entries e WHERE e.photo_id=p.photo_id AND e.album_path=$album))
    AND ($eventId IS NULL OR ep.event_id=$eventId) AND ($theme IS NULL OR EXISTS (SELECT 1 FROM photo_themes t WHERE t.photo_id=p.photo_id AND t.theme=$theme)) AND ($unassigned=0 OR ep.event_id IS NULL)`;
  const from = 'FROM photos p LEFT JOIN event_photos ep USING (photo_id)';
  const filter = { $album: album ?? null, $eventId: eventId ?? null, $theme: theme ?? null, $unassigned: Number(unassigned ?? false) };
  const { total } = store.db.prepare(`SELECT COUNT(*) total ${from} WHERE ${where}`).get(filter) as { total: number };
  const label = (kind: string) => `(SELECT value FROM photo_labels l WHERE l.photo_id=p.photo_id AND l.kind='${kind}' LIMIT 1)`;
  const rows = store.db.prepare(`SELECT p.photo_id id, captured_local capturedLocal, ${label('country')} country, ${label('province')} province,
      media_type='video' isVideo, is_screenshot isScreenshot, original_state='cloud_only' cloudOnly, managed_path IS NOT NULL saved, ep.reason,
      (SELECT group_concat(theme) FROM photo_themes t WHERE t.photo_id=p.photo_id) themes
    ${from} WHERE ${where} ORDER BY captured_local ${eventId ? 'ASC' : 'DESC'}, p.photo_id LIMIT $limit OFFSET $offset`)
    .all({ ...filter, $limit: LIMITS.photosPerPage, $offset: offset }) as Record<string, string | number | null>[];
  const items = rows.map((r): PhotoItem => ({
    id: String(r.id), reason: r.reason === null ? null : localize(String(r.reason)), themes: r.themes === null ? [] : String(r.themes).split(',') as Theme[], capturedLocal: r.capturedLocal as string | null, place: [r.country, r.province].filter(Boolean).join(' ') || null,
    isVideo: r.isVideo === 1, isScreenshot: r.isScreenshot === 1, cloudOnly: r.cloudOnly === 1, saved: r.saved === 1,
  }));
  return { total, items };
}

/** 크게 볼 때 읽을 원본. 동영상이거나 Mac 에 없으면 null. 가린 사진과 지운 사진은 DB 에서 이미 빠져 있다. */
export function originalPath(store: Store, photoId: string): string | null {
  const row = store.db.prepare("SELECT CASE WHEN original_state='local' THEN file_path ELSE managed_path END path FROM photos WHERE photo_id=? AND missing_since IS NULL AND media_type='photo'").get(photoId) as { path: string | null } | undefined;
  return row?.path ?? null;
}
export function photoExists(store: Store, photoId: string): boolean {
  return store.db.prepare('SELECT 1 FROM photos WHERE photo_id=? AND missing_since IS NULL').get(photoId) !== undefined;
}
