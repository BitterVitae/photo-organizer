import type { AnalysisPhoto, ContentInfo, LabelHint, Learned, Mark } from '@photo-organizer/api';
import { ANALYSIS, CONTENT, CONTENTS, THEME_RULES, type Content, type Theme } from '@photo-organizer/foundation';

/** 내용을 정하기 전의 사진 */
export type Seen = Omit<AnalysisPhoto, 'contents'>;
const isOwn = (p: Seen) => p.local !== null && !p.isScreenshot && (!p.sourceApp || (ANALYSIS.ownApps as readonly string[]).includes(p.sourceApp));

/** 맞는 내용을 모두 고른다. 순서는 THEME_RULES 를 따른다. */
function matching(labels: readonly string[], learned: Learned): Theme[] {
  const found = THEME_RULES.filter(({ theme, min, labels: known }) => {
    const own = theme === 'OTHER' ? undefined : learned[theme];
    const left = labels.filter((l) => !own?.drop.includes(l)); // 더한 장면도 나중에 제외하면 쓰지 않는다.
    return left.some((l) => own?.add.includes(l)) || left.filter((l) => known.includes(l)).length >= min;
  });
  return [...new Set(found.map((r) => r.theme))];
}
/**
 * 사진마다 담긴 내용을 모두 정한다(결정 0012). 장면 이름으로 알 수 없는 사진은 바로 앞뒤에 찍은 사진이 같은 내용이면 그것을 따른다.
 * 사용자가 정한 예시가 가장 먼저다.
 */
export function contentsOf(photos: readonly Seen[], learned: Learned = {}, marks: readonly Mark[] = []): Map<string, Theme[]> {
  const found = new Map(photos.map((p) => [p.id, matching(p.labels, learned)]));
  // 아니라고 한 내용은 옆 사진의 근거로도 쓰지 않는다.
  for (const { photoId, theme, fits } of marks) if (!fits && found.has(photoId)) found.set(photoId, found.get(photoId)!.filter((x) => x !== theme));
  const result = new Map(found);
  const own = photos.filter(isOwn).map((p) => ({ id: p.id, ms: Date.parse(`${p.local}Z`) })).sort((a, b) => a.ms - b.ms || (a.id < b.id ? -1 : 1));
  const near = (from: number, step: 1 | -1) => {
    for (let i = from + step; own[i] && Math.abs(own[i]!.ms - own[from]!.ms) <= CONTENT.nearMinutes * 60_000; i += step) { const list = found.get(own[i]!.id)!; if (list.length) return list; }
    return [];
  };
  own.forEach(({ id }, i) => { if (!found.get(id)!.length) { const after = near(i, 1); result.set(id, near(i, -1).filter((x) => after.includes(x))); } });
  for (const { photoId, theme, fits } of marks) { const now = result.get(photoId); if (now) result.set(photoId, fits ? [...new Set([...now, theme])] : now.filter((x) => x !== theme)); }
  return new Map([...result].map(([id, list]) => [id, list.length ? list : ['OTHER']]));
}

/** 예시에 함께 나오고 다른 사진에는 드문 장면 이름을 찾는다. 고르는 것은 사용자다. */
export function suggestLabels(photos: readonly Seen[], learned: Learned, marks: readonly Mark[]): Map<Content, Pick<ContentInfo, 'yes' | 'no' | 'add' | 'drop'>> {
  const byId = new Map(photos.map((p) => [p.id, new Set(p.labels)])), total = new Map<string, number>();
  for (const labels of byId.values()) for (const l of labels) total.set(l, (total.get(l) ?? 0) + 1);
  return new Map(CONTENTS.map((theme) => {
    const of = (fits: boolean) => marks.filter((m) => m.theme === theme && m.fits === fits).flatMap((m) => byId.get(m.photoId) ?? []);
    const yes = of(true), no = of(false), count = (list: Set<string>[], l: string) => list.filter((x) => x.has(l)).length;
    const own = learned[theme], labelsOf = (max: number) => new Set([...THEME_RULES.filter((r) => r.theme === theme && r.min <= max).flatMap((r) => r.labels), ...(own?.add ?? [])].filter((l) => !own?.drop.includes(l)));
    // 여럿이 모여야 맞는 장면은 혼자서도 맞게 더할 수 있다.
    const used = labelsOf(Infinity), enough = labelsOf(1);
    const hints = (list: Set<string>[], fits: (l: string) => boolean): LabelHint[] => [...new Set(list.flatMap((x) => [...x]))].filter((l) => count(list, l) >= CONTENT.minExamples && fits(l))
      .map((label) => ({ label, photos: total.get(label)! })).sort((a, b) => count(list, b.label) - count(list, a.label) || a.photos - b.photos || (a.label < b.label ? -1 : 1)).slice(0, CONTENT.hints);
    const common = (l: string) => count(yes, l) / yes.length >= 0.5 && count(yes, l) / yes.length >= (total.get(l)! / photos.length) * CONTENT.lift;
    return [theme, { yes: yes.length, no: no.length, add: hints(yes, (l) => !enough.has(l) && count(no, l) === 0 && common(l)), drop: hints(no, (l) => used.has(l) && count(yes, l) === 0) }];
  }));
}
