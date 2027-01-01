import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LIBRARY } from '@photo-organizer/foundation';

/** photoId 는 부르는 쪽이 DB 에 있는 값인지 확인한 뒤 넘긴다. */
export async function readThumbnail(library: string, photoId: string): Promise<Uint8Array<ArrayBuffer> | null> {
  for (const [dir, suffix] of LIBRARY.thumbnails) {
    const data = await readFile(join(library, dir, photoId[0]!, photoId + suffix)).catch(() => null);
    if (data) return new Uint8Array(data);
  }
  return null;
}
