/** 모든 기본값·이름·한계값은 이 파일 한 곳에서만 정의한다. */
export const ENV = { dataDir: 'PHOTO_ORGANIZER_DATA_DIR', library: 'PHOTO_ORGANIZER_LIBRARY', port: 'PHOTO_ORGANIZER_PORT' } as const;

export const APP_NAME = 'Photo Organizer';
export const APP_ID = 'com.bittervitae.photo-organizer';
/** 로그인할 때 창 없이 시작하라는 실행 인자 */
export const BACKGROUND_ARG = '--background';
/** 설치한 앱을 이 인자로 띄우면 지울지 묻고, 로그인 항목을 내린 뒤 앱을 휴지통으로 옮긴다(설치 파일의 삭제 항목이 쓴다). */
export const UNINSTALL_ARG = '--uninstall';
/** 설치한 앱을 이 인자로 띄우면 macOS 로그인 항목에 올리거나 내리기만 하고 끝난다(설치 스크립트가 쓴다). */
export const LOGIN_ITEM_ARGS = { on: '--login-item-on', off: '--login-item-off' } as const;

export const PATHS = {
  dataDir: 'Pictures/PhotoOrganizer',
  library: 'Pictures/Photos Library.photoslibrary',
  databaseDir: 'Database',
  lockFile: 'job-lock.db',
  tokenFile: 'gateway.token',
  databaseFile: 'photo_organizer.db',
  snapshotPrefix: 'photos-snapshot-',
  originalsDir: 'Originals',
  albumsDir: 'Albums',
  stagingDir: '.staging',
  backupsDir: 'Backups',
  unknownDateDir: 'unknown-date',
} as const;

/** 안내에서 열어 줄 macOS 설정. 여기 있는 것만 연다. */
export const MAC_SETTINGS = {
  photos: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Photos',
  files: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  icloud: 'x-apple.systempreferences:com.apple.preferences.AppleIDPrefPane',
  photosApp: 'photos://',
} as const;
export type MacSetting = keyof typeof MAC_SETTINGS;

export const LIBRARY = {
  /** 나라마다 쓰는 시간대와 대표 도시의 좌표. macOS 에 들어 있다. */
  zoneTable: '/usr/share/zoneinfo/zone.tab',
  /** 좁은 지역이나 일부만 쓰는 시간대라 근처 대도시(시애틀, 캘거리, 라싸)를 잘못 데려간다. */
  minorZones: ['America/Boise', 'America/Creston', 'Asia/Urumqi'],
  /** 표의 대표 도시가 너무 멀어 다른 시간대로 가는 곳 */
  moreZoneCities: [{ country: 'US', name: 'America/Los_Angeles', lat: 47.6, lon: -122.3 }],
  /** 카메라가 적은 시간대는 이 거리 안에 그 시간대를 쓰는 도시가 있을 때만 믿는다. */
  zoneTrustKm: 1600,
  mainDb: 'database/Photos.sqlite',
  searchDb: 'database/search/psi.sqlite',
  sidecars: ['', '-wal', '-shm'],
  originals: 'originals',
  /** iCloud 와 맞춘 사진의 ZCLOUDLOCALSTATE */
  cloudSynced: 1,
  /** 사진 앱이 만들어 둔 작은 이미지. iCloud 에만 있는 사진도 있다. */
  thumbnails: [['resources/derivatives/masters', '_4_5005_c.jpeg'], ['resources/derivatives', '_1_105_c.jpeg']],
  /** Core Data 기준 시각(2001-01-01)과 Unix 기준 시각의 차이(초) */
  epochOffsetSeconds: 978_307_200,
  kindVideo: 1,
  subtypeLivePhoto: 2,
  subtypeScreenshot: 10,
  livePairSuffix: '_3.mov', livePairExt: '.mov',
  cameraBundleId: 'com.apple.camera',
  albumKind: 2,
  folderKind: 4000,
  /** 사진 앱의 '나의 앨범' 맨 위를 뜻하는 숨은 폴더 */
  rootFolderKind: 3999,
  /** 관리 폴더와 구조를 맞출 사진 앱의 맨 위 폴더. 이름이 연도인 것만 본다. */
  yearFolder: /^\d{4}$/,
  /** 폴더의 정렬 기준이 '만든 순서'일 때의 값. 나머지는 사용자가 놓은 자리를 따른다. */ sortByCreated: 1,
} as const;

