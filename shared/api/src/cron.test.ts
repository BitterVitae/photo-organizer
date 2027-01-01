import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextCron, parseCron } from './cron.ts';
import { cronOf, describeCron, INTERVALS, JOB_NAMES, nextRuns, PRESETS, PROFILES, scheduleWarnings, simpleOf, DEFAULT_SCHEDULE } from './schedule.ts';

const SEOUL = 'Asia/Seoul';
/** 2027-01-01 은 금요일이다. */
const next = (cron: string, from = '2027-01-01T00:00:00+09:00', zone = SEOUL) => nextCron(parseCron(cron), zone, new Date(from)).toISOString();
const utc = (local: string, offset = '+09:00') => new Date(`${local}${offset}`).toISOString();

test('스펙의 빠른 참조표대로 다음 시각을 센다', () => {
  for (const [cron, at] of [
    ['0 * * * * *', '2027-01-01T00:01:00'], ['0 */5 * * * *', '2027-01-01T00:05:00'], ['*/30 * * * * *', '2027-01-01T00:00:30'], ['0 0 * * * *', '2027-01-01T01:00:00'],
    ['0 0 */2 * * *', '2027-01-01T02:00:00'], ['0 30 2 * * *', '2027-01-01T02:30:00'], ['0 0 3 * * SUN', '2027-01-03T03:00:00'], ['0 0 7 * * MON', '2027-01-04T07:00:00'],
    ['0 0 4 1 * *', '2027-01-01T04:00:00'], ['0 0 4 L * *', '2027-01-31T04:00:00'], ['0 0 9 15W * *', '2027-01-15T09:00:00'], ['0 0 9 ? * MON#2', '2027-01-11T09:00:00'],
    ['0 0 9 1 JAN *', '2027-01-01T09:00:00'], ['0 30 3 ? * SUN#1', '2027-01-03T03:30:00'], ['0 0 1 * * MON-FRI', '2027-01-01T01:00:00'], ['0 0 2 * * SAT,SUN', '2027-01-02T02:00:00'],
  ] as const) assert.equal(next(cron), utc(at), cron);
});
test('월말, 윤년, 가까운 평일, 마지막 요일의 경계를 지킨다', () => {
  for (const [cron, from, at] of [
    ['0 0 0 L 2 *', '2027-01-01T00:00:00', '2027-02-28T00:00:00'], ['0 0 0 L 2 *', '2028-01-01T00:00:00', '2028-02-29T00:00:00'], ['0 0 0 29 2 *', '2027-01-01T00:00:00', '2028-02-29T00:00:00'],
    ['0 0 0 31 * *', '2027-02-01T00:00:00', '2027-03-31T00:00:00'], ['0 0 0 L-2 * *', '2027-02-01T00:00:00', '2027-02-26T00:00:00'],
    ['0 0 0 1W * *', '2027-05-02T00:00:00', '2027-05-03T00:00:00'], ['0 0 0 31W * *', '2027-01-02T00:00:00', '2027-01-29T00:00:00'], ['0 0 0 LW * *', '2027-02-01T00:00:00', '2027-02-26T00:00:00'],
    ['0 0 0 ? * FRIL', '2027-01-02T00:00:00', '2027-01-29T00:00:00'], ['0 0 0 ? * 5L', '2027-01-02T00:00:00', '2027-01-29T00:00:00'], ['0 0 0 ? * MON#5', '2027-01-01T00:00:00', '2027-03-29T00:00:00'],
    ['0 0 0 13 * FRI', '2027-01-01T00:00:00', '2027-08-13T00:00:00'], ['0 0 0 * * 0', '2027-01-01T00:00:00', '2027-01-03T00:00:00'], ['0 0 0 * * 7', '2027-01-01T00:00:00', '2027-01-03T00:00:00'],
    ['0 0 0 * * FRI-SUN', '2027-01-03T00:00:00', '2027-01-08T00:00:00'], ['0 0 0 * * SUN-MON', '2027-01-03T00:00:00', '2027-01-04T00:00:00'], ['59 59 23 31 12 *', '2027-01-01T00:00:00', '2027-12-31T23:59:59'],
  ] as const) assert.equal(next(cron, `${from}+09:00`), utc(at), `${cron} ${from}`);
});
test('시간대를 따르고, 서머타임으로 사라지거나 겹친 시각도 하루 한 번 돈다', () => {
  const ny = 'America/New_York';
  assert.equal(next('0 0 9 * * *', '2027-01-01T00:00:00Z', ny), '2027-01-01T14:00:00.000Z');
  // 3월 14일 02:30 은 없다. 바로 뒤의 03:30 에 돈다.
  assert.equal(next('0 30 2 * * *', '2027-03-14T05:00:00Z', ny), '2027-03-14T07:30:00.000Z');
  assert.equal(next('0 30 2 * * *', '2027-03-14T07:30:00Z', ny), '2027-03-15T06:30:00.000Z');
  // 11월 7일 01:30 은 두 번 온다.
  assert.equal(next('0 30 1 * * *', '2027-11-07T04:00:00Z', ny), '2027-11-07T05:30:00.000Z');
  assert.equal(next('0 30 1 * * *', '2027-11-07T05:30:00Z', ny), '2027-11-08T06:30:00.000Z');
  assert.equal(next('0 30 * * * *', '2027-11-07T05:30:00Z', ny), '2027-11-07T06:30:00.000Z');
});
test('읽을 수 없는 식은 어디가 틀렸는지 알려 주고, 맞는 날이 없는 식은 거절한다', () => {
  for (const [cron, why] of [
    ['0 0 * * *', /6자리/], ['0 0 0 1 1 * 2027', /6자리/], ['', /6자리/], ['@daily', /6자리/], ['60 * * * * *', /^초/], ['0 60 * * * *', /^분/], ['0 0 24 * * *', /^시/], ['0 0 0 0 * *', /^날짜/], ['0 0 0 32 * *', /^날짜/],
    ['0 0 0 * 13 *', /^달/], ['0 0 0 * * 8', /^요일/], ['0 0 0 * * FOO', /^요일/], ['0 ? * * * *', /^분/], ['0 L * * * *', /^분/], ['0 0 0 MON * *', /^날짜/], ['0 0 0 * * L', /^요일/], ['0 0 0 * * MON#6', /^요일/],
    ['0 */0 * * * *', /^분/], ['0 10-5 * * * *', /^분/], ['0 1,,2 * * * *', /^분/], ['0 0 0 32W * *', /^날짜/], ['0 0 0 * * 15W', /^요일/], ['-1 * * * * *', /^초/],
  ] as const) assert.throws(() => parseCron(cron), (e: Error) => why.test(e.message), cron);
  assert.throws(() => next('0 0 0 30 2 *'), /맞는 날이 없습니다/);
});
test('프리셋과 묶음은 모두 읽을 수 있고 사람이 읽는 말이 있다', () => {
  for (const cron of [...JOB_NAMES.flatMap((j) => PRESETS[j]), ...Object.values(PROFILES).flatMap((p) => p.jobs.map(([, c]) => c)), ...INTERVALS.values()]) {
    assert.equal(nextRuns({ cron, timezone: SEOUL }, new Date()).length, 5);
    assert.notEqual(describeCron(cron), cron, cron);
  }
  assert.ok(!Object.values(PROFILES).some((p) => p.jobs.some(([job]) => (job as string) === 'sync')), '묶음은 승인이 필요한 일을 더하지 않는다');
  for (const [cron, text] of [['0 0 21 * * *', '매일 21:00'], ['0 0 1 * * MON-FRI', '평일 01:00'], ['0 5 9 ? * SAT,SUN', '주말 09:05'], ['0 0 21 * * 3,0', '매주 수·일 21:00'], ['0 */5 * * * *', '5분마다'], ['0 * * * * *', '1분마다'],
    ['0 0 */3 * * *', '3시간마다'], ['0 20 * * * *', '매시 20분'], ['0 0 4 1 * *', '매월 1일 04:00'], ['0 0 4 L * *', '매월 마지막 날 04:00'], ['0 30 3 ? * SUN#1', '매월 1번째 일요일 03:30'], ['0 */7 * * * *', '0 */7 * * * *'], ['0 0 1 1 JAN *', '0 0 1 1 JAN *']] as const) assert.equal(describeCron(cron), text);
});
test('요일과 간격으로 고른 것은 식으로 바꿨다가 그대로 되돌린다', () => {
  for (const s of [{ every: 'week', days: [1, 3, 0], time: '07:05' }, { every: 'week', days: [1, 2, 3, 4, 5, 6, 0], time: '21:00' }, ...[...INTERVALS.keys()].map((minutes) => ({ every: 'interval' as const, minutes }))] as const)
    assert.deepEqual(simpleOf(cronOf(s as never)), s);
  for (const cron of ['0 0 4 1 * *', '0 0 9 ? * MON#2', '0 0 1,2 * * *', 'x', '0 0 99 * * *']) assert.equal(simpleOf(cron), null, cron);
});
test('자주 도는 예약과 겹치는 무거운 예약, 묻지 않는 복사를 경고한다', () => {
  const warn = (job: 'collect' | 'sync' | 'copy', cron: string, others: (typeof DEFAULT_SCHEDULE)[] = []) => { const rule = { ...DEFAULT_SCHEDULE, job, cron }; return scheduleWarnings(rule, nextRuns(rule, new Date()), others).length; };
  assert.deepEqual([warn('collect', '0 */5 * * * *'), warn('collect', '* * * * * *'), warn('copy', '0 */15 * * * *'), warn('sync', '0 0 4 * * *')], [0, 1, 1, 1]);
  assert.equal(warn('copy', '0 0 4 * * *', [{ ...DEFAULT_SCHEDULE, job: 'sync', cron: '0 0 4 * * *' }]), 1);
});
