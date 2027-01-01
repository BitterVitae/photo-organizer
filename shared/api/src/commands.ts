import type { Content, MacSetting, Theme } from '@photo-organizer/foundation';
import type { ProfileName, RunInfo, ScheduleInfo, Scheduler, ScheduleRule } from './schedule.ts';
import type { ConditionHints, CustomStrategy, GroupingPreview, GroupingRule, LayoutRule } from './custom.ts';
import type { ContentInfo, Learned, Mark } from './contents.ts';
import type { StrategyChoice, StrategyOptions } from './strategy.ts';
import type { AlbumInfo, Classification, EventInfo, EventStatus, JobState, LanguageSetting, LanguageState, NameOptions, Overview, PhotoPage, PlanSummary, QuickSync, Reply, Setup } from './types.ts';

type PlanRef = { planId: number };
/** 하나만 고른다. 아무것도 없으면 전체 */
export type PhotoFilter = { album?: string | undefined; eventId?: string | undefined; theme?: Theme | undefined; unassigned?: true | undefined };

/** 화면이 부를 수 있는 명령 전부. IPC(Electron)와 HTTP(웹)가 이 표를 같이 쓴다. */
export type Commands = {
  /** 보관함을 읽을 수 있는지 본다. 처음이면 macOS 가 사진 접근 권한을 묻는다. 아무것도 바꾸지 않는다. */
  checkSetup: { args: Record<string, never>; result: Setup };
  /** 이 Mac 의 설정 화면을 연다. */
  openMacSetting: { args: { setting: MacSetting }; result: null };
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
  /** 시각과 상관없이 지금 한 번 돌린다. 부른 곳의 승인 규칙을 따르므로 웹에서는 늘 묻는다. */
  runSchedule: { args: { scheduleId: number }; result: null };
  /** 예약 묶음에서 아직 없는 것만 더한다. */
  addProfile: { args: { profile: ProfileName }; result: { added: number } };
  listRuns: { args: Record<string, never>; result: RunInfo[] };
  getScheduler: { args: Record<string, never>; result: Scheduler };
  setScheduler: { args: { paused?: boolean | undefined; heavyOnBattery?: boolean | undefined }; result: null };
  getStrategies: { args: Record<string, never>; result: StrategyOptions };
  /** 이미 만든 앨범이 있는데 구성을 바꾸면 새 앨범이 많이 생기므로 Mac 확인 창에서 승인해야 한다. */
  setStrategies: { args: StrategyChoice & { /** 확정한 사건도 다시 묶는다. 늘 확인 창에서 묻고 DB 를 백업한다 */ regroup?: boolean | undefined }; result: null };
  /** 직접 만든 정리 방식을 목록에 더한다. 고르기 전에는 아무것도 바뀌지 않는다. */
  addStrategy: { args: { strategy: CustomStrategy }; result: { id: string } };
  /** 직접 만든 것만, 쓰고 있지 않을 때만 지운다. */
  deleteStrategy: { args: { id: string }; result: null };
  /** 저장하기 전에 만들어질 앨범 경로의 예를 본다. */
  previewLayout: { args: { rule: LayoutRule }; result: string[] };
  /** 지금 사진을 이 규칙으로 묶어 본다. 아무것도 저장하지 않는다. */
  previewGrouping: { args: { rule: GroupingRule }; result: GroupingPreview };
  getConditionHints: { args: Record<string, never>; result: ConditionHints };
  getLanguage: { args: Record<string, never>; result: LanguageState };
  setLanguage: { args: { to: LanguageSetting }; result: null };
  getNames: { args: Record<string, never>; result: NameOptions };
  /** names 에 든 항목만 바꾼다. 빈 글자는 기본 이름으로 되돌린다. 이미 만든 앨범의 이름이 달라지면 새 앨범이 생기므로 Mac 확인 창에서 승인해야 한다. */
  setNames: { args: { names: Record<string, string>; inAlbums: boolean }; result: null };
  getContents: { args: Record<string, never>; result: ContentInfo[] };
  /** 내용별 앨범과 장면 이름을 정한다. 이미 만든 앨범이 있는데 앨범이 달라지면 Mac 확인 창에서 승인해야 한다. */
  setContents: { args: { albums: Content[]; labels: Learned }; result: null };
  /** 사진 한 장에 이 내용이 맞는지 정한다. 기준을 다듬는 예시로도 쓴다. 바뀐 내용을 돌려준다. */
  markContent: { args: Mark; result: Theme[] };
  /** 이모지가 있으면 DB 에는 글자만 두고 적은 그대로는 이름 꾸미기에 저장한다. 앨범에는 이름 꾸미기의 설정을 따라 쓴다. */
  addCategory: { args: { name: string }; result: { code: string } };
  /** 사용자가 더한 카테고리만, 쓰는 사건과 정리 방식이 없을 때 지운다. 앨범과 사진은 그대로다. */
  deleteCategory: { args: { code: string }; result: null };
  /** 계획만 만든다. 받을 것이 없으면 null */
  createPlan: { args: { limit?: number | undefined }; result: PlanSummary | null };
  /** Mac 확인 창을 띄운다. 사용자가 그 창에서 승인해야만 실행된다. */
  requestApproval: { args: PlanRef; result: null };
  resumePlan: { args: PlanRef; result: null };
  cancelPlan: { args: PlanRef; result: null };
};
export type CommandName = keyof Commands;

const NAMES: Record<CommandName, true> = {
  checkSetup: true, openMacSetting: true, getOverview: true, listAlbums: true, listPhotos: true, listPlans: true, getJob: true,
  analyze: true, getClassification: true, listEvents: true, setEventStatus: true, editEvent: true, mergeEvents: true, splitEvent: true, movePhotos: true, addCategory: true, deleteCategory: true, exportAlbums: true, syncNew: true, getQuickSync: true, setQuickSync: true,
  getStrategies: true, setStrategies: true, addStrategy: true, deleteStrategy: true, previewLayout: true, previewGrouping: true, getConditionHints: true, getLanguage: true, setLanguage: true, getNames: true, setNames: true, getContents: true, setContents: true, markContent: true,
  listSchedules: true, saveSchedule: true, setScheduleOn: true, deleteSchedule: true, runSchedule: true, addProfile: true, listRuns: true, getScheduler: true, setScheduler: true,
  collect: true, createPlan: true, requestApproval: true, resumePlan: true, cancelPlan: true,
};
export const isCommandName = (name: unknown): name is CommandName => typeof name === 'string' && Object.hasOwn(NAMES, name);

/** 화면이 쓰는 전송. 웹은 HTTP, Electron 은 IPC 로 구현한다. */
export interface PhotoClient {
  call<N extends CommandName>(name: N, args: Commands[N]['args']): Promise<Reply<Commands[N]['result']>>;
  thumbnail(photoId: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** 크게 볼 JPEG */
  preview(photoId: string): Promise<Uint8Array<ArrayBuffer> | null>;
}
