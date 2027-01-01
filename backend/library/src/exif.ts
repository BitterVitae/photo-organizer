import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { exiftoolPath } from 'exiftool-vendored';
import { LIMITS } from '@photo-organizer/foundation';

const run = promisify(execFile);

export type ExifData = {
  /** 촬영지 현지 시각 `YYYY-MM-DDTHH:MM:SS` */
  takenLocal: string | null;
  source: 'exif_original' | 'exif_digitized' | 'video_metadata' | null;
  /** 시각에 시간대가 함께 적혀 있는지. 없으면 어느 나라 시각인지 알 수 없다. */
  zoned: boolean;
  altitude: number | null;
};

const TAGS = ['EXIF:DateTimeOriginal', 'EXIF:CreateDate', 'QuickTime:CreationDate', 'EXIF:OffsetTimeOriginal', 'EXIF:OffsetTimeDigitized', 'EXIF:OffsetTime', 'Composite:GPSAltitude'] as const;

export function parseExifDate(value: unknown): string | null {
  const m = typeof value === 'string' && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(value);
  if (!m) return null;
  const local = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const ms = Date.parse(local + 'Z');
  // 0000:00:00 이나 2월 31일 같은 값을 걸러 낸다.
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 19) !== local ? null : local;
}

export function toExifData(tags: Record<string, unknown>): ExifData {
  const candidates = [
    ['exif_original', tags['EXIF:DateTimeOriginal'], tags['EXIF:OffsetTimeOriginal'] ?? tags['EXIF:OffsetTime']],
    ['exif_digitized', tags['EXIF:CreateDate'], tags['EXIF:OffsetTimeDigitized'] ?? tags['EXIF:OffsetTime']],
    ['video_metadata', tags['QuickTime:CreationDate'], tags['QuickTime:CreationDate']],
  ] as const;
  const altitude = tags['Composite:GPSAltitude'];
  const base = { altitude: typeof altitude === 'number' ? altitude : null };
  for (const [source, raw, zone] of candidates) {
    const takenLocal = parseExifDate(raw);
    if (takenLocal) return { ...base, takenLocal, source, zoned: typeof zone === 'string' && /(Z|[+-]\d\d:?\d\d)$/.test(zone.trim()) };
  }
  return { ...base, takenLocal: null, source: null, zoned: false };
}

/** exiftool 은 읽기 옵션으로만 부른다. 읽지 못한 파일은 결과에 없다. */
export async function readExif(paths: string[]): Promise<Map<string, ExifData>> {
  if (paths.length === 0) return new Map();
  const args = ['-json', '-n', '-G0', '-charset', 'filename=utf8', ...TAGS.map((t) => `-${t}`), '--', ...paths];
  const stdout = await run(await exiftoolPath(), args, { maxBuffer: LIMITS.exifOutputBytes }).then(
    (r) => r.stdout,
    // 못 읽은 파일이 있으면 종료 코드는 1 이고, 읽은 결과만 stdout 에 있다. 모두 못 읽으면 비어 있다.
    (e: { code?: unknown; stdout?: string }) => { if (e.code === 1) return e.stdout || '[]'; throw e; },
  );
  const rows = JSON.parse(stdout) as Record<string, unknown>[];
  return new Map(rows.filter((r) => !('ExifTool:Error' in r)).map((r) => [String(r.SourceFile), toExifData(r)]));
}
