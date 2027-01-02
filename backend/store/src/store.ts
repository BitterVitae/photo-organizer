import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LIMITS, t } from '@photo-organizer/foundation';
import { localOffsets, type CaptureDate, type TimedPhoto } from '@photo-organizer/library';
import type { SourceAsset, SourceLibrary } from '@photo-organizer/library';

/** 배열 순서가 곧 DB 버전이다. 이미 배포한 항목은 고치지 말고 뒤에 추가한다. */
const MIGRATIONS = [`
  CREATE TABLE scans (
    scan_id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT,
    seen INTEGER, added INTEGER, changed INTEGER, missing INTEGER);
  CREATE TABLE photos (
    photo_id TEXT PRIMARY KEY, file_path TEXT NOT NULL, original_name TEXT, live_pair_path TEXT,
    file_hash TEXT, file_size INTEGER, file_mtime_ms INTEGER,
    original_state TEXT NOT NULL CHECK (original_state IN ('local','cloud_only')),
    media_type TEXT NOT NULL CHECK (media_type IN ('photo','video')),
    is_screenshot INTEGER NOT NULL, source_app TEXT,
    library_captured_ms INTEGER, tz_offset_seconds INTEGER,
    captured_at TEXT, captured_local TEXT, captured_date TEXT,
    date_source TEXT NOT NULL, date_confidence REAL NOT NULL,
    latitude REAL, longitude REAL, altitude REAL, width INTEGER, height INTEGER, camera TEXT,
    metadata_status TEXT NOT NULL CHECK (metadata_status IN ('pending','done','waiting_download','error')),
    metadata_error TEXT,
    first_scan_id INTEGER NOT NULL REFERENCES scans, last_scan_id INTEGER NOT NULL REFERENCES scans,
    missing_since TEXT);
  CREATE INDEX photos_by_date ON photos (captured_date, captured_local);
  CREATE INDEX photos_by_hash ON photos (file_hash);
  CREATE INDEX photos_by_status ON photos (metadata_status);
  CREATE TABLE photo_labels (
    photo_id TEXT NOT NULL REFERENCES photos ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL,
    PRIMARY KEY (photo_id, kind, value)) WITHOUT ROWID;
  CREATE INDEX labels_by_value ON photo_labels (kind, value);
`, `
  ALTER TABLE photos ADD COLUMN original_size INTEGER;
  ALTER TABLE photos ADD COLUMN managed_path TEXT;
  ALTER TABLE photos ADD COLUMN managed_extras TEXT;
  ALTER TABLE photos ADD COLUMN managed_hash TEXT;
  CREATE TABLE sync_plans (
    plan_id INTEGER PRIMARY KEY, created_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('proposed','approved','done','cancelled')),
    approved_at TEXT, finished_at TEXT);
  CREATE TABLE file_operations (
    plan_id INTEGER NOT NULL REFERENCES sync_plans, photo_id TEXT NOT NULL REFERENCES photos,
    method TEXT NOT NULL CHECK (method IN ('copy','export')), target_path TEXT NOT NULL,
    bytes INTEGER, file_hash TEXT, status TEXT NOT NULL CHECK (status IN ('pending','done','error')),
    error TEXT, updated_at TEXT, PRIMARY KEY (plan_id, photo_id));
  CREATE TABLE album_entries (
    photo_id TEXT NOT NULL REFERENCES photos, album_path TEXT NOT NULL, PRIMARY KEY (photo_id, album_path)) WITHOUT ROWID;
  CREATE TABLE album_files (
    photo_id TEXT NOT NULL REFERENCES photos, album_path TEXT NOT NULL, PRIMARY KEY (photo_id, album_path)) WITHOUT ROWID;
  CREATE TABLE folder_operations (
    plan_id INTEGER NOT NULL REFERENCES sync_plans, photo_id TEXT NOT NULL REFERENCES photos, album_path TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('add','remove')), status TEXT NOT NULL CHECK (status IN ('pending','done','error')),
    error TEXT, updated_at TEXT, PRIMARY KEY (plan_id, photo_id, album_path));
`, `
  ALTER TABLE photos ADD COLUMN is_live INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE file_operations ADD COLUMN expected_hash TEXT;
  UPDATE file_operations SET expected_hash=(SELECT p.file_hash FROM photos p WHERE p.photo_id=file_operations.photo_id);
`, `
  CREATE TABLE categories (code TEXT PRIMARY KEY, parent_code TEXT REFERENCES categories, name TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL, is_active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE events (
    event_id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL REFERENCES categories, start_date TEXT, end_date TEXT, place TEXT,
    confidence REAL NOT NULL, status TEXT NOT NULL CHECK (status IN ('candidate','confirmed','held')), edited INTEGER NOT NULL DEFAULT 0,
    evidence TEXT NOT NULL, warnings TEXT NOT NULL, rules_version TEXT NOT NULL, folder_path TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX events_by_category ON events (category, start_date);
  CREATE TABLE event_photos (
    photo_id TEXT PRIMARY KEY REFERENCES photos, event_id TEXT NOT NULL REFERENCES events ON DELETE CASCADE,
    confidence REAL NOT NULL, reason TEXT NOT NULL) WITHOUT ROWID;
  CREATE INDEX event_photos_by_event ON event_photos (event_id);
  CREATE TABLE excluded_photos (photo_id TEXT PRIMARY KEY REFERENCES photos) WITHOUT ROWID;
  CREATE TABLE photo_themes (photo_id TEXT PRIMARY KEY REFERENCES photos, theme TEXT NOT NULL) WITHOUT ROWID;
  CREATE INDEX themes_by_name ON photo_themes (theme);
  CREATE TABLE analysis_logs (log_id INTEGER PRIMARY KEY, at TEXT NOT NULL, stage TEXT NOT NULL, rules_version TEXT NOT NULL, events INTEGER, photos INTEGER, error TEXT);
  CREATE VIEW wanted_entries AS SELECT photo_id, album_path FROM album_entries
    UNION SELECT ep.photo_id, e.folder_path FROM event_photos ep JOIN events e USING (event_id) WHERE e.status='confirmed';
`, `
  ALTER TABLE events ADD COLUMN album_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE events ADD COLUMN by_month INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE app_album_items (photo_id TEXT NOT NULL REFERENCES photos, album_path TEXT NOT NULL, PRIMARY KEY (photo_id, album_path)) WITHOUT ROWID;
  -- 전에 따라가던 'AI 분류 (장소기준)' 대신 연도 폴더를 따라간다. 다음에 보관함을 읽으면 채워진다.
  DELETE FROM album_entries;
  DROP VIEW wanted_entries;
  -- 연도/카테고리/날짜와 이름. 하루짜리는 사건의 날짜를, 여러 날이면 사진의 날짜를 쓴다. folder_path 는 카테고리 폴더 이름이다.
  CREATE VIEW event_entries AS SELECT photo_id, CASE WHEN day IS NULL THEN 'unknown-date/' || folder_path || '/' || album_name
      WHEN by_month THEN substr(day,1,4) || '/' || folder_path || '/' || substr(day,6,2) || '월'
      ELSE substr(day,1,4) || '/' || folder_path || '/' || substr(day,6) || ' ' || album_name END album_path
    FROM (SELECT ep.photo_id, e.folder_path, e.album_name, e.by_month, CASE WHEN e.start_date=e.end_date THEN e.start_date ELSE p.captured_date END day
      FROM event_photos ep JOIN events e USING (event_id) JOIN photos p USING (photo_id) WHERE e.status='confirmed');
`, `
  -- 이 프로그램이 사진 앱에 만든 앨범. 이름이 바뀌어도 찾고, 사용자가 만든 같은 이름의 앨범과 구분한다.
  CREATE TABLE app_albums (album_path TEXT PRIMARY KEY, album_id TEXT NOT NULL) WITHOUT ROWID;
`, `
  -- 보관함에서 본 적이 있는지. 사진 앱이 아직 저장하지 않은 새 앨범을 사용자가 지운 것으로 보지 않게 한다.
  ALTER TABLE app_albums ADD COLUMN seen INTEGER NOT NULL DEFAULT 0;
  UPDATE app_albums SET seen=1;
`, `
  CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  -- 사람이 내용을 보지 않고 확인 창 생략으로 승인된 계획. 이어서 실행할 때 생략할 수 없는 곳이면 다시 묻는다.
  ALTER TABLE sync_plans ADD COLUMN unseen INTEGER NOT NULL DEFAULT 0;
`, `
  -- 앨범 경로는 폴더 구성 전략(AlbumLayout)이 정한다. 여기 저장하던 이름은 카테고리와 제목에서 다시 만들 수 있다.
  UPDATE events SET by_month=1 WHERE album_name='' AND edited=0 AND category IN ('DAILY','CAPTURE','RECEIVED');
  DROP VIEW event_entries;
  ALTER TABLE events DROP COLUMN folder_path;
  ALTER TABLE events DROP COLUMN album_name;
`, `
  CREATE TABLE schedules (schedule_id INTEGER PRIMARY KEY, rule TEXT NOT NULL, next_at TEXT, last_at TEXT, last_ok INTEGER, last_message TEXT);
`, `
  -- 반복을 Cron 식으로 바꾸고 실행 이력을 따로 남긴다. timezone 의 system 은 이 Mac 의 시간대다.
  CREATE TABLE scheduled_jobs (
    schedule_id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL, cron TEXT NOT NULL, timezone TEXT NOT NULL, enabled INTEGER NOT NULL,
    overlap TEXT NOT NULL CHECK (overlap IN ('skip','queue')), misfire TEXT NOT NULL CHECK (misfire IN ('once','skip')),
    asks INTEGER NOT NULL, next_at TEXT, retries INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE job_runs (
    run_id INTEGER PRIMARY KEY, schedule_id INTEGER NOT NULL, job TEXT NOT NULL, scheduled_at TEXT, started_at TEXT NOT NULL, finished_at TEXT,
    status TEXT NOT NULL CHECK (status IN ('running','success','failed','timeout','skipped','missed','stopped')),
    processed INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, message TEXT);
  CREATE INDEX runs_by_schedule ON job_runs (schedule_id, run_id);
  CREATE INDEX runs_by_time ON job_runs (started_at);
  INSERT INTO scheduled_jobs (schedule_id, job, cron, timezone, enabled, overlap, misfire, asks, next_at, created_at, updated_at)
    SELECT schedule_id, json_extract(rule,'$.action'),
      CASE WHEN json_extract(rule,'$.every')='week'
        THEN '0 ' || CAST(substr(json_extract(rule,'$.time'),4,2) AS INTEGER) || ' ' || CAST(substr(json_extract(rule,'$.time'),1,2) AS INTEGER) || ' * * ' || trim(json_extract(rule,'$.days'),'[]')
        WHEN json_extract(rule,'$.hours')=1 THEN '0 0 * * * *' ELSE '0 0 */' || json_extract(rule,'$.hours') || ' * * *' END,
      'system', json_extract(rule,'$.on'), 'skip', 'once', COALESCE(json_extract(rule,'$.asks'),1), next_at,
      strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM schedules;
  INSERT INTO job_runs (schedule_id, job, started_at, finished_at, status, message)
    SELECT schedule_id, json_extract(rule,'$.action'), last_at, last_at, CASE last_ok WHEN 1 THEN 'success' ELSE 'failed' END, last_message FROM schedules WHERE last_at IS NOT NULL;
  DROP TABLE schedules;
`, `
  CREATE TABLE library_albums (album_path TEXT PRIMARY KEY, position INTEGER NOT NULL) WITHOUT ROWID;
  INSERT INTO library_albums SELECT album_path, ROW_NUMBER() OVER (ORDER BY album_path) FROM (SELECT DISTINCT album_path FROM album_entries);
  -- 연도 폴더 밖의 앨범. 동기화는 album_entries 만 본다.
  CREATE TABLE other_album_entries (
    photo_id TEXT NOT NULL REFERENCES photos, album_path TEXT NOT NULL, PRIMARY KEY (photo_id, album_path)) WITHOUT ROWID;
  CREATE VIEW library_entries AS SELECT photo_id, album_path FROM album_entries UNION ALL SELECT photo_id, album_path FROM other_album_entries;
`, `
  -- 사용자가 만든 정리 방식. 고치지 않고 새로 만들거나 지우기만 해서, 같은 id 는 언제나 같은 결과를 낸다.
  CREATE TABLE custom_strategies (
    strategy_id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('classifier','layout')), name TEXT NOT NULL, rule TEXT NOT NULL, created_at TEXT NOT NULL);
`, `
  -- 구조는 그대로다. settings 의 names(사용자가 정한 이름)를 모르는 이전 버전이 기본 이름으로 앨범을 또 만들지 않게 버전만 올린다.
`, `
  -- 사진 한 장에 내용을 여러 개 붙인다. 앨범에 들어갈 사진이 크게 늘어 전에 한 승인으로는 부족하므로, 확인 창 생략을 꺼서 다음 동기화 때 묻는다.
  CREATE TABLE photo_contents (photo_id TEXT NOT NULL REFERENCES photos, theme TEXT NOT NULL, PRIMARY KEY (photo_id, theme)) WITHOUT ROWID;
  INSERT INTO photo_contents SELECT photo_id, theme FROM photo_themes;
  DROP TABLE photo_themes;
  ALTER TABLE photo_contents RENAME TO photo_themes;
  CREATE INDEX themes_by_name ON photo_themes (theme);
  CREATE TABLE content_marks (photo_id TEXT NOT NULL REFERENCES photos, theme TEXT NOT NULL, fits INTEGER NOT NULL, PRIMARY KEY (photo_id, theme)) WITHOUT ROWID;
  UPDATE settings SET value='off' WHERE name='quickSync';
`, `
  -- 적힌 시각에 시간대가 함께 있는지. 아직 파일에서 확인하지 않았으면 NULL 이다.
  ALTER TABLE photos ADD COLUMN time_zoned INTEGER;
  -- 해외 사진의 날짜를 현지 시각으로 바로잡으면(correctTimes) 전에 승인한 것과 다른 앨범이 생긴다. 다음 동기화 때 묻는다.
  UPDATE settings SET value='off' WHERE name='quickSync';
`, `
  -- 기본 정리 방식이 바뀌었다(활동과 나들이, 사건 폴더 안에 날짜마다). 이미 쓰던 DB 는 고르지 않았어도 전의 기본을 지킨다.
  INSERT OR IGNORE INTO settings (name, value) SELECT 'classifier', 'rules' WHERE EXISTS (SELECT 1 FROM events) OR EXISTS (SELECT 1 FROM app_albums);
  INSERT OR IGNORE INTO settings (name, value) SELECT 'layout', 'category' WHERE EXISTS (SELECT 1 FROM events) OR EXISTS (SELECT 1 FROM app_albums);
`];

