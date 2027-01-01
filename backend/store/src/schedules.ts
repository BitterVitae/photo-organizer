import { nextRun, type ScheduleInfo, type ScheduleRule } from '@photo-organizer/api';
import { SCHEDULE } from '@photo-organizer/foundation';
import type { Store } from './store.ts';

type Row = { schedule_id: number; rule: string; next_at: string | null; last_at: string | null; last_ok: number | null; last_message: string | null };
const toInfo = (r: Row): ScheduleInfo => ({ ...(JSON.parse(r.rule) as ScheduleRule), scheduleId: r.schedule_id, nextAt: r.next_at, lastAt: r.last_at, lastOk: r.last_ok === null ? null : r.last_ok === 1, lastMessage: r.last_message });

const SCHEDULE_GONE = '이미 지운 예약입니다.';

/** 예약과 다음 실행 시각. 프로그램이 꺼져 있어도 놓친 것을 알 수 있게 시각을 저장한다. */
export class Schedules {
  readonly #store: Store;
  constructor(store: Store) { this.#store = store; }

  list(): ScheduleInfo[] { return (this.#store.db.prepare('SELECT * FROM schedules ORDER BY schedule_id').all() as Row[]).map(toInfo); }

  /** scheduleId 가 없으면 새로 만든다. 고치면 다음 실행은 지금부터 다시 센다. */
  save(scheduleId: number | undefined, rule: ScheduleRule, now = new Date()): void {
    const next = rule.on ? nextRun(rule, now).toISOString() : null, text = JSON.stringify(rule);
    this.#store.transaction(() => {
      if (scheduleId !== undefined) {
        if (!this.#store.db.prepare('UPDATE schedules SET rule=?, next_at=? WHERE schedule_id=?').run(text, next, scheduleId).changes) throw new Error(SCHEDULE_GONE);
        return;
      }
      if (this.list().length >= SCHEDULE.max) throw new Error(`예약은 ${SCHEDULE.max}개까지 만들 수 있습니다.`);
      this.#store.db.prepare('INSERT INTO schedules (rule, next_at) VALUES (?,?)').run(text, next);
    });
  }
  /** 켜짐만 바꾼다. 나머지는 저장된 값을 쓰므로 오래된 화면에서 눌러도 규칙이 되돌아가지 않는다. */
  setOn(scheduleId: number, on: boolean, now = new Date()): void {
    this.#store.transaction(() => {
      const row = this.#store.db.prepare('SELECT rule FROM schedules WHERE schedule_id=?').get(scheduleId) as { rule: string } | undefined;
      if (!row) throw new Error(SCHEDULE_GONE);
      const rule: ScheduleRule = { ...(JSON.parse(row.rule) as ScheduleRule), on };
      this.#store.db.prepare('UPDATE schedules SET rule=?, next_at=? WHERE schedule_id=?').run(JSON.stringify(rule), on ? nextRun(rule, now).toISOString() : null, scheduleId);
    });
  }
  remove(scheduleId: number): void { this.#store.db.prepare('DELETE FROM schedules WHERE schedule_id=?').run(scheduleId); }

  isDue(now: Date): boolean { return this.#store.db.prepare('SELECT 1 FROM schedules WHERE next_at <= ?').get(now.toISOString()) !== undefined; }
  /** 때가 된 예약 하나를 맡고 다음 시각으로 넘긴다. 여러 번 놓쳤어도 한 번만 돈다. */
  claim(now: Date): ScheduleInfo | null {
    return this.#store.transaction(() => {
      const due = this.#store.db.prepare('SELECT * FROM schedules WHERE next_at <= ? ORDER BY next_at, schedule_id LIMIT 1').get(now.toISOString()) as Row | undefined;
      if (!due) return null;
      const info = toInfo(due);
      this.#store.db.prepare('UPDATE schedules SET next_at=? WHERE schedule_id=?').run(nextRun(info, now).toISOString(), info.scheduleId);
      return info;
    });
  }
  finished(scheduleId: number, { ok, message }: { ok: boolean; message: string }, now = new Date()): void {
    this.#store.db.prepare('UPDATE schedules SET last_at=?, last_ok=?, last_message=? WHERE schedule_id=?').run(now.toISOString(), Number(ok), message, scheduleId);
  }
}
