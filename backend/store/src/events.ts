import { randomUUID } from 'node:crypto';
import type { AlbumCount, Classification, EventInfo, EventStatus } from '@photo-organizer/api';
import { ANALYSIS, CATEGORIES, MONTHLY, THEME_ALBUMS, THEMES, PATHS, type Theme } from '@photo-organizer/foundation';
import { folderKey, folderName } from '@photo-organizer/library';
import type { Store } from './store.ts';

export type PhotoRow = {
  id: string; local: string | null; lat: number | null; lon: number | null; altitude: number | null;
  isScreenshot: boolean; sourceApp: string | null; labels: { kind: string; value: string }[];
};
export type NewEvent = {
  title: string; category: string; startDate: string | null; endDate: string | null; place: string | null;
  confidence: number; evidence: string[]; warnings: string[]; photos: { photoId: string; confidence: number; reason: string }[];
};
/** 새 규칙에 따라 확정한 사건 사이에서 옮길 사진 */
export type RuleMove = { photoId: string; from: string; to: string; confidence: number; reason: string };
type EventRow = Omit<EventInfo, 'evidence' | 'warnings' | 'edited' | 'cover'> & { evidence: string; warnings: string; edited: number };

const COVER = 4;
const BY_USER = { confidence: 1, reason: '직접 옮김' };
/** 사용자가 손댄 사건은 다시 분석해도 그대로 둔다. */
const KEPT = "(status<>'candidate' OR edited=1)";

