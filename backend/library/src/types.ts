import type { LABEL_CATEGORIES } from '@photo-organizer/foundation';

export type LabelKind = keyof typeof LABEL_CATEGORIES;
export type Label = { kind: LabelKind; value: string };

export type SourceAsset = {
  id: string;
  originalPath: string;
  originalName: string | null;
  originalLocal: boolean;
  isLive: boolean;
  /** 라이브 포토의 동영상. Mac 에 없으면 null */
  livePairPath: string | null;
  fileSize: number | null;
  /** 보관함이 기록한 원본 크기. iCloud 에만 있어도 안다. */
  originalSize: number | null;
  fileMtimeMs: number | null;
  mediaType: 'photo' | 'video';
  isScreenshot: boolean;
  /** 사진을 저장한 앱. 카메라 앱이면 null */
  sourceApp: string | null;
  capturedAtMs: number | null;
  tzOffsetSeconds: number | null;
  latitude: number | null;
  longitude: number | null;
  width: number | null;
  height: number | null;
  camera: string | null;
  labels: Label[];
};

export type AlbumEntry = { photoId: string; /** `2024/등산/…` 처럼 맨 위 폴더부터의 경로 */ albumPath: string };
/** albums 는 관리 폴더가 따라가는 연도 폴더 안의 앨범이다. null 이면 연도 폴더를 하나도 찾지 못한 것이다. '앨범이 비었다'와 구분한다. */
export type SourceLibrary = { assets: SourceAsset[]; albums: AlbumEntry[] | null; /** 연도 폴더 밖의 앨범. 화면에만 보이고 동기화하지 않는다 */ otherAlbums: AlbumEntry[]; /** 모든 앨범의 경로. 사진 앱에 놓인 순서이고 빈 앨범도 있다 */ albumPaths: string[]; /** 사진 앱에 지금 있는 모든 앨범의 id(연도 폴더 밖 포함) */ albumIds: string[]; /** 그 앨범들에 든 사진. `앨범id 사진id`(albumItemKey) */ albumItems: Set<string> };
export const albumItemKey = (albumId: string, photoId: string): string => `${albumId.split('/')[0]} ${photoId}`;

/** 사진을 읽어 오는 곳. 읽기만 하며 쓰기·삭제 메서드를 두지 않는다. */
export interface PhotoSource {
  read(): Promise<SourceLibrary>;
}
