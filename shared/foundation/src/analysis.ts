import { DATE_CONFIDENCE } from './defaults.ts';
import { msg } from './i18n.ts';

/** 사건 분석의 기준값·분류·라벨 묶음. 바꾸면 version 을 올려 어떤 기준으로 나온 결과인지 남긴다. */
export const ANALYSIS = {
  version: 'rules-7',
  /** 자정을 넘긴 활동을 같은 날로 보려고 하루의 시작을 늦춘다. */
  dayStartHour: 4,
  /** 날짜 신뢰도가 이 값 이하면 날짜를 모르는 것으로 본다(DATE_CONFIDENCE.conflict). */
  minDateConfidence: DATE_CONFIDENCE.conflict,
  splitKm: 10, awayKm: 50, tripLinkKm: 100, hikeLinkKm: 30, placeKm: 1,
  tripGapDays: 2, abroadGapDays: 3,
  /** 위치 없는 사진은 이 시간 안의 위치 있는 사진을 따른다. */
  inferHours: 3, inferAbroadHours: 12,
  /** 앞뒤 사진 모두와 이보다 빠르게 이동해야 하면 GPS 오류로 본다. */
  maxSpeedKmh: 1000, suspectKm: 50,
  homeCellDegrees: 0.05,
  clusterGapMinutes: 90,
  climbRangeMeters: 250, climbTopMeters: 500, climbStartMeters: 150, climbMinPhotos: 3,
  timeGapHours: 3,
  /** 사건으로 떼어 낼 최소 장수, 구간 안에서 차지해야 할 비율, 앞뒤로 함께 묶을 시간(분) */
  activity: {
    HIKING: { min: 5, share: 0.3, marginMinutes: 60 },
    EXHIBITION: { min: 3, share: 0.5, marginMinutes: 10 },
    PERFORMANCE: { min: 3, share: 0.5, marginMinutes: 10 },
  },
  /** 그날의 주된 활동 판정. dominantShare 이상이면 그날의 나머지도 따르고, weakShare 보다 적으면 사건으로 보지 않는다. */
  day: { dominantShare: 0.5, weakShare: 0.3, minPhotos: 5, joinHours: 3 },
  /**
   * 출발·도착 지점 예외: 타지 일정(여행·출장 등)의 시작 전·끝난 뒤 이 시간 안에 찍은 사진은 그 일정이다. nearKm·stayHours 는 거기서 함께 찍은 사진의 범위.
   * 공항은 시차와 긴 비행 때문에 길다. 역·터미널은 평소에도 지나는 곳이라 짧고 좁게 본다.
   */
  hubs: {
    airport: { beforeHours: 24, afterHours: 36, nearKm: 1.5, stayHours: 2 },
    ground: { beforeHours: 6, afterHours: 6, nearKm: 0.5, stayHours: 1 },
  },
  /** 당일치기 국내여행으로 볼 최소 장수. 이보다 적으면 일상이다. 위치 있는 사진이 dayTripSure 장은 되어야 볼일이 아니라 여행이 분명하다고 보고 확인을 요구하지 않는다. */
  dayTripMin: 4, dayTripSure: 10,
  /** 여행에서 등산 말고 다른 사진이 이보다 적으면 등산 하나로 본다. */
  tripOtherShare: 0.3,
  /** 이 나라 사진이 있으면 이 묶음이 국내다. 없으면 가장 여러 날 사진을 찍은 나라가 국내다. */
  domestic: ['대한민국', '북한', 'South Korea', 'North Korea'],
  /** 기본 카메라가 아니어도 직접 찍은 것으로 보는 앱 */
  ownApps: ['com.cream.world.qcamera', 'gov.uljugun.yeongnam-alps'],
  /** 일행이 사진을 보내 주는 앱 */
  messengerApps: ['com.iwilab.KakaoTalk', 'com.apple.MobileSMS'],
  weights: { time: 20, gps: 25, day: 20, image: 20, link: 15 },
  assign: { located: 0.95, inferred: 0.8, ambiguous: 0.6, unlocated: 0.5 },
  /** 시작·끝이나 여행 여부가 불확실하면 자동 확정 후보가 되지 못하게 막는 상한 */
  uncertainCap: 0.85,
} as const;

/** 신뢰도 구간(명세 8.2) */
export const CONFIDENCE_BANDS = [
  { min: 0.9, label: msg('자동 분류 후보') }, { min: 0.7, label: msg('승인 필요') }, { min: 0.5, label: msg('직접 확인 필요') }, { min: 0, label: msg('미분류') },
] as const;

/** 처음 설치할 때 넣는 카테고리. 사용자가 더 추가할 수 있다. */
export const CATEGORIES = {
  TRAVEL_ABROAD: msg('해외여행'), TRAVEL_DOMESTIC: msg('국내여행'), HIKING: msg('등산'), EXHIBITION: msg('전시'), PERFORMANCE: msg('공연'),
  BUSINESS: msg('출장'), OUTING: msg('나들이'),
  DAILY: msg('일상'), CAPTURE: msg('캡처'), RECEIVED: msg('받은 사진'), UNKNOWN: msg('미분류'),
} as const;
export type CategoryCode = keyof typeof CATEGORIES;