export class Events {
  readonly store: Store;
  constructor(store: Store) {
    this.store = store;
    const add = store.db.prepare('INSERT OR IGNORE INTO categories (code, name, sort_order) VALUES (?,?,?)');
    store.transaction(() => Object.entries(CATEGORIES).forEach(([code, name], i) => add.run(code, name, i)));
    // 폴더 이름 규칙이 바뀌기 전에 만든 사건을 새 규칙으로 맞춘다.
    const old = store.db.prepare("SELECT event_id id FROM events WHERE album_name=''").all() as { id: string }[];
    store.transaction(() => old.forEach((e) => this.#folder(e.id)));
  }

  /** 날짜를 믿을 수 없는 사진은 local 을 비워 미분류로 보낸다. */
  photos(): PhotoRow[] {
    const { db } = this.store, labels = new Map<string, { kind: string; value: string }[]>();
    for (const l of db.prepare('SELECT photo_id id, kind, value FROM photo_labels').all() as { id: string; kind: string; value: string }[]) {
      const list = labels.get(l.id); if (list) list.push(l); else labels.set(l.id, [l]);
    }
    return (db.prepare(`SELECT photo_id id, CASE WHEN date_confidence > ? THEN captured_local END local, latitude lat, longitude lon, altitude,
      is_screenshot isScreenshot, source_app sourceApp FROM photos WHERE missing_since IS NULL ORDER BY photo_id`).all(ANALYSIS.minDateConfidence) as unknown as (Omit<PhotoRow, 'isScreenshot' | 'labels'> & { isScreenshot: number })[])
      .map((p) => ({ ...p, isScreenshot: p.isScreenshot === 1, labels: labels.get(p.id) ?? [] }));
  }

  /** 후보를 새 결과로 바꾼다. 사용자가 확정·보류·수정한 사건과 거기 든 사진, 사건에서 뺀 사진은 건드리지 않는다. */
  replaceCandidates(drafts: NewEvent[], themes: { photoId: string; theme: Theme }[]): { events: number; photos: number } {
    const { db } = this.store;
    return this.store.transaction(() => {
      db.exec(`DELETE FROM events WHERE NOT ${KEPT}; DELETE FROM photo_themes`);
      const theme = db.prepare('INSERT INTO photo_themes VALUES (?,?)');
      for (const t of themes) theme.run(t.photoId, t.theme);
      const taken = new Set((db.prepare('SELECT photo_id id FROM event_photos UNION SELECT photo_id FROM excluded_photos').all() as { id: string }[]).map((r) => r.id));
      let events = 0, photos = 0;
      for (const d of drafts) {
        const free = d.photos.filter((p) => !taken.has(p.photoId));
        if (free.length === 0) continue;
        const id = this.#insert(d);
        this.#assign(id, free);
        if (free.length < d.photos.length) this.#dates(id);
        events++; photos += free.length;
      }
      this.#log(events, photos, null);
      return { events, photos };
    });
  }
  logFailure(message: string): void { this.#log(null, null, message); }
  #log(events: number | null, photos: number | null, error: string | null): void {
    this.store.db.prepare("INSERT INTO analysis_logs (at, stage, rules_version, events, photos, error) VALUES (?,'events',?,?,?,?)").run(new Date().toISOString(), ANALYSIS.version, events, photos, error);
  }

  classification(): Classification {
    const { db } = this.store;
    const categories = db.prepare(`SELECT c.code, c.name, COUNT(DISTINCT e.event_id) events, COUNT(p.photo_id) photos FROM categories c
      LEFT JOIN events e ON e.category=c.code LEFT JOIN event_photos ep USING (event_id) LEFT JOIN photos p ON p.photo_id=ep.photo_id AND p.missing_since IS NULL
      WHERE c.is_active GROUP BY c.code ORDER BY c.sort_order`).all() as Classification['categories'];
    const themes = db.prepare('SELECT theme, COUNT(*) photos FROM photo_themes JOIN photos USING (photo_id) WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC').all() as Classification['themes'];
    const { n } = db.prepare('SELECT COUNT(*) n FROM photos WHERE missing_since IS NULL AND photo_id NOT IN (SELECT photo_id FROM event_photos)').get() as { n: number };
    const { at } = db.prepare('SELECT MAX(at) at FROM analysis_logs WHERE error IS NULL').get() as { at: string | null };
    return { categories: categories.map((c) => ({ ...c })), themes: themes.map((t) => ({ ...t })), unassigned: n, newAlbums: countAlbums(this.newAlbums()), analyzedAt: at };
  }

  list(category?: string): EventInfo[] {
    const { db } = this.store;
    const cover = db.prepare(`SELECT photo_id id FROM event_photos JOIN photos USING (photo_id) WHERE event_id=? AND missing_since IS NULL ORDER BY captured_local LIMIT ${COVER}`);
    return (db.prepare(`SELECT e.event_id eventId, e.title, e.category, c.name categoryName, e.start_date startDate, e.end_date endDate, e.place, e.confidence, e.status, e.edited,
        e.evidence, e.warnings, COUNT(p.photo_id) count
      FROM events e JOIN categories c ON c.code=e.category LEFT JOIN event_photos ep USING (event_id) LEFT JOIN photos p ON p.photo_id=ep.photo_id AND p.missing_since IS NULL
      WHERE $category IS NULL OR e.category=$category GROUP BY e.event_id ORDER BY e.start_date DESC, e.title`).all({ $category: category ?? null }) as unknown as EventRow[])
      .map((e) => ({ ...e, edited: e.edited === 1, evidence: JSON.parse(e.evidence), warnings: JSON.parse(e.warnings), cover: (cover.all(e.eventId) as { id: string }[]).map((r) => r.id) }));
  }

  setStatus(eventIds: string[], status: EventStatus): void {
    this.store.transaction(() => { for (const id of eventIds) { this.#get(id); this.#update(id, 'status=?', status); } });
  }
  /** 승인 창에 보여 준 그대로인 사건만 확정한다. 그사이 다른 프로그램에서 보류하거나 고친 것은 두고, 확정한 수를 돌려준다. */
  confirmShown(shown: EventInfo[]): number {
    return this.store.transaction(() => {
      const now = new Map(this.list().map((e) => [e.eventId, JSON.stringify(e)]));
      const same = shown.filter((e) => now.get(e.eventId) === JSON.stringify(e));
      for (const e of same) this.#update(e.eventId, 'status=?', 'confirmed');
      return same.length;
    });
  }
  edit(eventId: string, { title, category }: { title?: string | undefined; category?: string | undefined }): void {
    this.store.transaction(() => {
      this.#get(eventId);
      if (title !== undefined) this.#update(eventId, 'title=?, edited=1', title);
      if (category !== undefined) {
        if (!this.store.db.prepare('SELECT 1 FROM categories WHERE code=? AND is_active').get(category)) throw new Error('없는 카테고리입니다.');
        this.#update(eventId, 'category=?, edited=1', category);
      }
      this.#folder(eventId, true);
    });
  }
  /** 첫 번째 사건으로 모은다. */
  merge(eventIds: string[]): { eventId: string } {
    return this.store.transaction(() => {
      const ids = [...new Set(eventIds)], eventId = ids[0]!;
      if (ids.length < 2) throw new Error('합칠 사건을 둘 이상 고르세요.');
      const all = ids.map((id) => this.#get(id));
      if (new Set(all.map((e) => e.status)).size > 1) throw new Error('상태가 다른 사건은 합칠 수 없습니다. 모두 확정하거나 확인 전으로 맞춘 뒤 합치세요.');
      const warnings = [...new Set(all.flatMap((e) => JSON.parse(e.warnings) as string[]))];
      for (const id of ids.slice(1)) {
        this.store.db.prepare('UPDATE event_photos SET event_id=? WHERE event_id=?').run(eventId, id);
        this.store.db.prepare('DELETE FROM events WHERE event_id=?').run(id);
      }
      this.#update(eventId, 'warnings=?', JSON.stringify(warnings));
      this.#touch(eventId);
      return { eventId };
    });
  }
  split(eventId: string, photoIds: string[]): { eventId: string } {
    return this.store.transaction(() => {
      const from = this.#get(eventId), inside = new Set((this.store.db.prepare('SELECT photo_id id FROM event_photos WHERE event_id=?').all(eventId) as { id: string }[]).map((r) => r.id));
      const ids = [...new Set(photoIds)];
      if (!ids.every((id) => inside.has(id))) throw new Error('이 사건에 없는 사진이 있습니다.');
      if (ids.length === inside.size) throw new Error('모든 사진을 떼어 낼 수는 없습니다.');
      const made = this.#insert({ title: `${from.title} (나눔)`, category: from.category, startDate: null, endDate: null, place: null, confidence: 1, evidence: [], warnings: [], photos: [] });
      this.#assign(made, ids.map((photoId) => ({ photoId, ...BY_USER })));
      this.#update(made, 'status=?', from.status);
      this.#touch(made); this.#touch(eventId);
      this.#folder(made, true);
      return { eventId: made };
    });
  }
  move(photoIds: string[], eventId: string | null): void {
    const { db } = this.store;
    this.store.transaction(() => {
      if (eventId) this.#get(eventId);
      const marks = photoIds.map(() => '?').join(',');
      if ((db.prepare(`SELECT COUNT(*) n FROM photos WHERE photo_id IN (${marks})`).get(...photoIds) as { n: number }).n !== new Set(photoIds).size) throw new Error('없는 사진이 있습니다.');
      const sources = (db.prepare(`SELECT DISTINCT event_id id FROM event_photos WHERE photo_id IN (${marks})`).all(...photoIds) as { id: string }[]).map((r) => r.id);
      if (eventId) { db.prepare(`DELETE FROM excluded_photos WHERE photo_id IN (${marks})`).run(...photoIds); this.#assign(eventId, photoIds.map((photoId) => ({ photoId, ...BY_USER }))); }
      else {
        db.prepare(`DELETE FROM event_photos WHERE photo_id IN (${marks})`).run(...photoIds);
        const exclude = db.prepare('INSERT OR IGNORE INTO excluded_photos VALUES (?)');
        for (const id of photoIds) exclude.run(id);
      }
      for (const id of new Set([...sources, ...(eventId ? [eventId] : [])])) {
        if (db.prepare('SELECT 1 FROM event_photos WHERE event_id=? LIMIT 1').get(id)) this.#touch(id);
        else db.prepare('DELETE FROM events WHERE event_id=?').run(id);
      }
    });
  }
  /**
   * 바뀐 분류 규칙을 확정한 사건에 반영한다. 사용자의 수정이 아니므로 수정 표시를 남기지 않는다.
   * 목록을 만든 뒤 사용자가 고치거나 보류했을 수 있어 옮기기 직전에 다시 보고, 하나라도 다르면 전부 그만둔다.
   */
  adopt(moves: RuleMove[]): void {
    const { db } = this.store, changed = new Set(moves.flatMap((m) => [m.from, m.to]));
    this.store.transaction(() => {
      const open = db.prepare("SELECT 1 FROM events WHERE event_id=? AND status='confirmed' AND edited=0"), inside = db.prepare('SELECT 1 FROM event_photos WHERE photo_id=? AND event_id=?');
      if (![...changed].every((id) => open.get(id)) || !moves.every((m) => inside.get(m.photoId, m.from))) throw new Error('그사이 사건이 바뀌어 옮기지 않았습니다. 다시 미리 보세요.');
      for (const [to, list] of Map.groupBy(moves, (m) => m.to)) this.#assign(to, list);
      for (const id of changed) {
        const { n, evidence } = db.prepare('SELECT (SELECT COUNT(*) FROM event_photos WHERE event_id=e.event_id) n, evidence FROM events e WHERE event_id=?').get(id) as { n: number; evidence: string };
        if (n === 0) throw new Error('확정한 사건이 비게 되어 옮기지 않았습니다.');
        const note = `분류 규칙(${ANALYSIS.version})에 맞춰 사진 구성을 바꿈`, notes = JSON.parse(evidence) as string[];
        if (!notes.includes(note)) this.#update(id, 'evidence=?', JSON.stringify([...notes, note]));
        this.#dates(id);
      }
    });
  }
  addCategory(name: string): { code: string } {
    const { db } = this.store;
    return this.store.transaction(() => {
      if (db.prepare('SELECT 1 FROM categories WHERE name=?').get(name)) throw new Error('이미 있는 카테고리입니다.');
      const code = `USER_${randomUUID()}`;
      db.prepare('INSERT INTO categories (code, name, sort_order) SELECT ?, ?, MAX(sort_order)+1 FROM categories').run(code, name);
      return { code };
    });
  }

  #get(id: string): Pick<EventRow, 'title' | 'category' | 'status' | 'warnings'> {
    const e = this.store.db.prepare('SELECT title, category, status, warnings FROM events WHERE event_id=?').get(id) as Pick<EventRow, 'title' | 'category' | 'status' | 'warnings'> | undefined;
    if (!e) throw new Error('없는 사건입니다. 화면을 새로 읽어 주세요.');
    return e;
  }
  #insert(e: NewEvent): string {
    const id = randomUUID(), now = new Date().toISOString();
    this.store.db.prepare(`INSERT INTO events (event_id, title, category, start_date, end_date, place, confidence, status, evidence, warnings, rules_version, folder_path, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,'candidate',?,?,?,'',?,?)`).run(id, e.title, e.category, e.startDate, e.endDate, e.place, e.confidence, JSON.stringify(e.evidence), JSON.stringify(e.warnings), ANALYSIS.version, now, now);
    this.#folder(id);
    return id;
  }
  #assign(eventId: string, photos: NewEvent['photos']): void {
    const put = this.store.db.prepare('INSERT OR REPLACE INTO event_photos (photo_id, event_id, confidence, reason) VALUES (?,?,?,?)');
    for (const p of photos) put.run(p.photoId, eventId, p.confidence, p.reason);
  }
  #update(id: string, set: string, value: string): void {
    this.store.db.prepare(`UPDATE events SET ${set}, updated_at=? WHERE event_id=?`).run(value, new Date().toISOString(), id);
  }
  /** 사진 구성이 바뀐 뒤: 처음 분석의 근거는 더는 맞지 않으므로 지우고, 수정 표시를 남기고 날짜와 폴더를 다시 맞춘다. */
  #touch(id: string): void { this.#update(id, 'edited=1, evidence=?', JSON.stringify(['직접 사진 구성을 바꿈'])); this.#dates(id); }
  /** 처음 분석과 같이 새벽은 전날로 본다. */
  #dates(id: string): void {
    this.store.db.prepare(`UPDATE events SET (start_date, end_date) = (SELECT MIN(date(captured_local, $shift)), MAX(date(captured_local, $shift)) FROM event_photos JOIN photos USING (photo_id) WHERE event_id=$id) WHERE event_id=$id`).run({ $id: id, $shift: `-${ANALYSIS.dayStartHour} hours` });
    this.#folder(id);
  }
  /** 사진 앱에 만들 폴더와 앨범 이름. 전체 경로는 사진 날짜와 합쳐 event_entries 뷰가 만든다. 월별로 모으던 사건은 사진만 바꿔서는 그대로 월별이고, 이름·카테고리를 고치거나 나눈 사건은 따로 만든다. */
  #folder(id: string, own = false): void {
    const e = this.store.db.prepare('SELECT e.title, e.category, e.edited, e.by_month, c.name FROM events e JOIN categories c ON c.code=e.category WHERE event_id=?')
      .get(id) as { title: string; category: string; edited: number; by_month: number; name: string };
    const monthly = !own && MONTHLY.includes(e.category) && (e.by_month === 1 || !e.edited);
    this.store.db.prepare('UPDATE events SET folder_path=?, album_name=?, by_month=? WHERE event_id=?').run(folderName(e.name), folderName(e.title), Number(monthly), id);
  }

  /** 확정한 사건으로 사진 앱에 있어야 할 (사진, 앨범). 날짜를 모르는 사진은 연도 폴더를 정할 수 없어 뺀다. */
  #wantedItems(): { id: string; path: string }[] {
    const { db } = this.store;
    const rows = db.prepare(`SELECT x.photo_id id, x.album_path path FROM event_entries x JOIN photos p USING (photo_id)
      WHERE p.missing_since IS NULL AND x.album_path NOT LIKE ? ORDER BY x.album_path, p.captured_local`).all(`${PATHS.unknownDateDir}/%`) as { id: string; path: string }[];
    // 음식처럼 따로 모아 보고 싶은 내용은 사건 앨범에 더해 월별 앨범에도 넣는다. 같은 사진이 두 앨범에 보일 뿐 복사되지 않는다.
    const themed = db.prepare(`SELECT p.photo_id id, substr(p.captured_date,1,4) || '/' || $folder || '/' || substr(p.captured_date,6,2) || '월' path
      FROM photo_themes t JOIN event_photos USING (photo_id) JOIN events e USING (event_id) JOIN photos p USING (photo_id)
      WHERE t.theme=$theme AND e.status='confirmed' AND p.missing_since IS NULL AND p.captured_date IS NOT NULL ORDER BY path, p.captured_local`);
    for (const theme of THEME_ALBUMS) rows.push(...themed.all({ $theme: theme, $folder: folderName(THEMES[theme]) }) as { id: string; path: string }[]);
    return rows;
  }
  #addedItems(): { id: string; path: string }[] {
    return this.store.db.prepare('SELECT photo_id id, album_path path FROM app_album_items').all() as { id: string; path: string }[];
  }
  /** 사진 앱에 아직 넣지 않은 사진. 앨범 경로별로 묶는다. */
  newAlbums(): Map<string, string[]> {
    const added = new Set(this.#addedItems().map(keyOf));
    const rows = this.#wantedItems().filter((r) => !added.has(keyOf(r)));
    return new Map([...Map.groupBy(rows, (r) => r.path)].map(([path, list]) => [path, list.map((r) => r.id)]));
  }
  /** 이 사건들을 확정하면 달라질 앨범. 승인 창에 보여 주려고 계산만 하고 상태는 되돌린다. */
  previewAlbums(eventIds: string[]): { wanted: Map<string, string[]>; stale: number } {
    const { db } = this.store;
    db.exec('BEGIN IMMEDIATE');
    try { for (const id of eventIds) this.#update(id, 'status=?', 'confirmed'); return { wanted: this.newAlbums(), stale: this.staleAlbums() }; }
    finally { db.exec('ROLLBACK'); }
  }
  /** 전에 만들었지만 분류를 고쳐 지금 구성과 달라진 앨범 수. 사진 앱에서는 빼지 않으므로 사용자에게 알린다. */
  staleAlbums(): number {
    const wanted = new Set(this.#wantedItems().map(keyOf));
    return new Set(this.#addedItems().filter((r) => !wanted.has(keyOf(r))).map((r) => r.path)).size;
  }
  appAlbumId(path: string): string | null {
    return (this.store.db.prepare('SELECT album_id id FROM app_albums WHERE album_path=?').get(path) as { id: string } | undefined)?.id ?? null;
  }
  /** 사용자가 만든 같은 이름의 앨범이 있어 넣을 수 없는 경로. 안의 사진이 모두 넣을 사진이면 기록 직전에 꺼진 것일 수 있어 뺀다. */
  blockedAlbums(wanted: Map<string, string[]>): string[] {
    const inside = Map.groupBy(this.store.db.prepare('SELECT photo_id id, album_path path FROM album_entries').all() as { id: string; path: string }[], (r) => folderKey(r.path));
    return [...wanted].filter(([path, ids]) => this.appAlbumId(path) === null && inside.get(folderKey(path))?.some((r) => !ids.includes(r.id))).map(([path]) => path);
  }
  albumAdded(path: string, albumId: string, photoIds: string[]): void {
    const { db } = this.store, add = db.prepare('INSERT OR IGNORE INTO app_album_items VALUES (?,?)');
    this.store.transaction(() => {
      db.prepare('INSERT INTO app_albums (album_path, album_id) VALUES (?,?) ON CONFLICT (album_path) DO UPDATE SET seen = seen AND album_id=excluded.album_id, album_id=excluded.album_id').run(path, albumId);
      for (const id of photoIds) add.run(id, path);
    });
  }
}
const keyOf = (r: { id: string; path: string }): string => `${r.id} ${r.path}`;
export const countAlbums = (albums: Map<string, string[]>): AlbumCount => ({ albums: albums.size, photos: [...albums.values()].reduce((n, ids) => n + ids.length, 0) });
