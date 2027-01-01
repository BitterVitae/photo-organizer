import { DATE_CONFIDENCE, LIMITS } from '@photo-organizer/foundation';
import type { ExifData } from './exif.ts';

export type DateSource = NonNullable<ExifData['source']> | 'photos_library' | 'unknown';
export type CaptureDate = {
  capturedAt: string | null; capturedLocal: string | null; capturedDate: string | null;
  source: DateSource; confidence: number;
};

/** EXIF → 동영상 메타데이터 → 사진 보관함 순. 파일 생성·수정 시각은 쓰지 않는다. */
export function resolveCaptureDate(libraryMs: number | null, tzSeconds: number | null, exif?: ExifData): CaptureDate {
  const tzMs = (tzSeconds ?? 0) * 1000;
  const libraryLocal = libraryMs === null ? null : new Date(libraryMs + tzMs).toISOString().slice(0, 19);
  if (exif?.takenLocal && exif.source) {
    const gap = libraryLocal ? Math.abs(Date.parse(exif.takenLocal + 'Z') - Date.parse(libraryLocal + 'Z')) : 0;
    const confidence = gap > LIMITS.dateConflictMs ? DATE_CONFIDENCE.conflict
      : exif.source === 'video_metadata' ? DATE_CONFIDENCE.video : DATE_CONFIDENCE.agreed;
    return build(exif.takenLocal, tzSeconds, exif.source, confidence);
  }
  if (libraryLocal) return build(libraryLocal, tzSeconds ?? 0, 'photos_library', DATE_CONFIDENCE.libraryOnly);
  return { capturedAt: null, capturedLocal: null, capturedDate: null, source: 'unknown', confidence: DATE_CONFIDENCE.unknown };
}

function build(local: string, tz: number | null, source: DateSource, confidence: number): CaptureDate {
  const capturedAt = tz === null ? null : new Date(Date.parse(local + 'Z') - tz * 1000).toISOString();
  return { capturedAt, capturedLocal: local, capturedDate: local.slice(0, 10), source, confidence };
}
