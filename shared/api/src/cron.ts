import { msg, t } from '@photo-organizer/foundation';

/**
 * Spring 의 6필드 Cron(초 분 시 날짜 달 요일). 연도 필드와 @daily 같은 줄임말은 받지 않는다.
 * 날짜와 요일을 모두 정하면 둘 다 맞는 날에만 돈다(Spring 과 같고 Unix cron 과 다르다).
 */
export const CRON_FIELDS = [msg('초'), msg('분'), msg('시'), msg('날짜'), msg('달'), msg('요일')] as const;
const RANGES = [[0, 59], [0, 59], [0, 23], [1, 31], [1, 12], [0, 7]] as const;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
/** 이 Mac 의 시간대를 따른다는 뜻 */
export const SYSTEM_TIMEZONE = 'system';

type Day = { year: number; month: number; date: number; weekday: number; /** 그달의 마지막 날짜 */ last: number };
type Match = (d: Day) => boolean;
export type Cron = { seconds: number[]; minutes: number[]; hours: number[]; months: Set<number>; dates: Match; weekdays: Match; /** 시 필드가 * 로 시작한다 */ everyHour: boolean };

const weekdayOf = (year: number, month: number, date: number) => new Date(Date.UTC(year, month - 1, date)).getUTCDay();
const bad = (field: number, text: string) => new Error(t`${t(CRON_FIELDS[field]!)} 자리의 '${text}' 을(를) 읽을 수 없습니다.`);

function numberOf(text: string, field: number, startsRange = false): number {
  const name = field === 4 ? MONTHS.indexOf(text) + 1 : field === 5 ? DAYS.indexOf(text) : -1;
  if (/^[A-Z]{3}$/.test(text) && name >= (field === 4 ? 1 : 0)) return field === 5 && name === 0 && !startsRange ? 7 : name;
  const n = Number(text), [min, max] = RANGES[field]!;
  if (!/^\d{1,2}$/.test(text) || n < min || n > max) throw bad(field, text);
  return n;
}
/** 별표, 숫자, 범위, 간격. */
function numbersOf(item: string, field: number): number[] {
  const m = /^(?:(\*)|(\w+)(?:-(\w+))?)(?:\/(\d{1,2}))?$/.exec(item);
  if (!m) throw bad(field, item);
  const [min, max] = RANGES[field]!, step = m[4] === undefined ? 1 : Number(m[4]);
  const from = m[1] ? min : numberOf(m[2]!, field, m[3] !== undefined), to = m[1] ? max : m[3] !== undefined ? numberOf(m[3], field) : m[4] !== undefined ? max : from;
  if (step < 1 || from > to) throw bad(field, item);
  const out: number[] = [];
  for (let n = from; n <= to; n += step) out.push(n);
  return out;
}
/** nW: 그달 안에서 가장 가까운 평일 */
function nearestWeekday({ year, month, last }: Day, date: number): number {
  const day = weekdayOf(year, month, date);
  return day === 6 ? (date === 1 ? 3 : date - 1) : day === 0 ? (date === last ? date - 2 : date + 1) : date;
}
function dateItem(item: string): Match {
  if (item === 'L') return (d) => d.date === d.last;
  if (item === 'LW') return (d) => d.date === nearestWeekday(d, d.last);
  const before = /^L-(\d{1,2})$/.exec(item), near = /^(\d{1,2})W$/.exec(item);
  if (before) { const n = Number(before[1]); if (n < 1 || n > 30) throw bad(3, item); return (d) => d.date === d.last - n; }
  if (near) { const n = numberOf(near[1]!, 3); return (d) => n <= d.last && d.date === nearestWeekday(d, n); }
  const set = new Set(numbersOf(item, 3));
  return (d) => set.has(d.date);
}
function weekdayItem(item: string): Match {
  const nth = /^(\w+)#([1-5])$/.exec(item), last = /^(\d|[A-Z]{3})L$/.exec(item);
  if (nth) { const day = numberOf(nth[1]!, 5) % 7, n = Number(nth[2]); return (d) => d.weekday === day && Math.ceil(d.date / 7) === n; }
  if (last) { const day = numberOf(last[1]!, 5) % 7; return (d) => d.weekday === day && d.date + 7 > d.last; }
  const set = new Set(numbersOf(item, 5).map((n) => n % 7));
  return (d) => set.has(d.weekday);
}
const any = (field: string, item: (text: string) => Match): Match => {
  if (field === '?') return () => true;
  const all = field.split(',').map(item);
  return (d) => all.some((match) => match(d));
};

