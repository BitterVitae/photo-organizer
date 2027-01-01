import { SYNC, t } from '@photo-organizer/foundation';
import { runPhotosScript } from './photos-app.ts';

export type AlbumRequest = {
  /** 마지막이 앨범, 앞은 폴더 */
  path: string[];
  /** 전에 이 프로그램이 만든 앨범. 사용자가 이름을 바꾸거나 옮겨도 같은 앨범에 넣는다. */
  albumId: string | null;
  photoIds: string[];
};
/**
 * taken: 이 프로그램이 만들지 않은 같은 이름의 앨범이 있어 아무것도 하지 않았다.
 * missing: 사진 앱에서 찾지 못해 넣지 않은 사진. 하나도 못 찾으면 앨범도 만들지 않고 albumId 가 null 이다.
 */
export type AlbumResult = { taken: true } | { taken: false; albumId: string | null; missing: string[] };

/** 사진 앱에 앨범을 더한다. 사진이나 앨범을 지우고, 빼고, 이름을 바꾸는 기능은 두지 않는다. */
export interface AlbumWriter { add(request: AlbumRequest): Promise<AlbumResult>; }

// 사진을 먼저 모두 찾은 뒤에만 폴더와 앨범을 만든다.
// 사진 앱은 없는 앨범 id 에도 exists 를 참이라고 하므로, id 를 되물어 같은지 본다.
// 기록 없이 이름만 같은 앨범은, 넣으려는 사진과 내용이 똑같을 때만(기록 직전에 꺼진 경우) 이어서 쓴다.
const SCRIPT = `on run argv
  set known to item 1 of argv
  set depth to (item 2 of argv) as integer
  tell application "Photos"
    with timeout of ${SYNC.albumTimeoutSeconds} seconds
      set found to {}
      set foundIds to {}
      set missed to ""
      repeat with i from (depth + 3) to count of argv
        set pid to (item i of argv) & "/L0/001"
        try
          set end of found to media item id pid
          set end of foundIds to pid
        on error number n
          if n is not -1728 then error number n
          set missed to missed & linefeed & (item i of argv)
        end try
      end repeat
      if (count of found) is 0 then return "ok" & linefeed & missed

      set target to missing value
      if known is not "" then
        try
          if (id of album id known) is known then set target to album id known
        end try
      end if
      if target is missing value then
        set nm to item 3 of argv
        set same to count of (folders whose name is nm)
        if same > 1 then return "taken"
        if same is 0 then make new folder named nm
        set here to folder nm
        repeat with i from 4 to depth + 1
          set nm to item i of argv
          if not (exists folder nm of here) then make new folder named nm at here
          set here to folder nm of here
        end repeat
        set nm to item (depth + 2) of argv
        if exists album nm of here then
          set target to album nm of here
          set inside to id of media items of target
          if (count of inside) is not (count of foundIds) then return "taken"
          repeat with x in inside
            if foundIds does not contain (x as text) then return "taken"
          end repeat
        else
          set target to make new album named nm at here
        end if
      end if
      add found to target
      return "ok" & linefeed & (id of target) & missed
    end timeout
  end tell
end run`;

export class PhotosAppAlbums implements AlbumWriter {
  readonly #library: string;
  constructor(library: string) { this.#library = library; }
  async add({ path, albumId, photoIds }: AlbumRequest): Promise<AlbumResult> {
    const out = await runPhotosScript(this.#library, SCRIPT, [albumId ?? '', String(path.length), ...path, ...photoIds], t`사진 앱에 앨범을 만들지 못했습니다.`);
    const [state, id, ...missing] = out.split(/\r\n|\r|\n/);
    if (state === 'taken') return { taken: true };
    if (state !== 'ok') throw new Error(t`사진 앱의 응답을 알 수 없어 멈췄습니다.`);
    return id ? { taken: false, albumId: id, missing } : { taken: false, albumId: null, missing: photoIds };
  }
}
