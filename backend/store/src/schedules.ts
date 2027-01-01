import { nextRun, type JobName, type RunInfo, type RunStatus, type ScheduleInfo, type ScheduleRule } from '@photo-organizer/api';
import { SCHEDULE, msg, t } from '@photo-organizer/foundation';
import type { Store } from './store.ts';

type Row = { schedule_id: number; job: string; cron: string; timezone: string; enabled: number; overlap: string; misfire: string; asks: number; next_at: string | null; retries: number };
type RunRow = { run_id: number; schedule_id: number; job: string; status: string; scheduled_at: string | null; started_at: string; finished_at: string | null; processed: number; failed: number; message: string | null };
export type ScheduledRun = { runId: number; schedule: ScheduleInfo };
export type Outcome = { status: Extract<RunStatus, 'success' | 'failed' | 'timeout'>; message: string; processed: number; failed: number; /** 다시 하면 될 수 있는 실패 */ retry: boolean };

const SCHEDULE_GONE = msg('이미 지운 예약입니다.');
const toRun = (r: RunRow): RunInfo => ({ runId: r.run_id, scheduleId: r.schedule_id, job: r.job as JobName, status: r.status as RunStatus, scheduledAt: r.scheduled_at, startedAt: r.started_at, finishedAt: r.finished_at, processed: r.processed, failed: r.failed, message: r.message });
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);

