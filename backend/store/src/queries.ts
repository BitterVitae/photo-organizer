import type { AlbumInfo, Overview, PhotoFilter, PhotoItem, PhotoPage } from '@photo-organizer/api';
import { LIMITS, type Theme } from '@photo-organizer/foundation';
import { readStatus } from './status.ts';
import { PLANNABLE, type Store } from './store.ts';

export function readOverview(store: Store): Overview {
  const row = store.db.prepare(`SELECT COUNT(*) total, COALESCE(SUM(managed_path IS NOT NULL),0) saved,
    COALESCE(SUM(original_state='cloud_only'),0) cloudOnly, COALESCE(SUM(managed_path IS NULL AND NOT ${PLANNABLE}),0) unverified,
    (SELECT MAX(finished_at) FROM scans) lastCollectedAt FROM photos WHERE missing_since IS NULL`).get() as Omit<Overview, 'groups'>;
  return { ...row, groups: readStatus(store) };
}

export function readAlbums(store: Store): AlbumInfo[] {
  return (store.db.prepare(`SELECT album_path path, COUNT(*) count FROM album_entries JOIN photos USING (photo_id)
    WHERE missing_since IS NULL GROUP BY album_path ORDER BY album_path`).all() as AlbumInfo[]).map((a) => ({ ...a }));
}

export function readPhotos(store: Store, { album, eventId, theme, unassigned, offset }: PhotoFilter & { offset: number }): PhotoPage {
  const where = `p.missing_since IS NULL AND ($album IS NULL OR EXISTS
    (SELECT 1 FROM album_entries e WHERE e.photo_id=p.photo_id AND e.album_path=$album))
    AND ($eventId IS NULL OR ep.event_id=$eventId) AND ($theme IS NULL OR t.theme=$theme) AND ($unassigned=0 OR ep.event_id IS NULL)`;
  const from = 'FROM photos p LEFT JOIN event_photos ep USING (photo_id) LEFT JOIN photo_themes t USING (photo_id)';
  const filter = { $album: album ?? null, $eventId: eventId ?? null, $theme: theme ?? null, $unassigned: Number(unassigned ?? false) };
  const { total } = store.db.prepare(`SELECT COUNT(*) total ${from} WHERE ${where}`).get(filter) as { total: number };
  const label = (kind: string) => `(SELECT value FROM photo_labels l WHERE l.photo_id=p.photo_id AND l.kind='${kind}' LIMIT 1)`;
  const rows = store.db.prepare(`SELECT p.photo_id id, captured_local capturedLocal, ${label('country')} country, ${label('province')} province,
      media_type='video' isVideo, is_screenshot isScreenshot, original_state='cloud_only' cloudOnly, managed_path IS NOT NULL saved, ep.reason, t.theme
    ${from} WHERE ${where} ORDER BY captured_local ${eventId ? 'ASC' : 'DESC'}, p.photo_id LIMIT $limit OFFSET $offset`)
    .all({ ...filter, $limit: LIMITS.photosPerPage, $offset: offset }) as Record<string, string | number | null>[];
  const items = rows.map((r): PhotoItem => ({
    id: String(r.id), reason: r.reason as string | null, theme: r.theme as Theme | null, capturedLocal: r.capturedLocal as string | null, place: [r.country, r.province].filter(Boolean).join(' ') || null,
    isVideo: r.isVideo === 1, isScreenshot: r.isScreenshot === 1, cloudOnly: r.cloudOnly === 1, saved: r.saved === 1,
  }));
  return { total, items };
}

export function photoExists(store: Store, photoId: string): boolean {
  return store.db.prepare('SELECT 1 FROM photos WHERE photo_id=? AND missing_since IS NULL').get(photoId) !== undefined;
}
