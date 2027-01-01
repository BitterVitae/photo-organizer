import { locale, msg, SCHEDULE, t } from '@photo-organizer/foundation';
import { nextCron, parseCron, SYSTEM_TIMEZONE } from './cron.ts';

/** 예약할 수 있는 일. heavy 는 배터리로 쓰는 동안 미룬다. timeoutMinutes 가 지나면 멈추고 다음 차례에 이어서 한다. */
export const JOBS = {
  collect: { name: msg('새 사진 읽기'), note: msg('새로 생기거나 바뀐 사진의 날짜, 장소, 중복 여부를 읽습니다.'), heavy: false, timeoutMinutes: 15 },
  group: { name: msg('사건으로 묶기'), note: msg('읽어 둔 사진을 날짜별로 살펴 여러 날 이어진 여행까지 묶습니다. 확정한 사건은 그대로 둡니다.'), heavy: false, timeoutMinutes: 30 },
  check: { name: msg('읽고 묶기'), note: msg('새 사진을 읽은 뒤 바로 사건으로 묶습니다.'), heavy: false, timeoutMinutes: 30 },
  sync: { name: msg('앨범과 폴더까지 동기화'), note: msg('읽고 묶은 뒤 사진 앱 앨범과 관리 폴더까지 맞춥니다. 확인 창 생략을 켜지 않았으면 바꾸기 전에 묻습니다.'), heavy: true, timeoutMinutes: null },
  copy: { name: msg('승인한 계획 이어서 복사'), note: msg('이미 승인했지만 끝나지 않은 계획만 이어서 합니다. 승인하지 않은 계획은 건드리지 않습니다.'), heavy: true, timeoutMinutes: 60 },
  report: { name: msg('정리 현황 알림'), note: msg('다음에 만들 앨범과 확인할 사건의 수를 알려 줍니다. 아무것도 바꾸지 않습니다.'), heavy: false, timeoutMinutes: 15 },
  health: { name: msg('상태 점검'), note: msg('DB, 사진 보관함, 디스크 여유 공간에 문제가 있으면 알려 줍니다.'), heavy: false, timeoutMinutes: 15 },
  backup: { name: msg('DB 백업'), note: msg('분류와 확정 기록을 백업하고 최근 7개만 남깁니다. 사진은 들어 있지 않습니다.'), heavy: false, timeoutMinutes: 30 },
  cleanup: { name: msg('임시 파일 정리'), note: msg('중단된 작업이 남긴 임시 파일만 지웁니다.'), heavy: false, timeoutMinutes: 15 },
} as const satisfies Record<string, { name: string; note: string; heavy: boolean; timeoutMinutes: number | null }>;
export type JobName = keyof typeof JOBS;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];

/** 같은 예약이 도는 사이에 다음 차례가 왔을 때. skip: 건너뛴다. queue: 끝난 뒤 한 번 더 돈다. */
export const OVERLAPS = { skip: msg('건너뛰기'), queue: msg('끝난 뒤 한 번 실행') } as const;
/** 꺼져 있거나 잠자는 사이에 놓쳤을 때 */
export const MISFIRES = { once: msg('켜진 뒤 한 번 실행'), skip: msg('건너뛰기') } as const;
/** timezone 은 IANA 이름이거나 SYSTEM_TIMEZONE */
export type ScheduleRule = { job: JobName; cron: string; timezone: string; on: boolean; overlap: keyof typeof OVERLAPS; misfire: keyof typeof MISFIRES };
/** skipped: 앞의 실행이 안 끝나 건너뜀. missed: 꺼져 있어 놓침. stopped: 실행 중에 프로그램이 꺼짐 */
export type RunStatus = 'running' | 'success' | 'failed' | 'timeout' | 'skipped' | 'missed' | 'stopped';
export const RUN_STATUS_LABELS: Record<RunStatus, string> = { running: msg('실행 중'), success: msg('완료'), failed: msg('실패'), timeout: msg('시간 초과'), skipped: msg('건너뜀'), missed: msg('놓침'), stopped: msg('중단됨') };
export type RunInfo = {
  runId: number; scheduleId: number; job: JobName; status: RunStatus; /** 직접 실행했으면 null */ scheduledAt: string | null; startedAt: string; finishedAt: string | null;
  processed: number; failed: number; message: string | null;
};
export type ScheduleInfo = ScheduleRule & {
  scheduleId: number; /** 꺼져 있으면 null */ nextAt: string | null; /** 실패해서 곧 다시 하는 중 */ retrying: boolean; last: RunInfo | null;
  /** 확인 창 생략과 상관없이 묻는다. Mac 앱이 아닌 곳에서 저장한 예약이다. */ asks: boolean;
};
/** onBattery 는 Mac 앱만 알 수 있어 웹에서는 null */
export type Scheduler = { paused: boolean; heavyOnBattery: boolean; onBattery: boolean | null };

