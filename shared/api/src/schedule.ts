import { SCHEDULE } from '@photo-organizer/foundation';

/** check: 읽고 분류만 한다. sync: 앨범과 폴더까지 맞추되, 바꾸기 전에 늘 확인 창에서 묻는다. */
export type ScheduleAction = 'check' | 'sync';
/** every 가 hours 면 hours 시간마다, week 면 고른 요일(0=일요일)의 time 에 돈다. */
export type ScheduleRule = { action: ScheduleAction; every: 'hours' | 'week'; hours: number; days: number[]; time: string; on: boolean };
export type ScheduleInfo = ScheduleRule & { scheduleId: number; /** 꺼져 있으면 null */ nextAt: string | null; lastAt: string | null; lastOk: boolean | null; lastMessage: string | null };

export const SCHEDULE_ACTION_LABELS: Record<ScheduleAction, string> = { check: '읽고 분류만', sync: '앨범과 폴더까지 동기화' };
export const SCHEDULE_NOTES = [
  'Mac 앱이 켜져 있는 동안 실행합니다. 창은 닫아도 됩니다.',
  '잠자기 중이거나 앱이 꺼져 있어 놓친 예약은 다시 켜졌을 때 한 번만 실행합니다.',
  '앨범과 폴더를 바꾸기 전에는 확인 창 생략을 켰어도 늘 묻습니다.',
];
/** 시스템 알림은 잠금 화면에도 보여서 앨범 이름이 든 자세한 이유는 앱 안에서만 보여 준다. */
export const SCHEDULE_FAILED = '예약 실행을 끝내지 못했습니다. 앱의 예약 화면에서 이유를 확인하세요.';
export const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;
/** 월요일부터 보여 주는 순서 */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export function describeSchedule({ every, hours, days, time }: ScheduleRule): string {
  if (every === 'hours') return `${hours}시간마다`;
  const picked = DAY_ORDER.filter((d) => days.includes(d)), key = picked.join('');
  return `${picked.length === 7 ? '매일' : key === '12345' ? '평일' : key === '60' ? '주말' : `매주 ${picked.map((d) => DAY_LABELS[d]).join('·')}`} ${time}`;
}

/** from 다음으로 돌 때. 이 Mac 의 현지 시각으로 센다. */
export function nextRun({ every, hours, days, time }: ScheduleRule, from: Date): Date {
  if (every === 'hours') return new Date(from.getTime() + hours * 3_600_000);
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  for (let i = 0; i <= 7; i++) {
    const at = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, hour, minute);
    if (at > from && days.includes(at.getDay())) return at;
  }
  throw new Error('예약할 요일을 하나 이상 고르세요.');
}

export const DEFAULT_SCHEDULE: ScheduleRule = { action: 'check', every: 'week', hours: SCHEDULE.hours[1], days: [0, 1, 2, 3, 4, 5, 6], time: '21:00', on: true };