/** 잘못된 식이면 어느 자리가 왜 틀렸는지 던진다. */
export function parseCron(expression: string): Cron {
  const fields = expression.trim().toUpperCase().split(/\s+/);
  if (fields.length !== CRON_FIELDS.length) throw new Error(t`Cron 식은 초 분 시 날짜 달 요일의 6자리여야 합니다.`);
  const [s, m, h, date, month, weekday] = fields as [string, string, string, string, string, string];
  const list = (text: string, field: number) => [...new Set(text.split(',').flatMap((item) => numbersOf(item, field)))].sort((a, b) => a - b);
  return { seconds: list(s, 0), minutes: list(m, 1), hours: list(h, 2), months: new Set(list(month, 4)), dates: any(date, dateItem), weekdays: any(weekday, weekdayItem), everyHour: h.startsWith('*') };
}

const DAY_MS = 86_400_000, MIN_MS = 60_000;
/** 윤년 2월 29일이 정해진 요일과 겹치는 날까지 찾을 수 있는 기간 */
const SEARCH_DAYS = 366 * 41;
const formats = new Map<string, Intl.DateTimeFormat>();
/** 그 시각에 시간대가 UTC 보다 얼마나 빠른지(ms) */
function offsetAt(ms: number, timezone: string): number {
  // 여행 중에 Mac 의 시간대가 바뀌어도 따라가도록 기억해 두지 않는다.
  if (timezone === SYSTEM_TIMEZONE) return -new Date(ms).getTimezoneOffset() * MIN_MS;
  let format = formats.get(timezone);
  if (!format) formats.set(timezone, format = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = Object.fromEntries(format.formatToParts(ms).map((x) => [x.type, Number(x.value)])) as Record<string, number>;
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(ms / 1000) * 1000;
}

/**
 * from 다음에 도는 시각. 서머타임으로 사라진 시각은 그만큼 뒤로 미루고, 두 번 오는 시각은 먼저 온 때만 돈다(매시간 도는 식은 두 번 다).
 */
export function nextCron(cron: Cron, timezone: string, from: Date): Date {
  const start = from.getTime(), firstDay = Math.floor((start + offsetAt(start, timezone)) / DAY_MS) * DAY_MS;
  for (let i = 0; i < SEARCH_DAYS; i++) {
    const midnight = firstDay + i * DAY_MS, at = new Date(midnight), year = at.getUTCFullYear(), month = at.getUTCMonth() + 1;
    if (!cron.months.has(month)) continue;
    const day: Day = { year, month, date: at.getUTCDate(), weekday: at.getUTCDay(), last: new Date(Date.UTC(year, month, 0)).getUTCDate() };
    if (!cron.dates(day) || !cron.weekdays(day)) continue;
    const found = nextInDay(cron, timezone, midnight, start);
    if (found !== null) return new Date(found);
  }
  throw new Error(t`이 Cron 식에 맞는 날이 없습니다.`);
}
function nextInDay(cron: Cron, timezone: string, midnight: number, start: number): number | null {
  // 하루 안에서 시간대가 바뀌면 바뀌는 순간을 찾아 앞뒤를 나눠 센다.
  let low = midnight - offsetAt(midnight - DAY_MS, timezone), high = low + DAY_MS + 3 * 60 * MIN_MS;
  const before = offsetAt(low, timezone), after = offsetAt(high, timezone);
  if (before !== after) while (high - low > 1000) { const mid = Math.floor((low + high) / 2000) * 1000; if (offsetAt(mid, timezone) === before) low = mid; else high = mid; }
  const change = before === after ? Infinity : high;
  let best: number | null = null;
  const consider = (ms: number) => { if (ms > start && (best === null || ms < best)) best = ms; };
  for (const h of cron.hours) {
    const hour = midnight + h * 60 * MIN_MS;
    if (hour - Math.min(before, after) + 60 * MIN_MS <= start) continue;
    if (best !== null && change === Infinity) break;
    for (const m of cron.minutes) for (const s of cron.seconds) {
      const local = hour + m * MIN_MS + s * 1000, early = local - before, late = local - after;
      if (early < change) { consider(early); if (cron.everyHour && late >= change) consider(late); } else consider(late >= change ? late : early);
    }
  }
  return best;
}
