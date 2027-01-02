import type { Theme } from '@photo-organizer/foundation';
import type { CustomStrategy } from './custom.ts';

/** 분류 전략이 보는 사진. 사진 내용이 아니라 사진 앱이 만들어 둔 위치와 라벨만 준다. */
export type AnalysisPhoto = {
  id: string; /** 촬영지 현지 시각. 모르거나 믿을 수 없으면 null */ local: string | null;
  lat: number | null; lon: number | null; altitude: number | null; country: string | null; province: string | null;
  /** 장소 이름(poi·area·county·venue). 자세한 것부터 */ places: string[]; labels: string[];
  isScreenshot: boolean; sourceApp: string | null; /** 사진에 담긴 내용 전부. 하나도 모르면 OTHER 하나다 */ contents: readonly Theme[];
};
export type Assignment = { photoId: string; confidence: number; reason: string };
export type EventDraft = {
  title: string; /** 카테고리 코드. DB 에 있는 것이어야 한다 */ category: string; startDate: string | null; endDate: string | null; place: string | null;
  confidence: number; evidence: string[]; warnings: string[]; photos: Assignment[];
};

/** 분류 전략: 사진을 사건과 카테고리로 나눈다. 계산만 하고 파일·DB·네트워크를 쓰지 않는다. */
export interface PhotoClassifier {
  /** 결과에 남는 규칙 이름. 결과가 달라지게 고치면 바꾼다. */
  readonly version: string;
  /** 받은 사진을 빠짐없이 정확히 한 사건에 넣는다. */
  group(photos: AnalysisPhoto[]): EventDraft[];
}

/** 폴더 구성 전략이 보는 사진 한 장과 그 사진이 든 사건 */
export type AlbumItem = {
  category: { code: string; name: string }; title: string; startDate: string | null; endDate: string | null;
  /** 일상처럼 여러 일을 모은 사건이라 사건 이름으로 앨범을 만들지 않는다. */ collective: boolean;
  /** 촬영일(YYYY-MM-DD) */ photoDate: string | null; /** 함께 넣을 내용별 앨범. 그날 사진과 사용자가 고른 것을 보고 이미 추렸다 */ themes: readonly Theme[];
};

/** 폴더 구성 전략: 확정한 사진을 넣을 앨범을 정한다. */
export interface AlbumLayout {
  /**
   * 바깥 폴더부터 앨범 이름까지. 여러 앨범에 함께 넣을 수 있고, 둘 곳을 정할 수 없으면 빈 배열이다.
   * 사진 앱의 연도 폴더를 따라가므로 첫 이름은 네 자리 연도여야 한다. 폴더에 쓸 수 없는 글자는 부르는 쪽에서 바꾼다.
   */
  albumsFor(item: AlbumItem): string[][];
}

/** 화면에서 고른 전략의 이름표 */
export type StrategyChoice = { classifier: string; layout: string };
export type StrategyInfo = { id: string; name: string; note: string; /** 만들어질 앨범 경로의 예 */ examples: string[]; /** 사용자가 만든 것이면 고른 값 */ custom: CustomStrategy | null };
export type StrategyOptions = { current: StrategyChoice; /** 저장된 것을 읽을 수 없어 다시 골라야 한다 */ lost: boolean; /** 확정했지만 고치지 않아 다시 묶을 수 있는 사건 수 */ regroupable: number; /** 그 가운데 지금 방식이 나오기 전에 묶은 사건 수 */ outdated: number; /** 지금 방식의 버전. 규칙이 바뀌면 달라진다 */ version: string; classifiers: StrategyInfo[]; layouts: StrategyInfo[] };
export type Strategies = { classifier: PhotoClassifier; layout: AlbumLayout };
