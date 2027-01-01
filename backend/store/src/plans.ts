import { extname, join } from 'node:path';
import { LIMITS, PATHS, SYNC, t } from '@photo-organizer/foundation';
import { folderKey } from '@photo-organizer/library';
import { OPEN_PLAN_STATUSES, PLAN_STATUS_LABELS, type FailureReason, type PlanStatus, type PlanSummary, StopError } from '@photo-organizer/api';
import { PLANNABLE, type Store } from './store.ts';

/** 원본이 내려갔거나 라이브 포토의 동영상이 없으면 복사로는 온전히 저장할 수 없어 사진 앱에서 받는다. */
const METHOD = "CASE WHEN p.original_state='cloud_only' OR (p.is_live AND p.live_pair_path IS NULL) THEN 'export' ELSE 'copy' END";
const OPEN = `s.status IN (${OPEN_PLAN_STATUSES.map((s) => `'${s}'`).join(',')})`;

export type Operation = {
  photoId: string; method: 'copy' | 'export'; sourcePath: string; livePairPath: string | null; isLive: number;
  targetPath: string; expectedHash: string | null;
};

export type FolderOperation = {
  photoId: string; albumPath: string; action: 'add' | 'remove';
  managedPath: string | null; managedExtras: string | null;
};

export function targetFor(originalsDir: string, p: { id: string; path: string; local: string | null }): string {
  const ext = extname(p.path).toLowerCase(), short = p.id.slice(0, 8);
  if (!p.local) return join(originalsDir, PATHS.unknownDateDir, `${p.id}${ext}`);
  const [date, time] = p.local.split('T') as [string, string];
  return join(originalsDir, date.slice(0, 4), date.slice(5, 7), `${date}_${time.replaceAll(':', '')}_${short}${ext}`);
}

/** 사람이 확인 창이나 터미널에서 승인했는지 본다. */
export function requireApproval(typed: string): void {
  if (typed.trim() !== SYNC.approvalWord) throw new StopError(t`승인하지 않았습니다.`);
}

export class SyncPlans {
  readonly store: Store;
  constructor(store: Store) { this.store = store; }

  /** 아직 받지 않은 사진으로 계획만 만든다. 파일은 건드리지 않는다. limit 은 복사·앨범 변경을 합쳐 건드릴 사진 수다. */
  propose(originalsDir: string, limit?: number): PlanSummary | null {
    const { db } = this.store;
    return this.store.transaction(() => {
      // 해시를 아직 못 구한 로컬 사진은 복사 검증을 할 수 없어 다음 계획으로 넘긴다.
      const rows = db.prepare(`SELECT photo_id id, file_path path, captured_local local, ${METHOD} method, file_hash hash,
          (SELECT o.target_path FROM file_operations o WHERE o.photo_id=p.photo_id AND o.status='done' ORDER BY o.plan_id DESC LIMIT 1) saved,
          COALESCE(file_size, original_size) bytes FROM photos p
        WHERE managed_path IS NULL AND missing_since IS NULL AND ${PLANNABLE}
          AND photo_id NOT IN (SELECT o.photo_id FROM file_operations o JOIN sync_plans s USING (plan_id) WHERE ${OPEN} AND o.status<>'done')
        ORDER BY original_state, captured_local DESC LIMIT ?`).all(limit ?? -1) as { id: string; path: string; local: string | null; method: string; hash: string | null; saved: string | null; bytes: number | null }[];
      const id = Number(db.prepare("INSERT INTO sync_plans (created_at, status) VALUES (?, 'proposed')").run(new Date().toISOString()).lastInsertRowid);
      const add = db.prepare("INSERT INTO file_operations (plan_id, photo_id, method, target_path, bytes, expected_hash, status) VALUES (?,?,?,?,?,?,'pending')");
      // 전에 저장했던 사진은 같은 이름을 쓴다. 이름이 바뀌면 앨범 폴더의 옛 복제본을 찾지 못한다.
      for (const r of rows) add.run(id, r.id, r.method, r.saved ?? targetFor(originalsDir, r), r.bytes, r.hash);
      // 앨범 구성과 폴더 구성의 차이. iCloud 에서 사라진 사진은 폴더에서 빼지 않고 그대로 둔다.
      const open = `SELECT 1 FROM folder_operations o JOIN sync_plans s USING (plan_id)
        WHERE ${OPEN} AND o.status<>'done' AND o.photo_id=x.photo_id AND o.album_path=x.album_path`;
      const changes = db.prepare(`SELECT x.photo_id photoId, x.album_path albumPath, 'add' action FROM album_entries x JOIN photos p USING (photo_id)
          WHERE p.missing_since IS NULL AND NOT EXISTS (SELECT 1 FROM album_files f WHERE f.photo_id=x.photo_id AND f.album_path=x.album_path)
          AND (p.managed_path IS NOT NULL OR x.photo_id IN (SELECT photo_id FROM file_operations WHERE plan_id=$id)) AND NOT EXISTS (${open})
        UNION ALL
        SELECT x.photo_id, x.album_path, 'remove' FROM album_files x JOIN photos p USING (photo_id)
          WHERE p.missing_since IS NULL AND NOT EXISTS (SELECT 1 FROM album_entries e WHERE e.photo_id=x.photo_id AND e.album_path=x.album_path)
          AND NOT EXISTS (${open}) ORDER BY 1, 2`).all({ $id: id }) as { photoId: string; albumPath: string; action: string }[];
      const chosen = new Set(rows.map((r) => r.id));
      const addFolder = db.prepare("INSERT INTO folder_operations (plan_id, photo_id, album_path, action, status) VALUES (?,?,?,?,'pending')");
      for (const c of changes) {
        if (limit !== undefined && !chosen.has(c.photoId) && chosen.size >= limit) continue;
        chosen.add(c.photoId);
        addFolder.run(id, c.photoId, c.albumPath, c.action);
      }
      if (chosen.size === 0) { db.prepare('DELETE FROM sync_plans WHERE plan_id=?').run(id); return null; }
      return this.get(id);
    });
  }

