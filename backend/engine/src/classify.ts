import { CONTENTS, CUSTOM, dayMinOf, t } from '@photo-organizer/foundation';
import type { AnalysisPhoto, ConditionHints, ContentInfo, EventDraft, GroupingPreview, GroupingRule, PhotoClassifier } from '@photo-organizer/api';
import { readContentAlbums, readLearned, readMarks, saveContents, type Events, type PhotoRow } from '@photo-organizer/store';
import { ruleClassifier } from './analyze.ts';
import { contentsOf, suggestLabels, type Seen } from './contents.ts';
import { groupCustom } from './groupings.ts';

/** 장소 이름은 자세한 것부터 쓴다. */
const PLACES = ['poi', 'area', 'county'], SCENES = ['scene', 'activity', 'venue', 'document'];

function toSeen({ labels, ...p }: PhotoRow): Seen {
  const of = (kind: string) => labels.filter((l) => l.kind === kind).map((l) => l.value);
  return { ...p, country: of('country')[0] ?? null, province: of('province')[0] ?? null, places: PLACES.flatMap(of), labels: SCENES.flatMap(of) };
}

const seen = (events: Events) => events.photos().map(toSeen);
function photosOf(events: Events): AnalysisPhoto[] {
  const photos = seen(events), contents = contentsOf(photos, readLearned(events.store), readMarks(events.store));
  return photos.map((p) => ({ ...p, contents: contents.get(p.id)! }));
}
/** 사진의 내용만 다시 정한다. 사건은 그대로다. 부르는 쪽에서 트랜잭션으로 묶는다. */
export const refreshContents = (events: Events): void => saveContents(events.store, new Map(photosOf(events).map((p) => [p.id, p.contents])));
export function readContents(events: Events): ContentInfo[] {
  const photos = seen(events), learned = readLearned(events.store), hints = suggestLabels(photos, learned, readMarks(events.store)), albums = readContentAlbums(events.store);
  const count = new Map(events.classification().themes.map((x) => [x.theme, x.photos]));
  return CONTENTS.map((theme) => ({ theme, photos: count.get(theme) ?? 0, album: albums.includes(theme), dayMin: dayMinOf(theme), ...hints.get(theme)!, learned: learned[theme] ?? { add: [], drop: [] } }));
}

/** 전략을 바꿔 끼워도 사진이 빠지거나 겹치지 않게, 저장하기 전에 결과를 확인한다. */
function checked(photos: AnalysisPhoto[], drafts: EventDraft[]): EventDraft[] {
  const left = new Set(photos.map((p) => p.id));
  for (const { photoId } of drafts.flatMap((d) => d.photos)) if (!left.delete(photoId)) throw new Error(t`분류 전략이 같은 사진을 두 번 넣었거나 없는 사진을 넣었습니다.`);
  if (left.size) throw new Error(t`분류 전략이 사진 ${left.size}장을 빠뜨렸습니다.`);
  return drafts;
}

/** 사진 앱이 이미 만들어 둔 라벨과 위치만 쓴다. 사진은 밖으로 보내지 않는다. */
export function classify(events: Events, classifier: PhotoClassifier = ruleClassifier, regroup: readonly string[] = []): { events: number; photos: number } {
  const photos = photosOf(events);
  return events.replaceCandidates(checked(photos, classifier.group(photos)), new Map(photos.map((p) => [p.id, p.contents])), classifier.version, regroup);
}

/** 저장하지 않고 묶어 본다. 사용자가 확정하거나 고친 사건은 실제로는 그대로 있으므로 그보다 많게 나올 수 있다. */
export function previewGrouping(events: Events, rule: GroupingRule): GroupingPreview {
  const r = groupCustom(rule, photosOf(events));
  return { events: r.events.length, steps: r.after };
}
/** 조건에 쓸 수 있는 이름. 조건이 보는 것과 같은 이름이다. */
export function conditionHints(events: Events): ConditionHints {
  const photos = seen(events), top = (lists: (string | null)[][]) => {
    const count = new Map<string, number>();
    for (const list of lists) for (const x of new Set(list)) if (x) count.set(x, (count.get(x) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, CUSTOM.hints).map(([x]) => x);
  };
  return { places: top(photos.map((p) => [p.country, p.province, ...p.places])), scenes: top(photos.map((p) => p.labels)) };
}
