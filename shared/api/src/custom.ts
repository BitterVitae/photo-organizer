import { categoryName, CUSTOM, GROUPING, LIMITS, locale, msg, t, THEMES, themeName, type CategoryCode, type Theme } from '@photo-organizer/foundation';
import { z } from 'zod';
import { weekdayName } from './schedule.ts';

// 화면의 CSP 가 코드 생성을 막으므로 zod 가 시험해 보지 않게 한다.
z.config({ jitless: true });

/** 사용자가 화면에서 만드는 정리 방식. 코드가 아니라 고른 값만 저장한다(결정 0010). */
export const SPLITTABLE = ['TRAVEL_ABROAD', 'TRAVEL_DOMESTIC', 'HIKING', 'EXHIBITION', 'PERFORMANCE'] as const satisfies readonly CategoryCode[];
/** 연도 폴더 아래에 둘 수 있는 단계. 마지막 단계가 앨범이다. */
export const LAYOUT_PARTS = {
  category: msg('카테고리'), month: msg('월별'), eventDay: msg('사건 이름, 날짜마다'), event: msg('사건 이름, 사건마다 하나'), date: msg('촬영한 날짜'),
} as const;
export type LayoutPart = keyof typeof LAYOUT_PARTS;

/** 사용자가 정한 이름. 줄바꿈 같은 제어 문자는 폴더 이름과 확인 창을 어지럽힌다. */
export const NAME = z.string().trim().max(LIMITS.categoryName).regex(/^\P{Cc}*$/u);
export const NAMES = z.record(z.string().min(1), NAME);
/** 저장하는 모양. used 는 앨범에 쓴 적이 있는 이름과 그 주인이다. */
export const NAMING = z.strictObject({ names: NAMES, inAlbums: z.boolean(), used: z.record(z.string(), z.strictObject({ key: z.string(), name: z.string() })) });
export type SavedNaming = z.infer<typeof NAMING>;

