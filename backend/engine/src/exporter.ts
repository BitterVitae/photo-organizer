import { SYNC, t } from '@photo-organizer/foundation';
import { runPhotosScript } from './photos-app.ts';

/** iCloud 에만 있는 원본을 받아 folder 에 저장한다. */
export interface OriginalExporter { export(photoId: string, folder: string): Promise<void>; }

const SCRIPT = `on run argv
  set target to (POSIX file (item 2 of argv)) as alias
  tell application "Photos"
    with timeout of ${SYNC.exportTimeoutSeconds} seconds
      export {media item id ((item 1 of argv) & "/L0/001")} to target with using originals
    end timeout
  end tell
end run`;

/** 사진 앱의 '원본 내보내기'를 쓴다. 보관함은 바뀌지 않는다. */
export class PhotosAppExporter implements OriginalExporter {
  readonly #library: string;
  constructor(library: string) { this.#library = library; }
  async export(photoId: string, folder: string): Promise<void> {
    await runPhotosScript(this.#library, SCRIPT, [photoId, folder], t`사진 앱에서 원본을 받지 못했습니다.`);
  }
}