  list(): PlanSummary[] {
    const count = (table: string, where: string) => `(SELECT COUNT(*) FROM ${table} o WHERE o.plan_id=s.plan_id AND ${where})`;
    const both = (where: string) => `${count('file_operations', where)} + ${count('folder_operations', where)}`;
    const plans = this.store.db.prepare(`SELECT s.plan_id planId, s.status, s.created_at createdAt,
      ${count('file_operations', '1')} total, ${count('file_operations', "o.method='copy'")} copyCount,
      ${count('file_operations', "o.method='export'")} exportCount, ${count('folder_operations', "o.action='add'")} addCount,
      ${count('folder_operations', "o.action='remove'")} removeCount,
      (SELECT COALESCE(SUM(o.bytes),0) FROM file_operations o WHERE o.plan_id=s.plan_id AND o.status<>'done') bytes,
      ${both("o.status='done'")} done, ${both("o.status='error'")} failed
      FROM sync_plans s ORDER BY s.plan_id`).all() as unknown as Omit<PlanSummary, 'failures'>[];
    const reasons = this.store.db.prepare(`SELECT plan_id planId, error message, COUNT(*) count FROM (
        SELECT plan_id, error FROM file_operations WHERE status='error' UNION ALL SELECT plan_id, error FROM folder_operations WHERE status='error')
      GROUP BY 1, 2 ORDER BY 3 DESC, 2`).all() as unknown as (FailureReason & { planId: number })[];
    return plans.map((p) => ({ ...p, failures: reasons.filter((r) => r.planId === p.planId).slice(0, LIMITS.failureReasons).map(({ message, count }) => ({ message, count })) }));
  }
  get(id: number): PlanSummary {
    const plan = this.list().find((p) => p.planId === id);
    if (!plan) throw new Error(t`계획 ${id} 이(가) 없습니다.`);
    return plan;
  }

