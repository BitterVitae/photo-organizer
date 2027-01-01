import type { Events, PhotoRow } from '@photo-organizer/store';
import { analyze, themeOf, type AnalysisPhoto } from './analyze.ts';

/** 장소 이름은 자세한 것부터 쓴다. */
const PLACES = ['poi', 'area', 'county'], SCENES = ['scene', 'activity', 'venue', 'document'];

function toPhoto({ labels, ...p }: PhotoRow): AnalysisPhoto {
  const of = (kind: string) => labels.filter((l) => l.kind === kind).map((l) => l.value);
  return { ...p, country: of('country')[0] ?? null, province: of('province')[0] ?? null, places: PLACES.flatMap(of), labels: SCENES.flatMap(of) };
}

/** 사진 앱이 이미 만들어 둔 라벨과 위치만 쓴다. 사진은 밖으로 보내지 않는다. */
export function classify(events: Events): { events: number; photos: number } {
  const photos = events.photos().map(toPhoto);
  return events.replaceCandidates(analyze(photos), photos.map((p) => ({ photoId: p.id, theme: themeOf(p) })));
}
