import { randomUUID } from 'node:crypto';
import type { AlbumCount, AlbumLayout, Assignment, Classification, EventDraft, EventInfo, EventStatus } from '@photo-organizer/api';
import { ANALYSIS, CONTENTS, dayMinOf, CATEGORIES, categoryName, currentNames, filedCategory, filedTheme, type Naming, setNames, plainName, MONTHLY, type CategoryCode, type Theme, type Language, LANGUAGES, c, contentLanguage, language, localize, msg, setContentLanguage, stored, t } from '@photo-organizer/foundation';
import { folderKey, folderName } from '@photo-organizer/library';
import { albumPaths, yearCategoryLayout } from './layout.ts';
import { readContentAlbums, saveContents } from './contents.ts';
import { checkNaming, isNamingLost, readCategories, readNaming, withoutCategory } from './names.ts';
import type { Store } from './store.ts';

export type PhotoRow = {
  id: string; local: string | null; lat: number | null; lon: number | null; altitude: number | null;
  isScreenshot: boolean; sourceApp: string | null; labels: { kind: string; value: string }[];
};
/** 새 규칙에 따라 확정한 사건 사이에서 옮길 사진 */
export type RuleMove = { photoId: string; from: string; to: string; confidence: number; reason: string };
type EventRow = Omit<EventInfo, 'evidence' | 'warnings' | 'edited' | 'cover'> & { evidence: string; warnings: string; edited: number };

const COVER = 4;
const ORDER: readonly Theme[] = CONTENTS;
const BY_USER = { confidence: 1, reason: msg('직접 옮김') };
/** 사용자가 손댄 사건은 다시 분석해도 그대로 둔다. */
const KEPT = "(status<>'candidate' OR edited=1)";
/** 확정했지만 내용은 분류한 그대로인 사건. 사용자가 요청하면 다시 묶을 수 있다. */
const REGROUPABLE = "(status='confirmed' AND edited=0)";

export class Events {
  readonly store: Store;
  /** 정리 방식을 바꾸면 갈아 끼운다. */
  layout: AlbumLayout;
  constructor(store: Store, layout: AlbumLayout = yearCategoryLayout) {
    this.store = store; this.layout = layout;
    const saved = store.text('contentLanguage'), used = store.db.prepare('SELECT 1 FROM categories LIMIT 1').get() !== undefined;
    // 언어를 고르기 전에 만든 DB 의 이름은 모두 한국어다.
    const names: Language = saved !== null && Object.hasOwn(LANGUAGES, saved) ? saved as Language : used ? 'ko' : language();
    setContentLanguage(names);
    if (saved !== names) store.setText('contentLanguage', names);
    this.readNaming();
    const add = store.db.prepare('INSERT OR IGNORE INTO categories (code, name, sort_order) VALUES (?,?,?)');
    const has = store.db.prepare('SELECT 1 FROM categories WHERE code=?'), order = store.db.prepare('UPDATE categories SET sort_order=? WHERE code=? AND sort_order<>?');
    store.transaction(() => Object.entries(CATEGORIES).forEach(([code, name], i) => {
      add.run(code, c(name), i);
      // 사용자가 같은 이름의 카테고리를 먼저 만들었으면 코드로 구분되게 이름만 다르게 넣는다.
      if (!has.get(code)) add.run(code, `${c(name)} (${code})`, i);
      order.run(i, code, i);
    }));
  }

