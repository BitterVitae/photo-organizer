import type { Theme } from '@photo-organizer/foundation';
import type { ScheduleInfo, ScheduleRule } from './schedule.ts';
import type { AlbumInfo, Classification, EventInfo, EventStatus, JobState, Overview, PhotoPage, PlanSummary, QuickSync, Reply } from './types.ts';

type PlanRef = { planId: number };
/** 하나만 고른다. 아무것도 없으면 전체 */
export type PhotoFilter = { album?: string | undefined; eventId?: string | undefined; theme?: Theme | undefined; unassigned?: true | undefined };

/** 화면이 부를 수 있는 명령 전부. IPC(Electron)와 HTTP(웹)가 이 표를 같이 쓴다. */
export type Commands = {
  getOverview: { args: Record<string, never>; result: Overview };
  listAlbums: { args: Record<string, never>; result: AlbumInfo[] };
  listPhotos: { args: PhotoFilter & { offset: number }; result: PhotoPage };
  listPlans: { args: Record<string, never>; result: PlanSummary[] };
  getJob: { args: Record<string, never>; result: JobState };
  collect: { args: Record<string, never>; result: null };
  /** 사건으로 다시 묶는다. 사용자가 확정하거나 고친 사건은 그대로 둔다. */
  analyze: { args: Record<string, never>; result: null };
  getClassification: { args: Record<string, never>; result: Classification };
  listEvents: { args: { category?: string | undefined }; result: EventInfo[] };
  /** 확정해도 파일은 바뀌지 않는다. 폴더에는 다음 동기화 계획을 승인할 때 반영된다. */
  setEventStatus: { args: { eventIds: string[]; status: EventStatus }; result: null };
  editEvent: { args: { eventId: string; title?: string | undefined; category?: string | undefined }; result: null };
  mergeEvents: { args: { eventIds: string[] }; result: { eventId: string } };
  splitEvent: { args: { eventId: string; photoIds: string[] }; result: { eventId: string } };
  /** eventId 가 null 이면 사건에서 뺀다. */
  movePhotos: { args: { photoIds: string[]; eventId: string | null }; result: null };
  /** 확정한 사건을 사진 앱 앨범으로 더한다. Mac 확인 창에서 승인해야 실행된다. */
  exportAlbums: { args: Record<string, never>; result: null };
  /** 새 사진을 읽고 분류해 사진 앱 앨범과 관리 폴더까지 맞춘다. 앨범과 폴더는 각각 Mac 확인 창에서 승인해야 실행된다(quickSync 를 켠 Mac 앱은 더하기만 할 때 생략). */
  syncNew: { args: Record<string, never>; result: null };
  getQuickSync: { args: Record<string, never>; result: QuickSync };
  /** 켤 때는 Mac 확인 창에서 승인해야 한다. 끄는 것은 작업 중에도 바로 된다. */
  setQuickSync: { args: { on: boolean }; result: null };
  /** 예약은 어디서나 고칠 수 있지만 실행은 켜져 있는 Mac 앱만 한다. */
  listSchedules: { args: Record<string, never>; result: ScheduleInfo[] };
  /** scheduleId 가 없으면 새로 만든다. */
  saveSchedule: { args: { scheduleId?: number | undefined; rule: ScheduleRule }; result: null };
  setScheduleOn: { args: { scheduleId: number; on: boolean }; result: null };
  deleteSchedule: { args: { scheduleId: number }; result: null };
  addCategory: { args: { name: string }; result: { code: string } };
  /** 계획만 만든다. 받을 것이 없으면 null */
  createPlan: { args: { limit?: number | undefined }; result: PlanSummary | null };
  /** Mac 확인 창을 띄운다. 사용자가 그 창에서 승인해야만 실행된다. */
  requestApproval: { args: PlanRef; result: null };
  resumePlan: { args: PlanRef; result: null };
  cancelPlan: { args: PlanRef; result: null };
};
export type CommandName = keyof Commands;

const NAMES: Record<CommandName, true> = {
  getOverview: true, listAlbums: true, listPhotos: true, listPlans: true, getJob: true,
  analyze: true, getClassification: true, listEvents: true, setEventStatus: true, editEvent: true, mergeEvents: true, splitEvent: true, movePhotos: true, addCategory: true, exportAlbums: true, syncNew: true, getQuickSync: true, setQuickSync: true,
  listSchedules: true, saveSchedule: true, setScheduleOn: true, deleteSchedule: true,
  collect: true, createPlan: true, requestApproval: true, resumePlan: true, cancelPlan: true,
};
export const isCommandName = (name: unknown): name is CommandName => typeof name === 'string' && Object.hasOwn(NAMES, name);

/** 화면이 쓰는 전송. 웹은 HTTP, Electron 은 IPC 로 구현한다. */
export interface PhotoClient {
  call<N extends CommandName>(name: N, args: Commands[N]['args']): Promise<Reply<Commands[N]['result']>>;
  thumbnail(photoId: string): Promise<Uint8Array<ArrayBuffer> | null>;
}