/** 사진 앱 검색 색인의 분류 번호. 공개 문서가 없어 macOS 15 에서 직접 확인한 값이다. */
export const LABEL_CATEGORIES = {
  poi: [1, 4], county: [7], area: [9], province: [10], country: [12],
  scene: [1500], activity: [1600], venue: [1700, 1701], document: [2800],
} as const;

export const LIMITS = {
  exifBatch: 200, hashConcurrency: 4,
  exifOutputBytes: 64 * 1024 * 1024,
  photosPerPage: 120,
  previewPixels: 2560, previewTimeoutMs: 20_000,
  failureReasons: 5,
  /** 승인 창 하나에서 확정할 사건 수. 이름을 모두 보여 줄 수 있는 만큼만 확정하고 나머지는 다음에 묻는다. */
  approvalTitles: 20,
  eventTitle: 80, categoryName: 30, selection: 5000,
  /** 사진 selection 장의 ID 가 한 요청에 들어가는 크기 */
  requestBytes: 320 * 1024,
  busyTimeoutMs: 5000,
  /** EXIF 와 보관함 시각이 이보다 벌어지면 충돌로 본다. */
  dateConflictMs: 2 * 60 * 1000,
} as const;

export const SYNC = {
  /** 승인했다는 표시. 사용자가 누르거나 입력하는 말은 언어마다 달라 확인 창과 터미널에서 이것으로 바꾼다. */
  approvalDialogSeconds: 300,
  approvalWord: 'approved', typedAheadMs: 100,
  exportTimeoutSeconds: 1800, albumTimeoutSeconds: 600, albumBatch: 100,
  /** 사진 앱이 새 앨범을 보관함에 저장할 때까지 다시 읽어 보는 횟수와 간격 */
  albumSettleTries: 15, albumSettleMs: 2000,
  /** 연달아 이만큼 실패하면 권한·네트워크 문제로 보고 멈춘다. */
  maxConsecutiveFailures: 5,
  /** 다운로드 후에도 남겨 둘 디스크 여유 */
  reserveBytes: 10 * 1024 ** 3,
  progressEvery: 50,
} as const;

/** 예약 실행 */
export const SCHEDULE = {
  max: 20, tickMs: 10_000, previews: 5, shownRuns: 20, cronLength: 120, keepBackups: 7,
  /** 이보다 늦게 시작하면 꺼져 있어 놓친 것으로 본다. */
  missedMs: 10 * 60_000,
  /** 실패했을 때 다시 해 보기까지 기다리는 시간 */
  retryMs: [60_000, 5 * 60_000, 15 * 60_000],
  keepRunsMs: 365 * 86_400_000,
  /** 경고를 보여 주는 간격 */
  frequentMs: 60_000, heavyFrequentMs: 3_600_000,
} as const;

export const GATEWAY = {
  host: '127.0.0.1', port: 47318, tokenBytes: 32, tokenParam: 'token', callPath: '/api/call', thumbnailPath: '/api/thumbnail/', previewPath: '/api/preview/',
} as const;

export const UI = { jobPollMs: 1000, schedulePollMs: 5000, waitingMs: 60_000, minWidth: 900, minHeight: 600, width: 1280, height: 820, background: '#1b1c1e', trafficLights: { x: 16, y: 19 } } as const;
/** 브라우저 저장소에 적는 이름(`앱.영역.내용`)과 위치. 화면의 `BrowserStorage` 만 쓴다. 사진과 사건은 여기 두지 않고 DB 에만 둔다. */
export const STORAGE = {
  /** 이것으로 시작하는데 아래 표에 없는 값은 옛 값으로 보고 지운다. */
  prefix: 'photo-organizer',
  keys: {
    /** 왼쪽 메뉴에서 펼쳐 둔 항목 */
    sidebarExpanded: { area: 'local', name: 'photo-organizer.sidebar.expanded-items' },
    /** '나중에' 를 누른 다시 묶기 안내의 방식 버전. 규칙이 또 바뀌면 다시 알린다. */
    regroupNoticeDismissed: { area: 'local', name: 'photo-organizer.regroup-notice.dismissed-version' },
    /** 웹 화면의 접속 토큰. 탭을 닫으면 사라진다. */
    gatewayToken: { area: 'session', name: 'photo-organizer.gateway.access-token' },
  },
} as const;

export const IPC = { call: 'photo:call', thumbnail: 'photo:thumbnail', preview: 'photo:preview', bridge: 'photoOrganizer' } as const;

export const DATE_CONFIDENCE = { agreed: 1, video: 0.9, libraryOnly: 0.7, conflict: 0.5, unknown: 0 } as const;