/** 예약, 다음 실행 시각, 실행 이력. 시각은 모두 UTC 로 저장해 프로그램이 꺼져 있던 사이에 놓친 것도 안다. */
export class Schedules {
  readonly #store: Store;
  constructor(store: Store) { this.#store = store; }
  get #db() { return this.#store.db; }

  list(): ScheduleInfo[] { return (this.#db.prepare('SELECT * FROM scheduled_jobs ORDER BY schedule_id').all() as Row[]).map((r) => this.#info(r)); }
  get(scheduleId: number): ScheduleInfo {
    const row = this.#db.prepare('SELECT * FROM scheduled_jobs WHERE schedule_id=?').get(scheduleId) as Row | undefined;
    if (!row) throw new Error(t(SCHEDULE_GONE));
    return this.#info(row);
  }
  runs(limit: number = SCHEDULE.shownRuns): RunInfo[] { return (this.#db.prepare('SELECT * FROM job_runs ORDER BY run_id DESC LIMIT ?').all(limit) as RunRow[]).map(toRun); }
  /** since 부터 끝난 실행과 그중 실패한 수 */
  countRuns(since: Date): { total: number; failed: number } {
    return { ...this.#db.prepare("SELECT COUNT(*) total, COALESCE(SUM(status<>'success'),0) failed FROM job_runs WHERE started_at>=? AND status IN ('success','failed','timeout','stopped')").get(since.toISOString()) as { total: number; failed: number } };
  }
  #info(r: Row): ScheduleInfo {
    const last = this.#db.prepare('SELECT * FROM job_runs WHERE schedule_id=? ORDER BY run_id DESC LIMIT 1').get(r.schedule_id) as RunRow | undefined;
    return { scheduleId: r.schedule_id, job: r.job as JobName, cron: r.cron, timezone: r.timezone, on: r.enabled === 1, overlap: r.overlap as ScheduleRule['overlap'], misfire: r.misfire as ScheduleRule['misfire'],
      asks: r.asks === 1, nextAt: r.next_at, retrying: r.retries > 0, last: last ? toRun(last) : null };
  }

  /** scheduleId 가 없으면 새로 만든다. 식을 읽을 수 없으면 저장하지 않고 이전 예약을 그대로 둔다. 고치면 다음 실행은 지금부터 다시 센다. */
  save(scheduleId: number | undefined, rule: ScheduleRule, asks: boolean, now = new Date()): void {
    const next = nextRun(rule, now).toISOString(), at = now.toISOString();
    const values = [rule.job, rule.cron.trim().replace(/\s+/g, ' ').toUpperCase(), rule.timezone, Number(rule.on), rule.overlap, rule.misfire, Number(asks), rule.on ? next : null, at] as const;
    this.#store.transaction(() => {
      if (scheduleId !== undefined) {
        if (!this.#db.prepare('UPDATE scheduled_jobs SET job=?, cron=?, timezone=?, enabled=?, overlap=?, misfire=?, asks=?, next_at=?, updated_at=?, retries=0 WHERE schedule_id=?').run(...values, scheduleId).changes) throw new Error(t(SCHEDULE_GONE));
        return;
      }
      if (this.list().length >= SCHEDULE.max) throw new Error(t`예약은 ${SCHEDULE.max}개까지 만들 수 있습니다.`);
      this.#db.prepare('INSERT INTO scheduled_jobs (job, cron, timezone, enabled, overlap, misfire, asks, next_at, updated_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(...values, at);
    });
  }
  /** 이미 있는 것과 작업·시각이 같으면 더하지 않는다. 더한 수를 돌려준다. */
  addMissing(rules: readonly ScheduleRule[], asks: boolean, now = new Date()): number {
    return this.#store.transaction(() => {
      const have = this.list(), add = rules.filter((r) => !have.some((h) => h.job === r.job && h.cron === r.cron));
      if (have.length + add.length > SCHEDULE.max) throw new Error(t`예약은 ${SCHEDULE.max}개까지 만들 수 있습니다.`);
      const insert = this.#db.prepare('INSERT INTO scheduled_jobs (job, cron, timezone, enabled, overlap, misfire, asks, next_at, updated_at, created_at) VALUES (?,?,?,1,?,?,?,?,?,?)'), at = now.toISOString();
      for (const r of add) insert.run(r.job, r.cron, r.timezone, r.overlap, r.misfire, Number(asks), nextRun(r, now).toISOString(), at, at);
      return add.length;
    });
  }
  /** 켜짐만 바꾼다. 나머지는 저장된 값을 쓰므로 오래된 화면에서 눌러도 규칙이 되돌아가지 않는다. */
  setOn(scheduleId: number, on: boolean, asks: boolean, now = new Date()): void {
    this.#store.transaction(() => {
      const old = this.get(scheduleId);
      this.#db.prepare('UPDATE scheduled_jobs SET enabled=?, asks=?, next_at=?, retries=0, updated_at=? WHERE schedule_id=?')
        .run(Number(on), Number(on ? asks : old.asks), on ? nextRun(old, now).toISOString() : null, now.toISOString(), scheduleId);
    });
  }
  /** 실행 이력은 남긴다. */
  remove(scheduleId: number): void { this.#db.prepare('DELETE FROM scheduled_jobs WHERE schedule_id=?').run(scheduleId); }

  /** except 의 작업은 지금 돌릴 수 없어 기다리게 둔다. */
  isDue(now: Date, except: readonly JobName[] = []): boolean { return this.#due(now, except) !== undefined; }
  #due(now: Date, except: readonly JobName[]): Row | undefined {
    return this.#db.prepare(`SELECT * FROM scheduled_jobs WHERE next_at<=? AND job NOT IN (SELECT value FROM json_each(?)) ORDER BY next_at, schedule_id LIMIT 1`).get(now.toISOString(), JSON.stringify(except)) as Row | undefined;
  }
  /** 때가 된 예약 하나를 맡고 다음 시각으로 넘긴다. 여러 번 놓쳤어도 한 번만 돈다. 작업 잠금을 잡은 채 부른다. */
  claim(now: Date, except: readonly JobName[] = []): ScheduledRun | null {
    return this.#store.transaction(() => {
      this.#closeStopped(now);
      for (let due = this.#due(now, except); due; due = this.#due(now, except)) {
        const late = now.getTime() - Date.parse(due.next_at!) > SCHEDULE.missedMs;
        this.#db.prepare('UPDATE scheduled_jobs SET next_at=? WHERE schedule_id=?').run(nextRun(due, now).toISOString(), due.schedule_id);
        if (!late || due.misfire !== 'skip') return { runId: this.#begin(due, due.next_at, now), schedule: this.#info(due) };
        this.#note(due, 'missed', due.next_at!, now);
      }
      return null;
    });
  }
  /** 시각과 상관없이 지금 한 번 돌린다. 다음 실행 시각은 그대로다. */
  begin(scheduleId: number, now = new Date()): ScheduledRun {
    return this.#store.transaction(() => {
      this.#closeStopped(now);
      const schedule = this.get(scheduleId);
      return { runId: this.#begin({ schedule_id: scheduleId, job: schedule.job }, null, now), schedule };
    });
  }
  #begin({ schedule_id, job }: Pick<Row, 'schedule_id' | 'job'>, scheduledAt: string | null, now: Date): number {
    return Number(this.#db.prepare("INSERT INTO job_runs (schedule_id, job, scheduled_at, started_at, status) VALUES (?,?,?,?,'running')").run(schedule_id, job, scheduledAt, now.toISOString()).lastInsertRowid);
  }
  #note({ schedule_id, job }: Pick<Row, 'schedule_id' | 'job'>, status: RunStatus, scheduledAt: string, now: Date): void {
    this.#db.prepare('INSERT INTO job_runs (schedule_id, job, scheduled_at, started_at, finished_at, status) VALUES (?,?,?,?,?,?)').run(schedule_id, job, scheduledAt, now.toISOString(), now.toISOString(), status);
  }
  /** 잠금을 잡았는데 실행 중이라는 기록이 있으면 그 프로그램은 꺼진 것이다. */
  #closeStopped(now: Date): void { this.#db.prepare("UPDATE job_runs SET status='stopped', finished_at=? WHERE status='running'").run(now.toISOString()); }

  /** 결과를 남기고, 다시 해 볼 실패면 곧 다시 돌게 한다. repeated 는 이번에 다시 해 본 것들을 빼고, 그 앞 차례도 같은 이유로 실패했다는 뜻이다. */
  finished({ runId, schedule: { scheduleId } }: ScheduledRun, { status, message, processed, failed, retry }: Outcome, now = new Date()): { retrying: boolean; repeated: boolean } {
    return this.#store.transaction(() => {
      this.#db.prepare('UPDATE job_runs SET status=?, finished_at=?, processed=?, failed=?, message=? WHERE run_id=?').run(status, now.toISOString(), processed, failed, message, runId);
      this.#db.prepare('DELETE FROM job_runs WHERE started_at<?').run(after(now, -SCHEDULE.keepRunsMs).toISOString());
      const row = this.#db.prepare('SELECT * FROM scheduled_jobs WHERE schedule_id=?').get(scheduleId) as Row | undefined;
      const before = this.#db.prepare("SELECT status, message FROM job_runs WHERE schedule_id=? AND run_id<? AND status IN ('success','failed','timeout') ORDER BY run_id DESC LIMIT 1 OFFSET ?").get(scheduleId, runId, row?.retries ?? 0) as { status: string; message: string } | undefined;
      const repeated = status !== 'success' && before?.status === status && before.message === message;
      if (!row || row.next_at === null) return { retrying: false, repeated };
      let next = row.next_at;
      if (row.overlap === 'skip' && next <= now.toISOString()) { this.#note(row, 'skipped', next, now); next = nextRun(row, now).toISOString(); }
      const wait = status === 'failed' && retry ? SCHEDULE.retryMs[row.retries] : undefined, soon = wait === undefined ? next : after(now, wait).toISOString();
      this.#db.prepare('UPDATE scheduled_jobs SET next_at=?, retries=? WHERE schedule_id=?').run(soon < next ? soon : next, wait === undefined ? 0 : row.retries + 1, scheduleId);
      return { retrying: wait !== undefined, repeated };
    });
  }
}
