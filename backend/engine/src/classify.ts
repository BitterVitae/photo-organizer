import type { AnalysisPhoto, EventDraft, PhotoClassifier } from '@photo-organizer/api';
import type { Events, PhotoRow } from '@photo-organizer/store';
import { ruleClassifier } from './analyze.ts';

/** 장소 이름은 자세한 것부터 쓴다. */
const PLACES = ['poi', 'area', 'county'], SCENES = ['scene', 'activity', 'venue', 'document'];

function toPhoto({ labels, ...p }: PhotoRow): AnalysisPhoto {
  const of = (kind: string) => labels.filter((l) => l.kind === kind).map((l) => l.value);
  return { ...p, country: of('country')[0] ?? null, province: of('province')[0] ?? null, places: PLACES.flatMap(of), labels: SCENES.flatMap(of) };
}

/** 전략을 바꿔 끼워도 사진이 빠지거나 겹치지 않게, 저장하기 전에 결과를 확인한다. */
function checked(photos: AnalysisPhoto[], drafts: EventDraft[]): EventDraft[] {
  const left = new Set(photos.map((p) => p.id));
  for (const { photoId } of drafts.flatMap((d) => d.photos)) if (!left.delete(photoId)) throw new Error('분류 전략이 같은 사진을 두 번 넣었거나 없는 사진을 넣었습니다.');
  if (left.size) throw new Error(`분류 전략이 사진 ${left.size}장을 빠뜨렸습니다.`);
  return drafts;
}

/** 사진 앱이 이미 만들어 둔 라벨과 위치만 쓴다. 사진은 밖으로 보내지 않는다. */
export function classify(events: Events, classifier: PhotoClassifier = ruleClassifier): { events: number; photos: number } {
  const photos = events.photos().map(toPhoto);
  return events.replaceCandidates(checked(photos, classifier.group(photos)), photos.map((p) => ({ photoId: p.id, theme: classifier.themeOf(p) })), classifier.version);
}