  /** 다른 프로그램이 이름과 그 언어를 바꿨을 수 있어 작업 전에 다시 읽는다. */
  readNaming(): void {
    setNames(readNaming(this.store) ?? { names: {}, inAlbums: false });
    const saved = this.store.text('contentLanguage');
    if (saved !== null && Object.hasOwn(LANGUAGES, saved)) setContentLanguage(saved as Language);
  }
  /** 앨범으로 만들었거나 사용자가 손댄 사건이 없을 때만 이름의 언어를 바꾼다. 바꿨으면 다시 묶어야 사건 이름도 바뀐다. */
  renameTo(to: Language): boolean {
    const { db } = this.store;
    if (to === contentLanguage() || db.prepare(`SELECT 1 FROM events WHERE ${KEPT} UNION ALL SELECT 1 FROM app_albums LIMIT 1`).get()) return false;
    this.store.transaction(() => {
      setContentLanguage(to);
      this.store.setText('contentLanguage', to);
      for (const [code, name] of Object.entries(CATEGORIES)) db.prepare('UPDATE OR IGNORE categories SET name=? WHERE code=?').run(c(name), code);
    });
    return true;
  }
  /** 월별로 모은 사건의 이름에는 카테고리가 들어 있어 정한 이름으로 바꿔 보여 준다. 직접 고친 이름은 월별로 보지 않아(#touch) 그대로다. */
  #title(e: { title: string; category: string; byMonth: number }): string {
    return e.byMonth && Object.hasOwn(CATEGORIES, e.category) && Object.hasOwn(currentNames().names, e.category) ? e.title.replace(c(CATEGORIES[e.category as CategoryCode]), () => categoryName(e.category)) : e.title;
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

  /** 다시 묶을 수 있는 사건 가운데 지금 방식(version)이 아닌 것으로 묶인 수 */
  outdated(version: string): number { return (this.store.db.prepare(`SELECT COUNT(*) n FROM events WHERE ${REGROUPABLE} AND rules_version<>?`).get(version) as { n: number }).n; }
  regroupable(): string[] { return (this.store.db.prepare(`SELECT event_id id FROM events WHERE ${REGROUPABLE}`).all() as { id: string }[]).map((r) => r.id); }
  /** 후보를 새 결과로 바꾼다. 사용자가 확정·보류·수정한 사건과 거기 든 사진, 사건에서 뺀 사진은 건드리지 않는다. regroup 에 든 사건은 확정했어도 고치지 않았으면 바꾼다. */
  replaceCandidates(drafts: EventDraft[], contents: ReadonlyMap<string, readonly Theme[]>, version: string, regroup: readonly string[] = []): { events: number; photos: number } {
    const { db } = this.store;
    return this.store.transaction(() => {
      const reopen = db.prepare(`DELETE FROM events WHERE event_id=? AND ${REGROUPABLE}`);
      for (const id of regroup) reopen.run(id);
      db.exec(`DELETE FROM events WHERE NOT ${KEPT}`);
      saveContents(this.store, contents);
      const taken = new Set((db.prepare('SELECT photo_id id FROM event_photos UNION SELECT photo_id FROM excluded_photos').all() as { id: string }[]).map((r) => r.id));
      let events = 0, photos = 0;
      for (const d of drafts) {
        const free = d.photos.filter((p) => !taken.has(p.photoId));
        if (free.length === 0) continue;
        const id = this.#insert(d, version);
        this.#assign(id, free);
        if (free.length < d.photos.length) this.#dates(id);
        events++; photos += free.length;
      }
      this.#log(version, events, photos, null);
      return { events, photos };
    });
  }
  logFailure(message: string, version: string): void { this.#log(version, null, null, message); }
  #log(version: string, events: number | null, photos: number | null, error: string | null): void {
    this.store.db.prepare("INSERT INTO analysis_logs (at, stage, rules_version, events, photos, error) VALUES (?,'events',?,?,?,?)").run(new Date().toISOString(), version, events, photos, error);
  }

  classification(): Classification {
    const { db } = this.store;
    const categories = db.prepare(`SELECT c.code, c.name, COUNT(DISTINCT e.event_id) events, COUNT(p.photo_id) photos FROM categories c
      LEFT JOIN events e ON e.category=c.code LEFT JOIN event_photos ep USING (event_id) LEFT JOIN photos p ON p.photo_id=ep.photo_id AND p.missing_since IS NULL
      WHERE c.is_active GROUP BY c.code ORDER BY c.sort_order`).all() as Classification['categories'];
    const themes = db.prepare('SELECT theme, COUNT(*) photos FROM photo_themes JOIN photos USING (photo_id) WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC').all() as Classification['themes'];
    const { n } = db.prepare('SELECT COUNT(*) n FROM photos WHERE missing_since IS NULL AND photo_id NOT IN (SELECT photo_id FROM event_photos)').get() as { n: number };
    const { at } = db.prepare('SELECT MAX(at) at FROM analysis_logs WHERE error IS NULL').get() as { at: string | null };
    return { categories: categories.map((x) => ({ ...x, name: categoryName(x.code, x.name) })), themes: themes.map((t) => ({ ...t })), unassigned: n, newAlbums: countAlbums(this.newAlbums()), analyzedAt: at };
  }