  /** 승인으로 가는 유일한 길. 사용자가 입력한 말이 정확히 맞아야 한다. */
  approve(id: number, typed: string): void {
    requireApproval(typed);
    this.#move(id, ['proposed'], 'approved', 'approved_at');
  }
  /** 확인 창 생략으로 승인한다. 더하기만 하는 계획만 된다. */
  approveUnseen(id: number): void {
    if (this.get(id).removeCount > 0) throw new Error(t`폴더에서 빼는 계획은 확인 없이 승인할 수 없습니다.`);
    this.store.transaction(() => { this.#move(id, ['proposed'], 'approved', 'approved_at'); this.store.db.prepare('UPDATE sync_plans SET unseen=1 WHERE plan_id=?').run(id); });
  }
  isUnseen(id: number): boolean { return (this.store.db.prepare('SELECT unseen FROM sync_plans WHERE plan_id=?').get(id) as { unseen: number } | undefined)?.unseen === 1; }
  /** 생략으로 승인됐던 계획을 사람이 보고 승인했다. */
  approveSeen(id: number, typed: string): void { requireApproval(typed); this.store.db.prepare('UPDATE sync_plans SET unseen=0 WHERE plan_id=?').run(id); }
  cancel(id: number): void { this.#move(id, OPEN_PLAN_STATUSES, 'cancelled', 'finished_at'); }
  finish(id: number): void { this.#move(id, ['approved'], 'done', 'finished_at'); }

  #move(id: number, from: readonly PlanStatus[], to: PlanStatus, stamp: 'approved_at' | 'finished_at'): void {
    const { status } = this.get(id);
    if (!from.includes(status)) throw new Error(t`계획 ${id} 은(는) 지금 '${t(PLAN_STATUS_LABELS[status])}' 상태라 바꿀 수 없습니다.`);
    this.store.db.prepare(`UPDATE sync_plans SET status=?, ${stamp}=? WHERE plan_id=?`).run(to, new Date().toISOString(), id);
  }

  /** 계획을 만든 뒤 가리거나 지운 사진은 뺀다. 전에 실패한 것은 뒤로 미뤄 나머지를 막지 않게 한다. */
  remaining(id: number): Operation[] {
    return this.store.db.prepare(`SELECT o.photo_id photoId, ${METHOD} method, o.target_path targetPath, p.file_path sourcePath,
      p.live_pair_path livePairPath, p.is_live isLive, o.expected_hash expectedHash FROM file_operations o JOIN photos p USING (photo_id)
      WHERE o.plan_id=? AND o.status<>'done' AND p.missing_since IS NULL ORDER BY o.status='error', o.method, o.target_path`).all(id) as unknown as Operation[];
  }
  complete(id: number, photoId: string, hash: string, extras: string[]): void {
    this.store.transaction(() => {
      const target = (this.store.db.prepare('SELECT target_path t FROM file_operations WHERE plan_id=? AND photo_id=?').get(id, photoId) as { t: string }).t;
      this.store.db.prepare("UPDATE file_operations SET status='done', file_hash=?, error=NULL, updated_at=? WHERE plan_id=? AND photo_id=?")
        .run(hash, new Date().toISOString(), id, photoId);
      this.store.db.prepare(`UPDATE photos SET managed_path=?, managed_hash=?, managed_extras=?,
        metadata_status=CASE metadata_status WHEN 'waiting_download' THEN 'pending' ELSE metadata_status END WHERE photo_id=?`).run(target, hash, extras.length ? JSON.stringify(extras) : null, photoId);
    });
  }
  fail(id: number, photoId: string, message: string): void {
    this.store.db.prepare("UPDATE file_operations SET status='error', error=?, updated_at=? WHERE plan_id=? AND photo_id=?")
      .run(message, new Date().toISOString(), id, photoId);
  }

  /** 빼기가 먼저다. 대소문자만 바뀐 폴더는 같은 폴더라서, 넣은 뒤에 빼면 방금 넣은 파일이 지워진다. */
  remainingFolders(id: number): FolderOperation[] {
    return this.store.db.prepare(`SELECT o.photo_id photoId, o.album_path albumPath, o.action, p.managed_path managedPath, p.managed_extras managedExtras
      FROM folder_operations o JOIN photos p USING (photo_id) WHERE o.plan_id=? AND o.status<>'done' AND p.missing_since IS NULL ORDER BY o.action DESC, o.album_path`).all(id) as unknown as FolderOperation[];
  }
  /** 철자만 다른 같은 폴더에도 이 사진이 있으면, 빼더라도 파일은 지우면 안 된다. */
  sharesFolder(op: FolderOperation): boolean {
    return (this.store.db.prepare('SELECT album_path path FROM album_files WHERE photo_id=? AND album_path<>?').all(op.photoId, op.albumPath) as { path: string }[])
      .some((r) => folderKey(r.path) === folderKey(op.albumPath));
  }
  completeFolder(id: number, op: FolderOperation): void {
    this.store.transaction(() => {
      this.store.db.prepare(op.action === 'add' ? 'INSERT OR IGNORE INTO album_files VALUES (?,?)' : 'DELETE FROM album_files WHERE photo_id=? AND album_path=?').run(op.photoId, op.albumPath);
      this.#folderStatus(id, op, 'done', null);
    });
  }
  failFolder(id: number, op: FolderOperation, message: string): void { this.#folderStatus(id, op, 'error', message); }
  #folderStatus(id: number, op: FolderOperation, status: 'done' | 'error', error: string | null): void {
    this.store.db.prepare('UPDATE folder_operations SET status=?, error=?, updated_at=? WHERE plan_id=? AND photo_id=? AND album_path=?')
      .run(status, error, new Date().toISOString(), id, op.photoId, op.albumPath);
  }
}
