import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { LIBRARY, LIMITS, PATHS } from '@photo-organizer/foundation';

/** 크게 볼 JPEG. 브라우저가 못 여는 HEIC 도 되게 macOS 의 sips 로 줄여 임시 폴더에 만든 뒤 읽는다. 원본에는 쓰지 않는다. */
// 폴더 이름을 보관함 복사본과 같게 지어, 도중에 꺼져도 cleanSnapshots 가 치운다.
export async function readPreview(library: string, photoId: string, original: string | null): Promise<Uint8Array<ArrayBuffer> | null> {
  if (original) {
    const dir = await mkdtemp(join(tmpdir(), `${PATHS.snapshotPrefix}${process.pid}-`)), out = join(dir, 'preview.jpg');
    try {
      await promisify(execFile)('/usr/bin/sips', ['-s', 'format', 'jpeg', '-Z', String(LIMITS.previewPixels), original, '--out', out], { timeout: LIMITS.previewTimeoutMs });
      return new Uint8Array(await readFile(out));
    } catch { /* 읽을 수 없는 형식이면 사진 앱이 만든 미리보기를 쓴다. */ } finally { await rm(dir, { recursive: true, force: true }); }
  }
  return readDerivative(library, photoId, LIBRARY.thumbnails.toReversed());
}

/** photoId 는 부르는 쪽이 DB 에 있는 값인지 확인한 뒤 넘긴다. */
export async function readThumbnail(library: string, photoId: string): Promise<Uint8Array<ArrayBuffer> | null> {
  return readDerivative(library, photoId, LIBRARY.thumbnails);
}
async function readDerivative(library: string, photoId: string, kinds: readonly (readonly [string, string])[]): Promise<Uint8Array<ArrayBuffer> | null> {
  for (const [dir, suffix] of kinds) {
    const data = await readFile(join(library, dir, photoId[0]!, photoId + suffix)).catch(() => null);
    if (data) return new Uint8Array(data);
  }
  return null;
}
