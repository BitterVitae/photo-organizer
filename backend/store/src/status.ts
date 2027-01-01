import type { StatusGroup } from '@photo-organizer/api';
import { msg, t } from '@photo-organizer/foundation';
import type { Store } from './store.ts';

const QUERIES = {
  [msg('원본 상태')]: 'SELECT original_state k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC',
  [msg('메타데이터')]: 'SELECT metadata_status k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC',
  [msg('날짜 출처')]: "SELECT date_source || '|' || date_confidence k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC",
  [msg('연도')]: "SELECT COALESCE(substr(captured_date,1,4),'no_date') k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 1",
  [msg('종류')]: "SELECT CASE WHEN is_screenshot THEN 'shot' WHEN media_type='video' THEN 'video' ELSE 'photo' END k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC",
  [msg('위치')]: "SELECT CASE WHEN latitude IS NULL THEN 'no_place' WHEN altitude IS NULL THEN 'place' ELSE 'place_alt' END k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC",
  [msg('중복')]: "SELECT 'same_file' k, COUNT(*) n FROM (SELECT 1 FROM photos WHERE file_hash IS NOT NULL AND missing_since IS NULL GROUP BY file_hash HAVING COUNT(*)>1)",
  [msg('관리 폴더')]: "SELECT CASE WHEN managed_path IS NULL THEN 'not_saved' ELSE 'saved' END k, COUNT(*) n FROM photos GROUP BY 1",
  [msg('보관함에서 사라짐')]: "SELECT 'photo' k, COUNT(*) n FROM photos WHERE missing_since IS NOT NULL",
} as const;

/** DB 에 저장하는 값을 화면과 터미널에 보여 줄 말로 바꾼다. */
const LABELS: Record<string, string> = {
  local: msg('Mac 에 있음'), cloud_only: msg('iCloud 에만 있음'),
  pending: msg('읽기 전'), done: msg('읽음'), waiting_download: msg('원본을 받아야 읽을 수 있음'), error: msg('읽지 못함'),
  shot: msg('캡처'), video: msg('동영상'), photo: msg('사진'), no_date: msg('날짜 없음'), no_place: msg('없음'), place: msg('좌표'), place_alt: msg('좌표+고도'),
  same_file: msg('같은 파일 묶음'), not_saved: msg('아직 없음'), saved: msg('저장됨'),
  exif_original: msg('촬영 정보'), exif_digitized: msg('디지털화 정보'), video_metadata: msg('동영상 정보'), photos_library: msg('사진 보관함'), unknown: msg('알 수 없음'),
};
function labelOf(k: string): string {
  const [name = '', confidence] = k.split('|'), label = LABELS[name] ? t(LABELS[name]) : name;
  return confidence === undefined ? label : t`${label} (신뢰도 ${confidence})`;
}

export function readStatus(store: Store): StatusGroup[] {
  return Object.entries(QUERIES).map(([name, sql]) => ({
    name: t(name), rows: (store.db.prepare(sql).all() as { k: string; n: number }[]).map(({ k, n }) => ({ label: labelOf(k), count: n })),
  }));
}
