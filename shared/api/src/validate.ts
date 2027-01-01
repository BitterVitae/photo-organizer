import { CONTENT_ALBUMS, LEARNED, MARK } from './contents.ts';
import { z } from 'zod';
import { plainName, MAC_SETTINGS, type MacSetting, type Language, LANGUAGES, LIMITS, SCHEDULE, THEMES, type Theme } from '@photo-organizer/foundation';
import type { CommandName, Commands } from './commands.ts';
import { SYSTEM_TIMEZONE } from './cron.ts';
import { CUSTOM_STRATEGY, GROUPING_RULE, LAYOUT_RULE, NAME, NAMES } from './custom.ts';
import { JOBS, MISFIRES, OVERLAPS, PROFILES } from './schedule.ts';

export const PHOTO_ID = /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/;
const eventId = z.uuid(), photoIds = z.array(z.string().regex(PHOTO_ID)).min(1).max(LIMITS.selection);
const none = z.strictObject({});
const plan = z.strictObject({ planId: z.int().positive() });
const keys = <T extends object>(table: T) => z.enum(Object.keys(table) as [keyof T & string, ...(keyof T & string)[]]);
const timezone = z.string().refine((zone) => { try { return zone === SYSTEM_TIMEZONE || Boolean(new Intl.DateTimeFormat('en', { timeZone: zone })); } catch { return false; } });
/** 식이 맞는지는 저장할 때 읽어 보고 어디가 틀렸는지 알려 준다. */
const rule = z.strictObject({ job: keys(JOBS), cron: z.string().min(1).max(SCHEDULE.cronLength), timezone, on: z.boolean(), overlap: keys(OVERLAPS), misfire: keys(MISFIRES) });

export const PARSERS: { [N in CommandName]: z.ZodType<Commands[N]['args']> } = {
  checkSetup: none, openMacSetting: z.strictObject({ setting: z.enum(Object.keys(MAC_SETTINGS) as [MacSetting, ...MacSetting[]]) }),
  getOverview: none, listAlbums: none, listPlans: none, getJob: none, collect: none, analyze: none, exportAlbums: none, syncNew: none, getQuickSync: none, listSchedules: none, listRuns: none, getScheduler: none, getStrategies: none, getLanguage: none, getClassification: none,
  listPhotos: z.strictObject({ album: z.string().min(1).optional(), eventId: eventId.optional(),
    theme: z.enum(Object.keys(THEMES) as [Theme, ...Theme[]]).optional(), unassigned: z.literal(true).optional(), offset: z.int().nonnegative() }),
  listEvents: z.strictObject({ category: z.string().min(1).optional() }),
  setEventStatus: z.strictObject({ eventIds: z.array(eventId).min(1).max(LIMITS.selection), status: z.enum(['candidate', 'confirmed', 'held']) }),
  editEvent: z.strictObject({ eventId, title: z.string().trim().min(1).max(LIMITS.eventTitle).optional(), category: z.string().min(1).optional() }),
  mergeEvents: z.strictObject({ eventIds: z.array(eventId).min(2).max(LIMITS.selection) }),
  splitEvent: z.strictObject({ eventId, photoIds }),
  movePhotos: z.strictObject({ photoIds, eventId: eventId.nullable() }),
  setQuickSync: z.strictObject({ on: z.boolean() }),
  saveSchedule: z.strictObject({ scheduleId: z.int().positive().optional(), rule }),
  setScheduleOn: z.strictObject({ scheduleId: z.int().positive(), on: z.boolean() }),
  deleteSchedule: z.strictObject({ scheduleId: z.int().positive() }),
  runSchedule: z.strictObject({ scheduleId: z.int().positive() }),
  addProfile: z.strictObject({ profile: keys(PROFILES) }),
  setScheduler: z.strictObject({ paused: z.boolean().optional(), heavyOnBattery: z.boolean().optional() }),
  setStrategies: z.strictObject({ classifier: z.string().min(1), layout: z.string().min(1), regroup: z.boolean().optional() }),
  addStrategy: z.strictObject({ strategy: CUSTOM_STRATEGY }), deleteStrategy: z.strictObject({ id: z.uuid() }), previewLayout: z.strictObject({ rule: LAYOUT_RULE }), previewGrouping: z.strictObject({ rule: GROUPING_RULE }), getConditionHints: none,
  setLanguage: z.strictObject({ to: z.enum(['system', ...Object.keys(LANGUAGES) as Language[]]) }),
  getContents: none,
  setContents: z.strictObject({ albums: CONTENT_ALBUMS, labels: LEARNED }),
  markContent: MARK,
  getNames: none,
  setNames: z.strictObject({ names: NAMES, inAlbums: z.boolean() }),
  addCategory: z.strictObject({ name: NAME.refine((x) => plainName(x) !== '') }),
  deleteCategory: z.strictObject({ code: z.string().min(1) }),
  createPlan: z.strictObject({ limit: z.int().positive().optional() }),
  requestApproval: plan, resumePlan: plan, cancelPlan: plan,
};
