import { z } from 'zod';
import { LIMITS, THEMES, type Theme } from '@photo-organizer/foundation';
import type { CommandName, Commands } from './commands.ts';

export const PHOTO_ID = /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/;
const eventId = z.uuid(), photoIds = z.array(z.string().regex(PHOTO_ID)).min(1).max(LIMITS.selection);
const none = z.strictObject({});
const plan = z.strictObject({ planId: z.int().positive() });

export const PARSERS: { [N in CommandName]: z.ZodType<Commands[N]['args']> } = {
  getOverview: none, listAlbums: none, listPlans: none, getJob: none, collect: none, analyze: none, exportAlbums: none, syncNew: none, getQuickSync: none, getClassification: none,
  listPhotos: z.strictObject({ album: z.string().min(1).optional(), eventId: eventId.optional(),
    theme: z.enum(Object.keys(THEMES) as [Theme, ...Theme[]]).optional(), unassigned: z.literal(true).optional(), offset: z.int().nonnegative() }),
  listEvents: z.strictObject({ category: z.string().min(1).optional() }),
  setEventStatus: z.strictObject({ eventIds: z.array(eventId).min(1).max(LIMITS.selection), status: z.enum(['candidate', 'confirmed', 'held']) }),
  editEvent: z.strictObject({ eventId, title: z.string().trim().min(1).max(LIMITS.eventTitle).optional(), category: z.string().min(1).optional() }),
  mergeEvents: z.strictObject({ eventIds: z.array(eventId).min(2).max(LIMITS.selection) }),
  splitEvent: z.strictObject({ eventId, photoIds }),
  movePhotos: z.strictObject({ photoIds, eventId: eventId.nullable() }),
  setQuickSync: z.strictObject({ on: z.boolean() }),
  addCategory: z.strictObject({ name: z.string().trim().min(1).max(LIMITS.categoryName) }),
  createPlan: z.strictObject({ limit: z.int().positive().optional() }),
  requestApproval: plan, resumePlan: plan, cancelPlan: plan,
};