/** 사건마다가 아니라 한 달에 한 앨범으로 모으는 카테고리 */
export const MONTHLY: readonly string[] = ['DAILY', 'CAPTURE', 'RECEIVED'] satisfies CategoryCode[];

/** 사진 묶기 전략의 기준값 */
export const GROUPING = {
  /** 사진 사이가 이만큼 벌어지면 다른 일로 본다. */ sessionMs: 3 * 3_600_000,
  /** 하루에 이만큼 찍었으면 나들이로 본다. */ busyPhotos: 20,
  /** 이 날수 안에 같은 지역에서 또 찍었으면 이어진 방문이다. */ regionGapDays: 2,
  /** 이 날수 안에 다시 떠나면 이어진 여행이다. */ joinGapDays: 3, titlePlaces: 3,
} as const;

/** 사용자가 직접 만드는 정리 방식의 값 범위. 규칙과 조건의 개수는 제한하지 않는다. hints 는 화면에서 골라 쓰게 보여 줄 이름의 수 */
export const CUSTOM = { name: 30, text: 80, maxJoinDays: 30, maxSessionHours: 24, maxPhotos: 500, hints: 500 } as const;

export const THEMES = {
  FOOD: msg('맛집·음식'), DOCUMENT: msg('문서·글'), ANIMAL: msg('동물'), FASHION: msg('패션·인물'), NATURE: msg('자연풍경'), CITY: msg('도시·건축'), VEHICLE: msg('차량'), ART: msg('그림·이미지'), OTHER: msg('기타'),
} as const;
export type Theme = keyof typeof THEMES;

/** 정할 수 있는 사진 내용. 기타는 아무것도 맞지 않는다는 뜻이라 뺀다. */
export type Content = Exclude<Theme, 'OTHER'>;
export const CONTENTS = (Object.keys(THEMES) as Theme[]).filter((x) => x !== 'OTHER');
/** 사건 앨범과 함께 내용별 앨범도 만드는 기본값(결정 0012) */
export const THEME_ALBUMS: readonly Content[] = CONTENTS;
/**
 * 배경에 우연히 찍히기 쉬운 내용은 그날 dayMin 장은 찍어야 앨범에 넣는다. 적지 않은 내용은 한 장이어도 넣는다.
 * nearMinutes: 내용을 모르는 사진이 앞뒤 사진을 따르는 간격. minExamples·lift: 장면 이름을 권하는 데 필요한 예시 수와, 전체보다 몇 배 자주 나와야 하는지
 */
export const CONTENT = { dayMin: { FASHION: 3, NATURE: 3, CITY: 3, VEHICLE: 3, ART: 3 } as Partial<Record<Theme, number>>, nearMinutes: 5, minExamples: 2, lift: 3, hints: 8 } as const;
export const dayMinOf = (theme: Theme): number => CONTENT.dayMin[theme] ?? 1;

/** 일행이 보내 준 사진으로 볼 만한 내용 */
export const COMPANION_THEMES: readonly Theme[] = ['NATURE', 'FASHION'];

/**
 * 사진 앱은 장면 이름을 Mac 의 언어로 저장한다. 한국어 뒤의 영어 이름은 macOS 의 장면 이름표(scenetaxonomy)에서 같은 항목을 찾아 적었다.
 * 사진의 내용은 맞는 것을 모두 쓰고, 사건을 정할 때는 위에서부터 먼저 맞는 하나만 본다. min 은 필요한 라벨 수
 */
