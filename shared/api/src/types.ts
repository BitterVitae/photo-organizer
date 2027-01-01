import type { Language, Theme } from '@photo-organizer/foundation';

export type PlanStatus = 'proposed' | 'approved' | 'done' | 'cancelled';
/** 같은 이유로 실패한 것끼리 묶은 개수 */
export type FailureReason = { message: string; count: number };
export type PlanSummary = {
  planId: number; status: PlanStatus; createdAt: string; total: number;
  copyCount: number; exportCount: number; addCount: number; removeCount: number; bytes: number; done: number; failed: number;
  /** 많은 순서로 몇 개만 준다. */
  failures: FailureReason[];
};
export type StatusGroup = { name: string; rows: { label: string; count: number }[] };
export type Overview = { total: number; saved: number; cloudOnly: number; /** Mac 에 있는데 내용을 확인하지 못해 계획에서 빠지는 사진 */ unverified: number; lastCollectedAt: string | null; groups: StatusGroup[] };
export type AlbumInfo = { path: string; count: number; /** 든 사진이 달라지면 바뀌는 값 */ mark: number };
export type PhotoItem = {
  id: string; /** 사건 배정 이유. 배정 전이면 null */ reason: string | null; /** 담긴 내용 전부 */ themes: Theme[]; capturedLocal: string | null; place: string | null;
  isVideo: boolean; isScreenshot: boolean; cloudOnly: boolean; saved: boolean;
};
export type PhotoPage = { total: number; items: PhotoItem[] };
/** 확인 창 생략. available 은 Mac 앱에서만 참이고, 웹과 터미널은 on 이어도 늘 확인받는다. */
export type QuickSync = { available: boolean; on: boolean };
/** setting 이 system 이면 Mac 의 언어를 따른다. */
export type LanguageSetting = 'system' | Language;
export type LanguageState = { setting: LanguageSetting; language: Language };
export type JobState = {
  kind: 'idle' | 'collect' | 'analyze' | 'albums' | 'confirm' | 'sync' | 'maintain';
  done: number; total: number; failed: number;
  /** 끝난 작업 수. 화면이 보는 사이에 시작하고 끝난 작업도 알아차리게 한다. */
  finished: number;
  /** 마지막으로 끝난 작업의 결과. 성공이면 안내, 실패면 이유 */
  last: { ok: boolean; message: string } | null;
};
export type EventStatus = 'candidate' | 'confirmed' | 'held';
export type EventInfo = {
  eventId: string; title: string; category: string; categoryName: string; startDate: string | null; endDate: string | null;
  place: string | null; confidence: number; status: EventStatus; edited: boolean; count: number;
  evidence: string[]; warnings: string[]; /** 목록에 보여 줄 대표 사진 */ cover: string[];
};
export type CategoryInfo = { code: string; name: string; events: number; photos: number };
export type ThemeInfo = { theme: Theme; photos: number };
export type AlbumCount = { albums: number; photos: number };
export type Classification = { categories: CategoryInfo[]; themes: ThemeInfo[]; unassigned: number; /** 확정했지만 사진 앱에 아직 없는 앨범 */ newAlbums: AlbumCount; analyzedAt: string | null };
export type Reply<T> = { ok: true; value: T } | { ok: false; message: string };
/** 이름을 정할 수 있는 항목. base 는 기본 이름, name 은 정하지 않았으면 null */
export type NameItem = { key: string; theme: boolean; base: string; name: string | null; emoji: string | null };
export type NameOptions = { /** 저장된 이름을 읽을 수 없어 다시 저장해야 한다 */ lost: boolean; items: NameItem[]; /** 사진 앱 앨범과 폴더에도 쓴다 */ inAlbums: boolean };