export const SCHEDULE_NOTES = [
  msg('앱이 켜져 있는 동안 실행합니다. 창은 닫아도 됩니다. 한 번에 하나씩 차례로 합니다.'),
  msg('환경설정에서 확인 창 생략을 켜면 예약한 동기화도 묻지 않고 새 사진을 넣습니다. 켜지 않으면 확인 창에서 묻습니다.'),
];
/** 시스템 알림은 잠금 화면에도 보여서 앨범 이름이 든 자세한 이유는 앱 안에서만 보여 준다. */
export const SCHEDULE_FAILED = msg('예약 실행을 끝내지 못했습니다. 앱의 예약 화면에서 이유를 확인하세요.');
export const SCHEDULE_SYNCED = msg('예약한 동기화가 새 사진을 앨범과 폴더에 넣었습니다.');
export const SCHEDULE_ASKS = msg('웹에서 저장한 예약이라 실행할 때 확인 창에서 묻습니다. Mac 앱에서 다시 저장하면 확인 창 생략을 따릅니다.');
export const DAY_LABELS = [msg('일'), msg('월'), msg('화'), msg('수'), msg('목'), msg('금'), msg('토')] as const;
/** 월요일부터 보여 주는 순서 */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
/** 간격(분)으로 고를 때의 Cron 식 */
export const INTERVALS = new Map<number, string>([[5, '0 */5 * * * *'], [15, '0 */15 * * * *'], [30, '0 */30 * * * *'], [60, '0 0 * * * *'], [180, '0 0 */3 * * *'], [360, '0 0 */6 * * *'], [720, '0 0 */12 * * *']]);