const unique = (list: readonly string[]) => new Set(list).size === list.length;
/** 조건에서 고를 수 있는 카테고리. 위의 방법들이 나눈 결과다. */
export const FOUND_AS = [...SPLITTABLE, 'BUSINESS', 'OUTING', 'DAILY', 'CAPTURE', 'RECEIVED'] as const satisfies readonly CategoryCode[];
const text = z.string().trim().min(1).max(CUSTOM.text), not = z.boolean(), photos = z.int().min(2).max(CUSTOM.maxPhotos);
const numbers = (min: number, max: number) => z.array(z.int().min(min).max(max)).min(1).refine((l) => new Set(l).size === l.length);
/** 사진 한 장을 보는 조건. not 이면 맞지 않는 사진이다. */
export const CONDITION = z.discriminatedUnion('on', [
  /** 나라·지역·장소 이름에 이 말이 들어 있음 */ z.strictObject({ on: z.literal('place'), not, text }),
  /** 사진 앱이 알아본 장면 이름과 같음 */ z.strictObject({ on: z.literal('scene'), not, text }),
  z.strictObject({ on: z.literal('theme'), not, is: z.enum(Object.keys(THEMES) as [Theme, ...Theme[]]) }),
  z.strictObject({ on: z.literal('category'), not, is: z.enum(FOUND_AS) }),
  z.strictObject({ on: z.literal('dates'), not, from: z.iso.date(), to: z.iso.date() }).refine((c) => c.from <= c.to),
  z.strictObject({ on: z.literal('months'), not, in: numbers(1, 12) }),
  /** 0 이 일요일 */ z.strictObject({ on: z.literal('weekdays'), not, in: numbers(0, 6) }),
  /** from 시부터 to 시 전까지. to 가 작거나 같으면 자정을 넘긴다 */ z.strictObject({ on: z.literal('hours'), not, from: z.int().min(0).max(23), to: z.int().min(0).max(23) }),
]);
export type Condition = z.infer<typeof CONDITION>;
export const CONDITIONS: Record<Condition['on'], string> = {
  place: msg('장소 이름'), scene: msg('장면'), theme: msg('사진 내용'), category: msg('위의 방법으로 나눈 결과'), dates: msg('기간'), months: msg('달'), weekdays: msg('요일'), hours: msg('시각'),
};
/** 규칙에 맞은 사진을 사건으로 나누는 단위 */
export const SPANS = { visit: msg('이어진 날끼리 하나'), day: msg('날마다 하나'), month: msg('달마다 하나') } as const;
/** 괄호 하나. and 는 모두, or 는 하나라도 맞으면 된다. 괄호 안에 또 괄호를 둘 수 있고, not 이면 괄호 전체를 뒤집는다. */
export type When = { on: 'group'; not: boolean; join: 'and' | 'or'; items: (Condition | When)[] };
export const WHEN: z.ZodType<When> = z.lazy(() => z.strictObject({ on: z.literal('group'), not, join: z.enum(['and', 'or']), items: z.array(z.union([CONDITION, WHEN])).min(1) }));
/** 묶기의 단계. 사용자가 놓은 순서대로 모두 쓰고, 앞 단계의 결과를 다음 단계가 이어받는다. */
export const STEP = z.discriminatedUnion('use', [
  /** 고른 것만 사건으로 두고 나머지는 월별 일상에 모은다 */ z.strictObject({ use: z.literal('keep'), keep: z.array(z.enum(SPLITTABLE)).refine(unique) }),
  /** 이 날수 안에 다시 떠난 여행을 합친다 */ z.strictObject({ use: z.literal('join'), days: z.int().min(1).max(CUSTOM.maxJoinDays) }),
  /** 평일에만 다녀온 여행을 출장으로 본다 */ z.strictObject({ use: z.literal('work') }),
  /** 사는 지역이 아니면 찾아갈 때마다 나눈다 */ z.strictObject({ use: z.literal('region') }),
  /** 날짜가 바뀌거나(day) 이 시간 넘게 찍지 않으면(hours, 0 은 보지 않음) 나눈다 */ z.strictObject({ use: z.literal('split'), day: z.boolean(), hours: z.int().min(0).max(CUSTOM.maxSessionHours) }).refine((x) => x.day || x.hours > 0),
  /** 평소 날도 하루에 이만큼 찍었으면 나들이로 뗀다 */ z.strictObject({ use: z.literal('busy'), photos }),
  /** 조건에 맞는 사진을 새 사건으로 뺀다. 뺀 사진은 다음 단계가 건드리지 않는다 */ z.strictObject({
    use: z.literal('rule'), title: z.string().trim().min(1).max(LIMITS.eventTitle), /** DB 에 있는 카테고리 */ category: z.string().min(1), span: z.enum(Object.keys(SPANS) as [keyof typeof SPANS, ...(keyof typeof SPANS)[]]),
    /** 맞는 사진이 그날 이만큼 있을 때만. 1 이면 언제나 */ perDay: z.int().min(1).max(CUSTOM.maxPhotos), when: WHEN }),
]);
export type Step = z.infer<typeof STEP>;
export type RuleStep = Extract<Step, { use: 'rule' }>;
export const STEPS: Record<Step['use'], string> = {
  rule: msg('내 규칙'), keep: msg('고른 것만 사건으로'), join: msg('이어진 여행 합치기'), work: msg('평일 여행을 출장으로'), region: msg('지역마다 나누기'), split: msg('날짜나 간격으로 나누기'), busy: msg('많이 찍은 날을 나들이로'),
};
export const GROUPING_RULE = z.strictObject({ steps: z.array(STEP) });
/** 단계마다, 그 단계까지 마친 뒤의 사건 수와 내 규칙에 맞은 사진 수(규칙이 아니면 null) */
export type GroupingPreview = { events: number; steps: { events: number; matched: number | null }[] };
/** 지금 사진에 있는 이름. 많은 것부터 */
export type ConditionHints = { places: string[]; scenes: string[] };
export const LAYOUT_RULE = z.strictObject({
  levels: z.array(z.enum(Object.keys(LAYOUT_PARTS) as [LayoutPart, ...LayoutPart[]])).min(1).refine(unique).refine((l) => !(l.includes('event') && l.includes('eventDay'))),
  /** 내용별 앨범에도 함께 넣는다 */ themes: z.boolean(),
});
export type GroupingRule = z.infer<typeof GROUPING_RULE>;
export type LayoutRule = z.infer<typeof LAYOUT_RULE>;
const name = z.string().trim().min(1).max(CUSTOM.name);
export const CUSTOM_STRATEGY = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('classifier'), name, rule: GROUPING_RULE }), z.strictObject({ kind: z.literal('layout'), name, rule: LAYOUT_RULE }),
]);
export type CustomStrategy = z.infer<typeof CUSTOM_STRATEGY>;

