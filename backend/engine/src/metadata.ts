import { LIMITS, t } from '@photo-organizer/foundation';
import type { Store } from '@photo-organizer/store';
import { resolveCaptureDate } from '@photo-organizer/library';
import { readExif } from '@photo-organizer/library';
import { sha256 } from '@photo-organizer/library';

export type MetadataResult = { done: number; failed: number };

/** 묶음마다 저장하므로 중간에 꺼도 다음 실행이 남은 것부터 이어서 한다. */
export async function extractMetadata(store: Store, onProgress?: (r: MetadataResult) => void): Promise<MetadataResult> {
  const result = { done: 0, failed: 0 };
  for (;;) {
    const batch = store.pending(LIMITS.exifBatch);
    if (batch.length === 0) return result;
    const exif = await readExif(batch.map((p) => p.path));
    const hashes = new Map<string, string | Error>();
    const queue = [...batch];
    await Promise.all(Array.from({ length: LIMITS.hashConcurrency }, async () => {
      for (let p = queue.pop(); p; p = queue.pop()) hashes.set(p.id, await sha256(p.path).catch((e: Error) => e));
    }));
    store.transaction(() => {
      for (const p of batch) {
        const hash = hashes.get(p.id), tags = exif.get(p.path);
        if (typeof hash !== 'string') { store.saveError(p.id, hash?.message ?? t`해시 계산 실패`, null); result.failed++; }
        else if (!tags) { store.saveError(p.id, t`EXIF 를 읽을 수 없음`, hash); result.failed++; }
        else { store.saveMetadata(p.id, hash, tags.altitude, resolveCaptureDate(p.libraryMs, p.tzSeconds, tags)); result.done++; }
      }
    });
    onProgress?.(result);
  }
}
