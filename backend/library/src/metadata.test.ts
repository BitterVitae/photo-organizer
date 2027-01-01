import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DATE_CONFIDENCE, LIMITS } from '@photo-organizer/foundation';
import { resolveCaptureDate } from './capture-date.ts';
import { parseExifDate, toExifData } from './exif.ts';
import { validCoordinates } from './photos-library.ts';

const exif = (takenLocal: string) => ({ takenLocal, source: 'exif_original' as const, altitude: null });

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