export const THEME_RULES: readonly { theme: Theme; min: number; labels: readonly string[] }[] = [
  { theme: 'FOOD', min: 1, labels: ['음식', '요리', '식사', '식기', '접시', '그릇', '수프', '스낵', '패스트푸드', '구운 음식', '브런치', '고기', '야채', '음료', '점심 식사', '저녁 식사',
    'Food', 'Dish', 'Meal', 'Tableware', 'Plate', 'Bowl', 'Soup', 'Snack', 'Fast Food', 'Baked Goods', 'Brunch', 'Meat', 'Vegetable', 'Drink', 'Lunch', 'Dinner', 'Supper'] },
  { theme: 'DOCUMENT', min: 1, labels: ['손글씨', '영수증', '인쇄물',
    'Handwriting', 'Receipt', 'Printed Page'] },
  { theme: 'ANIMAL', min: 1, labels: ['동물', '포유동물', '고양이', '고양잇과', '개',
    'Animal', 'Mammal', 'Cat', 'Feline', 'Dog'] },
  { theme: 'FASHION', min: 2, labels: ['신발', '슈즈', '스니커즈', '재킷', '청바지', '모자', '야구 모자', '외투', '겉옷', '선글라스', '돈지갑', '옷', '사람',
    'Footwear', 'Shoes', 'Sneaker', 'Jacket', 'Jeans', 'Hat', 'Baseball Hat', 'Coat', 'Outerwear', 'Sunglasses', 'Purse', 'Clothing', 'People'] },
  { theme: 'NATURE', min: 1, labels: ['산', '능선', '산맥', '바다', '해안', '연안', '대양', '호수', '폭포', '꽃', '만개', '일몰', '일출', '노을', '황혼', '숲', '삼림 지대', '단풍 나무', '초원', '섬', '야자수 나무', '저수지',
    'Mountain', 'Ridge', 'Mountain Range', 'Sea', 'Shore', 'Coast', 'Ocean', 'Lake', 'Waterfall', 'Flower', 'Blossoms', 'Blossom', 'Sunset', 'Sunrise', 'Afterglow', 'Dusk', 'Forest', 'Woodland', 'Maple Tree', 'Grassland', 'Island', 'Palm Tree', 'Reservoir'] },
  { theme: 'CITY', min: 1, labels: ['도시', '도시 풍경', '도시 지역', '건물', '고층 건물', '스카이라인', '시내', '번화가', '골목', '궁전', '성', '기념관', '도시 광장', '가게 앞', '마을', '다리',
    'City', 'Cityscape', 'Urban Area', 'Building', 'Skyscraper', 'Skyline', 'Downtown', 'Alley', 'Palazzo', 'Castle', 'Monument', 'City Square', 'Storefront', 'Town', 'Bridge'] },
  { theme: 'VEHICLE', min: 1, labels: ['자동차', '차량', '차', '오토바이', '자전거',
    'Automobile', 'Vehicle', 'Car', 'Motorcycle', 'Bicycle'] },
  { theme: 'ART', min: 1, labels: ['예술', '현대 미술', '그림', '드로잉', '조각상', '수채화', '스케치', '액자',
    'Art', 'Modern Art', 'Painting', 'Drawing', 'Statue', 'Watercolor', 'Sketch', 'Picture Frame'] },
  { theme: 'FASHION', min: 1, labels: ['사람', '옷',
    'People', 'Clothing'] },
];

export const ACTIVITY_LABELS = {
  hiking: ['하이킹',
    'Hiking'],
  mountain: ['산', '능선', '산맥', '산꼭대기',
    'Mountain', 'Ridge', 'Mountain Range', 'Summit'],
  hikingScene: ['하이킹', '하이킹 장비', '등산', '산', '능선', '산맥', '산악 지대', '산꼭대기', '고지', '아레트', '육괴', '골짜기', '트레일',
    'Hiking', 'Hiking Equipment', 'Mountaineering', 'Mountain', 'Ridge', 'Mountain Range', 'Highland', 'Summit', 'Fell', 'Arête', 'Massif', 'Valley', 'Trail'],
  exhibition: ['박물관', '미술관', '갤러리',
    'Museum', 'Art Gallery'],
  performance: ['공연', '콘서트',
    'Performance', 'Concert'],
  airport: ['공항',
    'Airport'],
  station: ['기차역',
    'Train Station'],
  subway: ['시내 철도',
    'Tramway'],
} as const;
/**
 * 장소 이름의 규칙. 한국어 Mac 에서도 상호는 영어로 남아 있어(예: 카페 이름의 Gallery), en 은 나라 이름까지 영어인 사진에만 쓴다.
 */
export type PlaceName = { ko: RegExp; en: RegExp };
/** 규칙에 맞는 장소 이름. except 에 맞는 것은 뺀다. */
export const placesMatching = (p: { country: string | null; places: readonly string[] }, { ko, en }: PlaceName, except?: PlaceName): string[] => {
  const english = p.country !== null && !/[가-힣]/.test(p.country), match = (rule: PlaceName, x: string) => rule.ko.test(x) || (english && rule.en.test(x));
  return p.places.filter((x) => match({ ko, en }, x) && !(except && match(except, x)));
};
/** 이름에 이 말이 있으면 전시 장소로 본다. */
export const EXHIBITION_PLACE: PlaceName = { ko: /미술관|박물관|갤러리/, en: /\b(museum|gallery)\b/i };
/** 출발·도착 지점의 이름. '서울역' 같은 역 이름은 지하철역과 구분할 수 없어 쓰지 않고 사진 앱의 기차역 장면으로만 본다. */
export const AIRPORT_PLACE: PlaceName = { ko: /공항(?=$|[\s\d(,·-]|제\s?\d|여객|국내선|국제선|터미널)|airport/i, en: /airport/i };
export const GROUND_HUB_PLACE: PlaceName = { ko: /휴게소|터미널|KTX|SRT/, en: /\b(bus|ferry|coach) (station|terminal)\b|\b(rest area|service plaza)\b/i };
/** 이름에 공항·터미널이 들어 있지만 평소에 가는 곳 */
export const NOT_HUB_PLACE: PlaceName = { ko: /(공항|터미널).*역$|시장|몰|마트|아울렛|백화점|호텔|상가|철도|고속도로|사거리|물류|화물|hotel|market|mall/i, en: /(airport|terminal).*\bstation$/i };
export const MOUNTAIN_PLACE: PlaceName = { ko: /(산|봉|악)$/, en: /\b(mount|mt\.?|mountain|peak)\b/i };
