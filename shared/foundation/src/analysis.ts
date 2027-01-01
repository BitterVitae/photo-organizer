import { DATE_CONFIDENCE } from './defaults.ts';

/** 사건 분석의 기준값·분류·라벨 묶음. 바꾸면 version 을 올려 어떤 기준으로 나온 결과인지 남긴다. */
export const ANALYSIS = {
  version: 'rules-4',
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
  /** 당일치기 국내여행으로 볼 최소 장수. 이보다 적으면 일상이다. */
  dayTripMin: 4,
  /** 여행에서 등산 말고 다른 사진이 이보다 적으면 등산 하나로 본다. */
  tripOtherShare: 0.3,
  domestic: ['대한민국', '북한'],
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
  { min: 0.9, label: '자동 분류 후보' }, { min: 0.7, label: '승인 필요' }, { min: 0.5, label: '직접 확인 필요' }, { min: 0, label: '미분류' },
] as const;

/** 처음 설치할 때 넣는 카테고리. 사용자가 더 추가할 수 있다. */
export const CATEGORIES = {
  TRAVEL_ABROAD: '해외여행', TRAVEL_DOMESTIC: '국내여행', HIKING: '등산', EXHIBITION: '전시', PERFORMANCE: '공연',
  DAILY: '일상', CAPTURE: '캡처', RECEIVED: '받은 사진', UNKNOWN: '미분류',
} as const;
export type CategoryCode = keyof typeof CATEGORIES;

/** 사건마다가 아니라 한 달에 한 앨범으로 모으는 카테고리 */
export const MONTHLY: readonly string[] = ['DAILY', 'CAPTURE', 'RECEIVED'] satisfies CategoryCode[];

export const THEMES = {
  FOOD: '맛집·음식', DOCUMENT: '문서·글', ANIMAL: '동물', FASHION: '패션·인물', NATURE: '자연풍경', CITY: '도시·건축', VEHICLE: '차량', ART: '그림·이미지', OTHER: '기타',
} as const;
export type Theme = keyof typeof THEMES;

/** 사건 앨범과 별도로 월별 앨범을 함께 만들 사진 내용 */
export const THEME_ALBUMS: readonly Theme[] = ['FOOD'];

/** 일행이 보내 준 사진으로 볼 만한 내용 */
export const COMPANION_THEMES: readonly Theme[] = ['NATURE', 'FASHION'];

/** 위에서부터 먼저 맞는 테마를 쓴다. min 은 필요한 라벨 수 */
export const THEME_RULES: readonly { theme: Theme; min: number; labels: readonly string[] }[] = [
  { theme: 'FOOD', min: 1, labels: ['음식', '요리', '식사', '식기', '접시', '그릇', '수프', '스낵', '패스트푸드', '구운 음식', '브런치', '고기', '야채', '음료', '점심 식사', '저녁 식사'] },
  { theme: 'DOCUMENT', min: 1, labels: ['손글씨', '영수증', '인쇄물'] },
  { theme: 'ANIMAL', min: 1, labels: ['동물', '포유동물', '고양이', '고양잇과', '개'] },
  { theme: 'FASHION', min: 2, labels: ['신발', '슈즈', '스니커즈', '재킷', '청바지', '모자', '야구 모자', '외투', '겉옷', '선글라스', '돈지갑', '옷', '사람'] },
  { theme: 'NATURE', min: 1, labels: ['산', '능선', '산맥', '바다', '해안', '연안', '대양', '호수', '폭포', '꽃', '만개', '일몰', '일출', '노을', '황혼', '숲', '삼림 지대', '단풍 나무', '초원', '섬', '야자수 나무', '저수지'] },
  { theme: 'CITY', min: 1, labels: ['도시', '도시 풍경', '도시 지역', '건물', '고층 건물', '스카이라인', '시내', '번화가', '골목', '궁전', '성', '기념관', '도시 광장', '가게 앞', '마을', '다리'] },
  { theme: 'VEHICLE', min: 1, labels: ['자동차', '차량', '차', '오토바이', '자전거'] },
  { theme: 'ART', min: 1, labels: ['예술', '현대 미술', '그림', '드로잉', '조각상', '수채화', '스케치', '액자'] },
  { theme: 'FASHION', min: 1, labels: ['사람', '옷'] },
];

export const ACTIVITY_LABELS = {
  hiking: ['하이킹'],
  mountain: ['산', '능선', '산맥', '산꼭대기'],
  hikingScene: ['하이킹', '하이킹 장비', '등산', '산', '능선', '산맥', '산악 지대', '산꼭대기', '고지', '아레트', '육괴', '골짜기', '트레일'],
  exhibition: ['박물관', '미술관', '갤러리'],
  performance: ['공연', '콘서트'],
  airport: ['공항'],
  station: ['기차역'],
  subway: ['시내 철도'],
} as const;
/** 이름에 이 말이 있으면 전시 장소로 본다. */
export const EXHIBITION_PLACE = /미술관|박물관|갤러리/;
/** 출발·도착 지점의 이름. '서울역' 같은 역 이름은 지하철역과 구분할 수 없어 쓰지 않고 사진 앱의 기차역 장면으로만 본다. */
export const AIRPORT_PLACE = /공항(?=$|[\s\d(,·-]|제\s?\d|여객|국내선|국제선|터미널)|airport/i;
export const GROUND_HUB_PLACE = /휴게소|터미널|KTX|SRT/;
/** 이름에 공항·터미널이 들어 있지만 평소에 가는 곳 */
export const NOT_HUB_PLACE = /(공항|터미널).*역$|시장|몰|마트|아울렛|백화점|호텔|상가|철도|고속도로|사거리|물류|화물|hotel|market|mall/i;
export const MOUNTAIN_PLACE = /(산|봉|악)$/;