  list(category?: string): EventInfo[] {
    const { db } = this.store;
    const cover = db.prepare(`SELECT photo_id id FROM event_photos JOIN photos USING (photo_id) WHERE event_id=? AND missing_since IS NULL ORDER BY captured_local LIMIT ${COVER}`);
    return (db.prepare(`SELECT e.event_id eventId, e.title, e.category, c.name categoryName, e.start_date startDate, e.end_date endDate, e.place, e.confidence, e.status, e.edited, e.by_month byMonth,
        e.evidence, e.warnings, COUNT(p.photo_id) count
      FROM events e JOIN categories c ON c.code=e.category LEFT JOIN event_photos ep USING (event_id) LEFT JOIN photos p ON p.photo_id=ep.photo_id AND p.missing_since IS NULL
      WHERE $category IS NULL OR e.category=$category GROUP BY e.event_id ORDER BY e.start_date DESC, e.title`).all({ $category: category ?? null }) as unknown as (EventRow & { byMonth: number })[])
      .map(({ byMonth, ...e }) => ({ ...e, title: this.#title({ ...e, byMonth }), edited: e.edited === 1, categoryName: categoryName(e.category, e.categoryName), evidence: (JSON.parse(e.evidence) as string[]).map(localize), warnings: (JSON.parse(e.warnings) as string[]).map(localize), cover: (cover.all(e.eventId) as { id: string }[]).map((r) => r.id) }));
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
        if (!this.store.db.prepare('SELECT 1 FROM categories WHERE code=? AND is_active').get(category)) throw new Error(t`없는 카테고리입니다.`);
        this.#update(eventId, 'category=?, edited=1', category);
      }
      this.#collective(eventId, true);
    });
  }
  /** 첫 번째 사건으로 모은다. */
  merge(eventIds: string[]): { eventId: string } {
    return this.store.transaction(() => {
      const ids = [...new Set(eventIds)], eventId = ids[0]!;
      if (ids.length < 2) throw new Error(t`합칠 사건을 둘 이상 고르세요.`);
      const all = ids.map((id) => this.#get(id));
      if (new Set(all.map((e) => e.status)).size > 1) throw new Error(t`상태가 다른 사건은 합칠 수 없습니다. 모두 확정하거나 확인 전으로 맞춘 뒤 합치세요.`);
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
      if (!ids.every((id) => inside.has(id))) throw new Error(t`이 사건에 없는 사진이 있습니다.`);
      if (ids.length === inside.size) throw new Error(t`모든 사진을 떼어 낼 수는 없습니다.`);
      const made = this.#insert({ title: c`${from.title} (나눔)`, category: from.category, startDate: null, endDate: null, place: null, confidence: 1, evidence: [], warnings: [], photos: [] }, from.rulesVersion);
      this.#assign(made, ids.map((photoId) => ({ photoId, ...BY_USER })));
      this.#update(made, 'status=?', from.status);
      this.#touch(made); this.#touch(eventId);
      this.#collective(made, true);
      return { eventId: made };
    });
  }
  move(photoIds: string[], eventId: string | null): void {
    const { db } = this.store;
    this.store.transaction(() => {
      if (eventId) this.#get(eventId);
      const marks = photoIds.map(() => '?').join(',');
      if ((db.prepare(`SELECT COUNT(*) n FROM photos WHERE photo_id IN (${marks})`).get(...photoIds) as { n: number }).n !== new Set(photoIds).size) throw new Error(t`없는 사진이 있습니다.`);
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
  adopt(moves: RuleMove[], version: string): void {
    const { db } = this.store, changed = new Set(moves.flatMap((m) => [m.from, m.to]));
    this.store.transaction(() => {
      const open = db.prepare("SELECT 1 FROM events WHERE event_id=? AND status='confirmed' AND edited=0"), inside = db.prepare('SELECT 1 FROM event_photos WHERE photo_id=? AND event_id=?');
      if (![...changed].every((id) => open.get(id)) || !moves.every((m) => inside.get(m.photoId, m.from))) throw new Error(t`그사이 사건이 바뀌어 옮기지 않았습니다. 다시 미리 보세요.`);
      for (const [to, list] of Map.groupBy(moves, (m) => m.to)) this.#assign(to, list);
      for (const id of changed) {
        const { n, evidence } = db.prepare('SELECT (SELECT COUNT(*) FROM event_photos WHERE event_id=e.event_id) n, evidence FROM events e WHERE event_id=?').get(id) as { n: number; evidence: string };
        if (n === 0) throw new Error(t`확정한 사건이 비게 되어 옮기지 않았습니다.`);
        const note = stored`분류 규칙(${version})에 맞춰 사진 구성을 바꿈`, notes = JSON.parse(evidence) as string[];
        if (!notes.includes(note)) this.#update(id, 'evidence=?', JSON.stringify([...notes, note]));
        this.#dates(id);
      }
    });
  }
  addCategory(typed: string): { code: string } {
    const { db } = this.store, name = plainName(typed), shown = typed.normalize('NFC').trim();
    return this.store.transaction(() => {
      if (db.prepare('SELECT 1 FROM categories WHERE name=?').get(name)) throw new Error(t`이미 있는 카테고리입니다.`);
      const code = `USER_${randomUUID()}`;
      if (isNamingLost(this.store)) throw new Error(t`저장된 이름을 읽을 수 없습니다. 환경설정의 '이름 꾸미기' 에서 다시 저장하세요.`);
      const { names, inAlbums } = currentNames(), saved = checkNaming(this.store, { names: shown === name ? names : { ...names, [code]: shown }, inAlbums }, [{ code, name }]);
      db.prepare('INSERT INTO categories (code, name, sort_order) SELECT ?, ?, MAX(sort_order)+1 FROM categories').run(code, name);
      this.store.setText('names', JSON.stringify(saved)); setNames(saved);
      return { code };
    });
  }
  deleteCategory(code: string): void {
    const { db } = this.store;
    this.store.transaction(() => {
      if (Object.hasOwn(CATEGORIES, code)) throw new Error(t`기본 카테고리는 지울 수 없습니다.`);
      const { n } = db.prepare('SELECT COUNT(*) n FROM events WHERE category=?').get(code) as { n: number };
      if (n) throw new Error(t`이 카테고리를 쓰는 사건이 ${n}개 있습니다. 사건을 다른 카테고리로 옮긴 뒤 지우세요.`);
      // 읽을 수 없는 정리 방식도 막으려고 글자로 찾는다. 코드는 겹치지 않는 무작위 값이다.
      if (db.prepare('SELECT 1 FROM custom_strategies WHERE instr(rule, ?) > 0').get(JSON.stringify(code))) throw new Error(t`직접 만든 정리 방식에서 쓰는 카테고리입니다. 그 정리 방식을 먼저 지우세요.`);
      if (isNamingLost(this.store)) throw new Error(t`저장된 이름을 읽을 수 없습니다. 환경설정의 '이름 꾸미기' 에서 다시 저장하세요.`);
      const category = readCategories(this.store).find((x) => x.code === code);
      if (!category) throw new Error(t`없는 카테고리입니다.`);
      const saved = withoutCategory(this.store, category);
      db.prepare('DELETE FROM categories WHERE code=?').run(code);
      this.store.setText('names', JSON.stringify(saved)); setNames(saved);
    });
  }

  #get(id: string): Pick<EventRow, 'title' | 'category' | 'status' | 'warnings'> & { rulesVersion: string } {
    const e = this.store.db.prepare('SELECT title, category, status, warnings, rules_version rulesVersion FROM events WHERE event_id=?').get(id) as Pick<EventRow, 'title' | 'category' | 'status' | 'warnings'> & { rulesVersion: string } | undefined;
    if (!e) throw new Error(t`없는 사건입니다. 화면을 새로 읽어 주세요.`);
    return e;
  }
  #insert(e: EventDraft, version: string): string {
    const id = randomUUID(), now = new Date().toISOString();
    this.store.db.prepare(`INSERT INTO events (event_id, title, category, start_date, end_date, place, confidence, status, evidence, warnings, rules_version, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,'candidate',?,?,?,?,?)`).run(id, e.title, e.category, e.startDate, e.endDate, e.place, e.confidence, JSON.stringify(e.evidence), JSON.stringify(e.warnings), version, now, now);
    this.#collective(id);
    return id;
  }
  #assign(eventId: string, photos: Assignment[]): void {
    const put = this.store.db.prepare('INSERT OR REPLACE INTO event_photos (photo_id, event_id, confidence, reason) VALUES (?,?,?,?)');
    for (const p of photos) put.run(p.photoId, eventId, p.confidence, p.reason);
  }
  #update(id: string, set: string, value: string): void {
    this.store.db.prepare(`UPDATE events SET ${set}, updated_at=? WHERE event_id=?`).run(value, new Date().toISOString(), id);
  }
  /** 사진 구성이 바뀐 뒤: 처음 분석의 근거는 더는 맞지 않으므로 지우고, 수정 표시를 남기고 날짜와 폴더를 다시 맞춘다. */
  #touch(id: string): void { this.#update(id, 'edited=1, evidence=?', JSON.stringify([stored`직접 사진 구성을 바꿈`])); this.#dates(id); }
  /** 처음 분석과 같이 새벽은 전날로 본다. */
  #dates(id: string): void {
    this.store.db.prepare(`UPDATE events SET (start_date, end_date) = (SELECT MIN(date(captured_local, $shift)), MAX(date(captured_local, $shift)) FROM event_photos JOIN photos USING (photo_id) WHERE event_id=$id) WHERE event_id=$id`).run({ $id: id, $shift: `-${ANALYSIS.dayStartHour} hours` });
    this.#collective(id);
  }
  /** 월별로 모으던 사건은 사진만 바꿔서는 그대로 모은 사건이고, 이름·카테고리를 고치거나 나눈 사건은 따로 본다. */
  #collective(id: string, own = false): void {
    const e = this.store.db.prepare('SELECT category, edited, by_month FROM events WHERE event_id=?').get(id) as { category: string; edited: number; by_month: number };
    this.store.db.prepare('UPDATE events SET by_month=? WHERE event_id=?').run(Number(!own && MONTHLY.includes(e.category) && (e.by_month === 1 || !e.edited)), id);
  }

  /** 확정한 사건으로 사진 앱에 있어야 할 (사진, 앨범). 앨범은 폴더 구성 전략이 정한다. */
  #wantedItems(): { id: string; path: string }[] {
    const inAlbums = this.#contentAlbums();
    const photos = this.store.db.prepare(`SELECT p.photo_id id, p.captured_date photoDate, e.title, e.category code, c.name, e.start_date startDate, e.end_date endDate, e.by_month collective
      FROM event_photos JOIN events e USING (event_id) JOIN categories c ON c.code=e.category JOIN photos p USING (photo_id)
      WHERE e.status='confirmed' AND p.missing_since IS NULL ORDER BY p.captured_local, p.photo_id`).all() as
      { id: string; photoDate: string | null; title: string; code: string; name: string; startDate: string | null; endDate: string | null; collective: number }[];
    const rows = photos.flatMap(({ id, code, name, collective, ...p }) => albumPaths(this.layout, { ...p, themes: inAlbums.get(id) ?? [], category: { code, name: filedCategory(code, name) }, collective: collective === 1 }).map((path, order) => ({ id, path, order })));
    return rows.sort((a, b) => a.order - b.order || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map(({ id, path }) => ({ id, path }));
  }
  /** 사진마다 함께 넣을 내용별 앨범. 그날 직접 찍은 사진을 모두 보고, 우연히 찍힌 내용은 뺀다. 사건과 같이 캡처와 받은 사진, 날짜를 믿을 수 없는 사진은 세지 않는다. 사용자가 맞다고 한 사진은 언제나 넣는다. */
  #contentAlbums(): Map<string, Theme[]> {
    // 이름이 같은 카테고리가 있으면 두 앨범이 섞인다.
    const taken = new Set(readCategories(this.store).map((x) => folderKey(folderName(filedCategory(x.code, x.name)))));
    const on = readContentAlbums(this.store).filter((x) => !taken.has(folderKey(folderName(filedTheme(x))))), found = new Map<string, Theme[]>();
    const rows = this.store.db.prepare(`SELECT p.photo_id id, t.theme, COALESCE(m.fits,0) fits, SUM(p.date_confidence > ? AND p.is_screenshot=0 AND (COALESCE(p.source_app,'')='' OR p.source_app IN (SELECT value FROM json_each(?)))) OVER (PARTITION BY t.theme, date(substr(p.captured_local,1,19), '-${ANALYSIS.dayStartHour} hours')) sameDay
      FROM photo_themes t JOIN photos p USING (photo_id) LEFT JOIN content_marks m ON m.photo_id=t.photo_id AND m.theme=t.theme WHERE p.missing_since IS NULL AND COALESCE(m.fits,1)=1`).all(ANALYSIS.minDateConfidence, JSON.stringify(ANALYSIS.ownApps)) as { id: string; theme: Theme; fits: number; sameDay: number }[];
    for (const r of rows) if (on.includes(r.theme) && (r.fits === 1 || dayMinOf(r.theme) === 1 || r.sameDay >= dayMinOf(r.theme))) found.set(r.id, [...(found.get(r.id) ?? []), r.theme]);
    for (const list of found.values()) list.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    return found;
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
  /** 구성을 next 로 바꾸면 사진 앱에 더 생길 앨범과 옛 구성으로 남을 앨범 수. 이미 만든 앨범이 없거나 그대로면 null. 지금 구성을 모르면(unknown) 이미 만든 앨범과 견준다. */
  layoutChange(next: AlbumLayout, unknown = false): { more: Map<string, string[]>; stale: number } | null {
    const now = this.layout;
    return this.#change(() => { this.layout = next; }, () => { this.layout = now; }, unknown);
  }
  /** 이름을 이렇게 바꾸면 달라질 앨범. 없으면 null */
  namesChange(next: Naming, unknown = false): { more: Map<string, string[]>; stale: number } | null {
    const now = currentNames();
    return this.#change(() => setNames(next), () => setNames(now), unknown);
  }
  /** 내용을 이렇게 바꾸면 달라질 앨범. apply 는 DB 를 고치고, 계산한 뒤 되돌린다. 없으면 null */
  contentsChange(apply: () => void): { more: Map<string, string[]>; stale: number } | null {
    const { db } = this.store;
    let begun = false;
    return this.#change(() => { db.exec('BEGIN IMMEDIATE'); begun = true; apply(); }, () => { if (begun) db.exec('ROLLBACK'); }, false);
  }
  #change(apply: () => void, undo: () => void, unknown: boolean): { more: Map<string, string[]>; stale: number } | null {
    if (!this.#addedItems().length) return null;
    const before = new Set((unknown ? this.#addedItems() : this.#wantedItems()).map(keyOf));
    try {
      apply();
      const more = this.newAlbums(), stale = this.staleAlbums();
      return stale || [...more].some(([path, ids]) => ids.some((id) => !before.has(keyOf({ id, path })))) ? { more, stale } : null;
    } finally { undo(); }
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