const hour = (n: number) => `${String(n).padStart(2, '0')}:00`;
export const monthName = (month: number): string => new Intl.DateTimeFormat(locale(), { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, month - 1, 1));
function describeCondition(c: Condition): string {
  switch (c.on) {
    case 'place': return t`장소에 '${c.text}'`;
    case 'scene': return t`장면이 '${c.text}'`;
    case 'theme': return themeName(c.is);
    case 'category': return t`결과가 ${categoryName(c.is)}`;
    case 'dates': return `${c.from} ~ ${c.to}`;
    case 'months': return c.in.map(monthName).join('·');
    case 'weekdays': return c.in.map(weekdayName).join('·');
    case 'hours': return `${hour(c.from)}~${hour(c.to)}`;
  }
}
/** 조건을 식으로 보여 준다. 섞인 그리고·또는의 순서를 외우지 않아도 되게 안쪽 묶음에는 언제나 괄호를 친다. */
export function describeWhen(w: When, outer = true): string {
  const inside = w.items.map((x) => x.on === 'group' ? describeWhen(x, false) : x.not ? t`${describeCondition(x)} 아님` : describeCondition(x)).join(w.join === 'and' ? t` 그리고 ` : t` 또는 `);
  return w.not ? t`(${inside}) 아님` : outer || w.items.length === 1 ? inside : `(${inside})`;
}
export function describeStep(s: Step): string {
  switch (s.use) {
    case 'keep': return s.keep.length ? t`사건으로 나눔: ${s.keep.map((k) => categoryName(k)).join(', ')}` : t`모두 월별로 모음`;
    case 'join': return t`${s.days}일 안에 다시 떠난 여행은 합침`;
    case 'split': return [...(s.day ? [t`날짜마다`] : []), ...(s.hours ? [t`${s.hours}시간 간격마다`] : [])].join(' · ');
    case 'busy': return t`하루 ${s.photos}장 이상이면 나들이`;
    case 'rule': return `${s.title}: ${describeWhen(s.when)}${s.perDay > 1 ? ` · ${t`하루 ${s.perDay}장부터`}` : ''}`;
    default: return t(STEPS[s.use]);
  }
}
/** 고른 값을 한 줄로 설명한다. */
export function describeCustom({ kind, rule }: CustomStrategy): string {
  if (kind === 'layout') return [t`연도`, ...rule.levels.map((l) => t(LAYOUT_PARTS[l]))].join(' › ');
  return rule.steps.length ? rule.steps.map((s, i) => `${i + 1}. ${describeStep(s)}`).join('\n') : t`활동까지 나누기 그대로`;
}

/** 새로 만들 때 처음 보이는 값. 단계가 없으면 `활동까지 나누기` 와 결과가 같다. */
export const NEW_GROUPING: GroupingRule = { steps: [] };
export const NEW_LAYOUT: LayoutRule = { levels: ['category', 'eventDay'], themes: true };
/** 단계와 조건을 더할 때 처음 채울 값 */
export const newWhen = (): When => ({ on: 'group', not: false, join: 'and', items: [newCondition('place')] });
export function newCondition(on: Condition['on'], today = new Date().toISOString().slice(0, 10)): Condition {
  switch (on) {
    case 'theme': return { on, not: false, is: 'FOOD' };
    case 'category': return { on, not: false, is: 'DAILY' };
    case 'dates': return { on, not: false, from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'months': return { on, not: false, in: [1] };
    case 'weekdays': return { on, not: false, in: [0, 6] };
    case 'hours': return { on, not: false, from: 18, to: 23 };
    default: return { on, not: false, text: '' };
  }
}
export function newStep(use: Step['use']): Step {
  switch (use) {
    case 'keep': return { use, keep: [...SPLITTABLE] };
    case 'join': return { use, days: GROUPING.joinGapDays };
    case 'split': return { use, day: true, hours: 0 };
    case 'busy': return { use, photos: GROUPING.busyPhotos };
    case 'rule': return { use, title: '', category: 'OUTING', span: 'visit', perDay: 1, when: newWhen() };
    default: return { use };
  }
}
/** 간격으로 나누기를 켰을 때 처음 채울 시간 */
export const SESSION_HOURS = GROUPING.sessionMs / 3_600_000;
