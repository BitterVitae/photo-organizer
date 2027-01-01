import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DATE_CONFIDENCE, LIMITS } from '@photo-organizer/foundation';
import { resolveCaptureDate } from './capture-date.ts';
import { parseExifDate, toExifData } from './exif.ts';
import { localOffsets, type TimedPhoto } from './timezone.ts';
import { validCoordinates } from './photos-library.ts';

const exif = (takenLocal: string) => ({ takenLocal, source: 'exif_original' as const, altitude: null, zoned: true });

test('잘못된 EXIF 날짜는 버린다', () => {
  assert.equal(parseExifDate('2024:02:18 09:10:11+09:00'), '2024-02-18T09:10:11');
  for (const bad of ['0000:00:00 00:00:00', '2024:02:31 10:00:00', '', undefined, 5]) assert.equal(parseExifDate(bad), null);
});
test('EXIF 촬영 시각이 디지털화 시각보다 우선이다', () => {
  const r = toExifData({ 'EXIF:CreateDate': '2024:01:02 00:00:00', 'EXIF:DateTimeOriginal': '2024:01:01 00:00:00' });
  assert.deepEqual([r.takenLocal, r.source], ['2024-01-01T00:00:00', 'exif_original']);
});
test('날짜는 Mac 이 아니라 촬영지 시간대로 정한다', () => {
  // 마드리드(+1) 23:30 = 서울 다음 날 07:30
  const r = resolveCaptureDate(Date.parse('2023-11-05T22:30:00Z'), 3600);
  assert.equal(r.capturedDate, '2023-11-05');
  assert.equal(r.source, 'photos_library');
});
test('EXIF 와 보관함 시각이 맞으면 확신하고, 어긋나면 신뢰도를 낮춘다', () => {
  const ms = Date.parse('2024-01-01T00:00:00Z');
  assert.equal(resolveCaptureDate(ms, 32400, exif('2024-01-01T09:00:00')).confidence, DATE_CONFIDENCE.agreed);
  const far = new Date(Date.parse('2024-01-01T09:00:00Z') + LIMITS.dateConflictMs + 1000).toISOString().slice(0, 19);
  assert.equal(resolveCaptureDate(ms, 32400, exif(far)).confidence, DATE_CONFIDENCE.conflict);
});
test('날짜가 전혀 없으면 unknown 으로 둔다', () => {
  assert.deepEqual(resolveCaptureDate(null, null), { capturedAt: null, capturedLocal: null, capturedDate: null, source: 'unknown', confidence: DATE_CONFIDENCE.unknown });
});
test('위치 없음 표시값을 좌표로 쓰지 않는다', () => {
  assert.equal(validCoordinates(-180, -180), null);
  assert.equal(validCoordinates(0, 0), null);
  assert.deepEqual(validCoordinates(37.5, 127), [37.5, 127]);
});
test('시각에 시간대가 함께 적혔는지 알아본다', () => {
  const at = '2024:09:07 03:00:00', zoned = (tags: Record<string, unknown>) => toExifData(tags).zoned;
  assert.deepEqual([zoned({ 'EXIF:DateTimeOriginal': at, 'EXIF:OffsetTimeOriginal': '+09:00' }), zoned({ 'EXIF:DateTimeOriginal': at, 'EXIF:OffsetTime': '+09:00' }), zoned({ 'EXIF:DateTimeOriginal': at }), zoned({ 'QuickTime:CreationDate': `${at}+09:00` }), zoned({ 'QuickTime:CreationDate': at })], [true, true, false, true, false]);
});
test('근처에서 쓰지 않는 시간대는 같은 나라에서 쓰더라도 믿지 않고, 이동하는 날에는 멀리 있는 사진을 따르지 않는다', () => {
  const kst = 32400, at = (id: string, utc: string, lat: number | null, lon: number | null, country: string | null, more: Partial<TimedPhoto> = {}): TimedPhoto => ({ id, utcMs: Date.parse(utc), tzSeconds: kst, lat, lon, country, camera: '폰', own: true, ...more });
  const hours = (...list: TimedPhoto[]) => { const r = localOffsets(list); return list.map((p) => r.get(p.id)! / 3600); };
  assert.deepEqual(hours(at('bali', '2026-06-10T15:30:00Z', -8.7, 115.2, '인도네시아'), at('seattle', '2026-07-01T20:00:00Z', 47.6, -122.3, '미국'), at('calgary', '2026-07-02T20:00:00Z', 51.05, -114.07, '캐나다'), at('lhasa', '2026-07-03T20:00:00Z', 29.65, 91.1, '중국')), [8, -7, -6, 8]);
  assert.deepEqual(hours(at('home', '2026-06-30T21:00:00Z', 37.56, 126.98, '대한민국'), at('lounge', '2026-07-01T10:00:00Z', null, null, null), at('hawaii', '2026-07-01T21:30:00Z', 21.3, -157.85, '미국')), [9, 9, -10]);
  const madrid = at('madrid', '2026-09-06T18:00:00Z', 40.41, -3.7, '스페인'), got = { camera: null, own: false };
  assert.deepEqual(hours(madrid, at('received', '2026-09-06T19:00:00Z', null, null, null, got), at('later', '2026-09-20T19:00:00Z', null, null, null, got), at('sister', '2026-09-06T19:00:00Z', null, null, null, { camera: '안드로이드', own: false })), [2, 2, 9, 9]);
});