/** 복사 검증을 할 수 있어 계획에 넣을 수 있는 사진. 계획과 현황이 같은 기준을 쓴다. */
export const PLANNABLE = "(original_state='cloud_only' OR file_hash IS NOT NULL)";
const PENDING = "metadata_status='pending' AND missing_since IS NULL";

export type PendingPhoto = { id: string; path: string; libraryMs: number | null; tzSeconds: number | null };
export type ScanResult = { seen: number; added: number; changed: number; missing: number };

/** schedulesPaused: 예약 전체를 멈춤. heavyOnBattery: 배터리로 쓰는 동안에도 오래 걸리는 예약을 돌림 */
export type SettingName = 'quickSync' | 'schedulesPaused' | 'heavyOnBattery';
/** language: 화면 언어(없으면 Mac 을 따름). contentLanguage: 앨범과 사건 이름의 언어 */
export type TextSettingName = 'language' | 'contentLanguage' | 'classifier' | 'layout' | 'names' | 'contentAlbums' | 'contentLabels';
export class Store {
  readonly db: DatabaseSync;
  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA busy_timeout = ${LIMITS.busyTimeoutMs}; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);
    // 두 프로그램이 동시에 처음 열 수 있으므로 버전 확인도 잠금 안에서 한다.
    this.transaction(() => {
      const version = Number((this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
      if (version > MIGRATIONS.length) throw new Error(t`더 새 버전의 프로그램이 만든 DB 입니다.`);
      for (const sql of MIGRATIONS.slice(version)) this.db.exec(sql);
      this.db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
    });
  }
  close(): void { this.db.close(); }

  /** 켜고 끄는 설정. 정하지 않은 것은 꺼짐이다. */
  setting(name: SettingName): boolean { return (this.db.prepare('SELECT value FROM settings WHERE name=?').get(name) as { value: string } | undefined)?.value === 'on'; }
  setSetting(name: SettingName, on: boolean): void { this.db.prepare('INSERT OR REPLACE INTO settings (name, value) VALUES (?,?)').run(name, on ? 'on' : 'off'); }
  text(name: TextSettingName): string | null { return (this.db.prepare('SELECT value FROM settings WHERE name=?').get(name) as { value: string } | undefined)?.value ?? null; }
  setText(name: TextSettingName, value: string): void { this.db.prepare('INSERT OR REPLACE INTO settings (name, value) VALUES (?,?)').run(name, value); }
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = work(); this.db.exec('COMMIT'); return r; }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  /** 스캔 한 번을 통째로 반영한다. 보관함에서 사라진 사진도 행은 지우지 않고 표시만 한다. */
  applyScan({ assets, albums, otherAlbums, albumPaths, albumIds }: SourceLibrary, dateOf: (a: SourceAsset) => CaptureDate, now = new Date()): ScanResult {
    return this.transaction(() => {
      const at = now.toISOString();
      const scan = Number(this.db.prepare('INSERT INTO scans (started_at) VALUES (?)').run(at).lastInsertRowid);
      const find = this.db.prepare('SELECT file_path, file_size, file_mtime_ms, original_state, library_captured_ms, tz_offset_seconds, managed_path FROM photos WHERE photo_id = ?');
      const insert = this.db.prepare(`INSERT INTO photos (photo_id, file_path, original_state, media_type, is_screenshot,
        date_source, date_confidence, metadata_status, first_scan_id, last_scan_id) VALUES (?,?,?,?,?,'unknown',0,'pending',?,?)`);
      const reset = this.db.prepare(`UPDATE photos SET file_hash=NULL, altitude=NULL, time_zoned=NULL, captured_at=?, captured_local=?, captured_date=?,
        date_source=?, date_confidence=?, metadata_status=?, metadata_error=NULL WHERE photo_id=?`);
      const update = this.db.prepare(`UPDATE photos SET file_path=?, original_name=?, live_pair_path=?, file_size=?, file_mtime_ms=?,
        original_state=?, media_type=?, is_screenshot=?, source_app=?, library_captured_ms=?, tz_offset_seconds=?, latitude=?, longitude=?,
        width=?, height=?, camera=?, original_size=?, is_live=?, last_scan_id=?, missing_since=NULL WHERE photo_id=?`);
      const clearLabels = this.db.prepare('DELETE FROM photo_labels WHERE photo_id = ?');
      const addLabel = this.db.prepare('INSERT INTO photo_labels VALUES (?,?,?)');
      let added = 0, changed = 0;
      for (const a of assets) {
        const state = a.originalLocal ? 'local' : 'cloud_only';
        const old = find.get(a.id) as Record<string, unknown> | undefined;
        if (!old) { insert.run(a.id, a.originalPath, state, a.mediaType, Number(a.isScreenshot), scan, scan); added++; }
        // 'Mac 저장 공간 최적화'로 원본만 내려간 경우, 이미 구한 해시·EXIF 는 여전히 맞으므로 지우지 않는다.
        const evicted = old?.original_state === 'local' && state === 'cloud_only';
        const stale = !old || (!evicted && (old.file_size !== a.fileSize || old.file_mtime_ms !== a.fileMtimeMs || old.original_state !== state))
          || old.library_captured_ms !== a.capturedAtMs || old.tz_offset_seconds !== a.tzOffsetSeconds;
        if (stale) {
          const d = dateOf(a);
          reset.run(d.capturedAt, d.capturedLocal, d.capturedDate, d.source, d.confidence, a.originalLocal || old?.managed_path ? 'pending' : 'waiting_download', a.id);
          if (old) changed++;
        }
        update.run(a.originalPath, a.originalName, a.livePairPath, a.fileSize, a.fileMtimeMs, state, a.mediaType, Number(a.isScreenshot),
          a.sourceApp, a.capturedAtMs, a.tzOffsetSeconds, a.latitude, a.longitude, a.width, a.height, a.camera, a.originalSize, Number(a.isLive), scan, a.id);
        clearLabels.run(a.id);
        for (const l of a.labels) addLabel.run(a.id, l.kind, l.value);
      }
      // 내용을 확인하기 전에 원본이 내려가면 읽을 파일이 없다. 다시 받을 때까지 기다린다.
      this.db.exec(`UPDATE photos SET metadata_status='waiting_download', metadata_error=NULL
        WHERE original_state='cloud_only' AND managed_path IS NULL AND metadata_status IN ('pending','error')`);
      if (albums) {
        this.db.exec('DELETE FROM album_entries');
        const addEntry = this.db.prepare('INSERT INTO album_entries VALUES (?,?)');
        for (const e of albums) addEntry.run(e.photoId, e.albumPath);
      }
      this.db.exec('DELETE FROM other_album_entries; DELETE FROM library_albums');
      const addOther = this.db.prepare('INSERT INTO other_album_entries VALUES (?,?)'), addPath = this.db.prepare('INSERT INTO library_albums VALUES (?,?)');
      for (const e of otherAlbums) addOther.run(e.photoId, e.albumPath);
      for (const [position, path] of albumPaths.entries()) addPath.run(path, position);
      // 사용자가 지운 앨범은 만든 기록도 지운다. 그래야 다음 승인 때 지금 분류로 새로 만들 수 있다.
      const alive = new Set(albumIds);
      for (const a of this.db.prepare('SELECT album_path path, album_id id, seen FROM app_albums').all() as { path: string; id: string; seen: number }[]) {
        if (alive.has(a.id.split('/')[0]!)) { this.db.prepare('UPDATE app_albums SET seen=1 WHERE album_path=?').run(a.path); continue; }
        if (!a.seen) continue;
        this.db.prepare('DELETE FROM app_album_items WHERE album_path=?').run(a.path);
        this.db.prepare('DELETE FROM app_albums WHERE album_path=?').run(a.path);
      }
      this.correctTimes();
      const missing = Number(this.db.prepare('UPDATE photos SET missing_since=? WHERE last_scan_id<>? AND missing_since IS NULL').run(at, scan).changes);
      this.db.prepare('UPDATE scans SET finished_at=?, seen=?, added=?, changed=?, missing=? WHERE scan_id=?')
        .run(new Date().toISOString(), assets.length, added, changed, missing, scan);
      return { seen: assets.length, added, changed, missing };
    });
  }

  /**
   * 찍은 순간은 그대로 두고, 현지 시각과 날짜만 찍은 곳의 시간대로 맞춘다. 몇 번 불러도 결과가 같다. 부르는 쪽에서 트랜잭션으로 묶는다.
   * 시간대가 함께 적힌 사진만 맞춘다. 없으면 적힌 시각이 이미 현지 시각일 수 있다(안드로이드, 카메라).
   * 촬영 시각이 아예 없는 사진은 보관함에 들어온 순간을 쓰므로 그때 있던 곳에 맞춘다. 확인하지 못한 사진은 돌려준다.
   */
  correctTimes(): { id: string; path: string }[] {
    const rows = this.db.prepare(`SELECT photo_id id, captured_at at, captured_local local, tz_offset_seconds tzSeconds, latitude lat, longitude lon, camera, time_zoned zoned, source_app app, date_source source,
      CASE WHEN original_state='local' THEN file_path ELSE managed_path END path, missing_since missing,
      (SELECT value FROM photo_labels l WHERE l.photo_id=photos.photo_id AND kind='country' LIMIT 1) country
      FROM photos WHERE captured_at IS NOT NULL AND tz_offset_seconds IS NOT NULL`).all() as unknown as (Omit<TimedPhoto, 'utcMs' | 'own'> & { at: string; local: string; zoned: number | null; app: string | null; source: string; path: string | null; missing: string | null })[];
    const offsets = localOffsets(rows.map((r) => ({ ...r, own: r.app === null, utcMs: Date.parse(r.at) }))), set = this.db.prepare('UPDATE photos SET captured_local=?, captured_date=? WHERE photo_id=?');
    const unsure: { id: string; path: string }[] = [];
    for (const r of rows) {
      const offset = offsets.get(r.id)!;
      if (offset !== r.tzSeconds && r.zoned === null && r.path !== null && r.missing === null) unsure.push({ id: r.id, path: r.path });
      const local = new Date(Date.parse(r.at) + (r.zoned === 1 || (r.zoned === 0 && r.source === 'photos_library') ? offset : r.tzSeconds) * 1000).toISOString().slice(0, 19);
      if (local !== r.local) set.run(local, local.slice(0, 10), r.id);
    }
    return unsure;
  }
  setZoned(id: string, zoned: boolean): void { this.db.prepare('UPDATE photos SET time_zoned=? WHERE photo_id=?').run(Number(zoned), id); }

  /** 저장한 파일과, 그 사진의 복제본이 들어 있어야 할 앨범 폴더 */
  managedFiles(): { id: string; paths: string[]; albums: string[] }[] {
    const albums = Map.groupBy(this.db.prepare('SELECT photo_id id, album_path path FROM album_files').all() as { id: string; path: string }[], (r) => r.id);
    return (this.db.prepare('SELECT photo_id id, managed_path path, managed_extras extras FROM photos WHERE managed_path IS NOT NULL').all() as { id: string; path: string; extras: string | null }[])
      .map((r) => ({ id: r.id, paths: [r.path, ...(r.extras ? JSON.parse(r.extras) as string[] : [])], albums: (albums.get(r.id) ?? []).map((a) => a.path) }));
  }
  forgetAlbumFile(photoId: string, albumPath: string): void { this.db.prepare('DELETE FROM album_files WHERE photo_id=? AND album_path=?').run(photoId, albumPath); }
  /** 관리 폴더에서 사라진 사진을 '아직 저장 안 됨'으로 되돌려 다음 계획에 들어가게 한다. */
  forgetManaged(ids: string[]): void {
    this.transaction(() => {
      const photo = this.db.prepare('UPDATE photos SET managed_path=NULL, managed_hash=NULL, managed_extras=NULL WHERE photo_id=?');
      for (const id of ids) photo.run(id);
    });
  }

  pending(limit: number): PendingPhoto[] {
    return this.db.prepare(`SELECT photo_id id, CASE WHEN original_state='local' THEN file_path ELSE managed_path END path, library_captured_ms libraryMs, tz_offset_seconds tzSeconds
      FROM photos WHERE ${PENDING} ORDER BY photo_id LIMIT ?`).all(limit) as unknown as PendingPhoto[];
  }
  pendingCount(): number {
    return (this.db.prepare(`SELECT COUNT(*) n FROM photos WHERE ${PENDING}`).get() as { n: number }).n;
  }
  retryErrors(): void { this.db.exec("UPDATE photos SET metadata_status='pending', metadata_error=NULL WHERE metadata_status='error'"); }

  saveMetadata(id: string, hash: string, altitude: number | null, d: CaptureDate, zoned: boolean): void {
    this.db.prepare(`UPDATE photos SET file_hash=?, altitude=?, captured_at=?, captured_local=?, captured_date=?, date_source=?,
      date_confidence=?, time_zoned=?, metadata_status='done', metadata_error=NULL WHERE photo_id=?`)
      .run(hash, altitude, d.capturedAt, d.capturedLocal, d.capturedDate, d.source, d.confidence, Number(zoned), id);
  }
  /** 해시를 구했으면 같이 남긴다. EXIF 를 못 읽어도 복사 검증은 할 수 있다. */
  saveError(id: string, message: string, hash: string | null): void {
    this.db.prepare("UPDATE photos SET metadata_status='error', metadata_error=?, file_hash=? WHERE photo_id=?").run(message, hash, id);
  }
}