/** 요일과 시각, 또는 간격으로 고를 수 있는 식. 아니면 null 이고 식을 직접 고친다. */
export type Simple = { every: 'week'; days: number[]; time: string } | { every: 'interval'; minutes: number };
export const cronOf = (simple: Simple): string => {
  if (simple.every === 'interval') return INTERVALS.get(simple.minutes)!;
  const [hour, minute] = simple.time.split(':').map(Number), days = DAY_ORDER.filter((d) => simple.days.includes(d));
  return `0 ${minute} ${hour} * * ${days.length === 7 ? '*' : days.join(',')}`;
};
export function simpleOf(cron: string): Simple | null {
  const text = cron.trim().replace(/\s+/g, ' ').toUpperCase();
  for (const [minutes, expression] of INTERVALS) if (text === expression) return { every: 'interval', minutes };
  const m = /^0 (\d{1,2}) (\d{1,2}) [*?] \* ([^#L]+)$/.exec(text);
  if (!m) return null;
  try {
    const { weekdays } = parseCron(text), days = DAY_ORDER.filter((weekday) => weekdays({ year: 0, month: 1, date: 1, last: 31, weekday }));
    return { every: 'week', days: [...days], time: `${m[2]!.padStart(2, '0')}:${m[1]!.padStart(2, '0')}` };
  } catch { return null; }
}
/** 2023-01-01 은 일요일이다. */
export const weekdayName = (day: number): string => new Date(2023, 0, 1 + day).toLocaleDateString(locale(), { weekday: 'long' });

/** 사람이 읽는 말. 흔하지 않은 식은 그대로 보여 준다. */
export function describeCron(cron: string): string {
  const simple = simpleOf(cron), text = cron.trim().replace(/\s+/g, ' ').toUpperCase();
  if (simple?.every === 'interval') return simple.minutes < 60 ? t`${simple.minutes}분마다` : t`${simple.minutes / 60}시간마다`;
  if (simple) {
    const key = simple.days.join('');
    return `${simple.days.length === 7 ? t`매일` : key === '12345' ? t`평일` : key === '60' ? t`주말` : t`매주 ${simple.days.map((d) => t(DAY_LABELS[d]!)).join('·')}`} ${simple.time}`;
  }
  const seconds = /^(?:0\/|\*\/)(\d+) \* \* \* \* \*$/.exec(text), hourly = /^0 (\d{1,2}) \* [*?] \* [*?]$/.exec(text);
  const minutes = /^0 (?:0|\*)\/(\d+) \* [*?] \* [*?]$/.exec(text), hours = /^0 0 (?:0|\*)\/(\d+) [*?] \* [*?]$/.exec(text);
  if (seconds && 60 % Number(seconds[1]) === 0) return t`${Number(seconds[1])}초마다`;
  if (text === '0 * * * * *') return t`${1}분마다`;
  if (minutes && 60 % Number(minutes[1]) === 0) return t`${Number(minutes[1])}분마다`;
  if (hours && 24 % Number(hours[1]) === 0) return t`${Number(hours[1])}시간마다`;
  if (hourly) return t`매시 ${Number(hourly[1])}분`;
  const at = /^0 (\d{1,2}) (\d{1,2}) (\S+) \* (\S+)$/.exec(text);
  if (at) {
    const time = `${at[2]!.padStart(2, '0')}:${at[1]!.padStart(2, '0')}`, [, , , date = '', weekday = ''] = at, free = (f: string) => f === '*' || f === '?';
    const near = /^(\d{1,2})W$/.exec(date), nth = /^(\w+)#([1-5])$/.exec(weekday);
    if (free(weekday) && /^\d{1,2}$/.test(date)) return t`매월 ${Number(date)}일 ${time}`;
    if (free(weekday) && date === 'L') return t`매월 마지막 날 ${time}`;
    if (free(weekday) && near) return t`매월 ${Number(near[1])}일에 가까운 평일 ${time}`;
    if (free(date) && nth) { const day = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].indexOf(nth[1]!); return t`매월 ${Number(nth[2])}번째 ${weekdayName(day < 0 ? Number(nth[1]) % 7 : day)} ${time}`; }
  }
  return text;
}
export const describeSchedule = ({ cron, timezone }: Pick<ScheduleRule, 'cron' | 'timezone'>): string => `${describeCron(cron)}${timezone === SYSTEM_TIMEZONE ? '' : ` (${timezone})`}`;

/** from 다음으로 돌 때. 식이 잘못됐으면 던진다. */
export const nextRun = ({ cron, timezone }: Pick<ScheduleRule, 'cron' | 'timezone'>, from: Date): Date => nextCron(parseCron(cron), timezone, from);
export function nextRuns(rule: Pick<ScheduleRule, 'cron' | 'timezone'>, from: Date, count: number = SCHEDULE.previews): Date[] {
  const runs: Date[] = [];
  while (runs.length < count) runs.push(nextRun(rule, runs.at(-1) ?? from));
  return runs;
}

/** 저장은 되지만 알고 있어야 할 것. others 는 켜져 있는 다른 예약이다. */
export function scheduleWarnings(rule: ScheduleRule, runs: Date[], others: readonly ScheduleRule[]): string[] {
  const gap = Math.min(...runs.slice(1).map((d, i) => d.getTime() - runs[i]!.getTime())), first = runs[0]!, { heavy } = JOBS[rule.job];
  const clash = heavy && others.some((o) => o.on && JOBS[o.job].heavy && nextRun(o, new Date(first.getTime() - 1000)).getTime() === first.getTime());
  return [
    gap < SCHEDULE.frequentMs ? t`1분보다 자주 실행하면 CPU 와 디스크를 계속 씁니다.` : null,
    heavy && gap < SCHEDULE.heavyFrequentMs ? t`오래 걸리는 일이라 1시간보다 자주 실행하면 다른 예약이 밀릴 수 있습니다.` : null,
    rule.job === 'sync' ? t`확인 창 생략을 켜 두었다면 승인을 묻지 않고 복사합니다.` : null,
    clash ? t`오래 걸리는 다른 예약과 시작 시각이 같아 차례로 실행합니다.` : null,
  ].filter((w) => w !== null);
}

/** 작업마다 고를 수 있는 시각. 직접 쓴 식도 쓸 수 있다. */
export const PRESETS: Record<JobName, readonly string[]> = {
  collect: ['*/30 * * * * *', '0 * * * * *', '0 */2 * * * *', '0 */5 * * * *', '0 */10 * * * *', '0 */15 * * * *', '0 */30 * * * *', '0 0 * * * *', '0 0 */3 * * *', '0 30 1 * * *', '0 0 2 * * SAT,SUN'],
  group: ['0 30 2 * * *', '0 0 */6 * * *', '0 0 3 * * SUN', '0 0 4 1 * *'],
  check: ['0 */30 * * * *', '0 20 * * * *', '0 0 1 * * *', '0 0 1 * * MON-FRI', '0 0 1 * * SAT,SUN', '0 0 2 1 * *'],
  sync: ['0 0 21 * * *', '0 0 4 * * *', '0 0 5 * * SAT,SUN', '0 0 3 * * SUN', '0 0 4 L * *'],
  copy: ['0 */15 * * * *', '0 45 * * * *', '0 0 4 * * *', '0 0 5 * * SAT,SUN'],
  report: ['0 0 5 * * *', '0 0 */12 * * *', '0 30 6 * * *', '0 0 7 * * MON', '0 0 8 1 * *'],
  health: ['0 */5 * * * *', '0 */15 * * * *', '0 5 * * * *'],
  backup: ['0 0 0 * * *', '0 0 1 * * SUN', '0 30 3 ? * SUN#1'],
  cleanup: ['0 0 5 * * *', '0 0 6 * * SUN'],
};
/** 한 번에 더하는 예약 묶음. 앨범과 폴더를 바꾸는 일은 사용자가 직접 더하게 넣지 않는다. */
export const PROFILES = {
  normal: { name: msg('일반'), note: msg('5분마다 새 사진을 읽고 밤에 묶습니다.'), jobs: [['collect', '0 */5 * * * *'], ['group', '0 30 2 * * *'], ['report', '0 0 5 * * *'], ['health', '0 */15 * * * *'], ['backup', '0 0 0 * * *']] },
  light: { name: msg('저부하'), note: msg('30분마다 읽고 하루 한 번 묶습니다.'), jobs: [['collect', '0 */30 * * * *'], ['group', '0 30 3 * * *'], ['report', '0 0 7 * * *']] },
  initial: { name: msg('처음 읽기'), note: msg('사진이 아주 많을 때 밤에 한 번씩 읽고 묶습니다.'), jobs: [['collect', '0 0 1 * * *'], ['group', '0 0 4 * * *']] },
} as const satisfies Record<string, { name: string; note: string; jobs: readonly (readonly [JobName, string])[] }>;
export type ProfileName = keyof typeof PROFILES;

export const DEFAULT_SCHEDULE: ScheduleRule = { job: 'check', cron: '0 0 21 * * *', timezone: SYSTEM_TIMEZONE, on: true, overlap: 'skip', misfire: 'once' };
