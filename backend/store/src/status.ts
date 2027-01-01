import type { StatusGroup } from '@photo-organizer/api';
import type { Store } from './store.ts';

const QUERIES = {
  '원본 상태': 'SELECT original_state k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC',
  '메타데이터': 'SELECT metadata_status k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC',
  '날짜 출처': "SELECT date_source || ' (신뢰도 ' || date_confidence || ')' k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC",
  '연도': "SELECT COALESCE(substr(captured_date,1,4),'날짜 없음') k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 1",
  '종류': "SELECT CASE WHEN is_screenshot THEN '캡처' WHEN media_type='video' THEN '동영상' ELSE '사진' END k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC",
  '위치': "SELECT CASE WHEN latitude IS NULL THEN '없음' WHEN altitude IS NULL THEN '좌표' ELSE '좌표+고도' END k, COUNT(*) n FROM photos WHERE missing_since IS NULL GROUP BY 1 ORDER BY 2 DESC",
  '중복': "SELECT '같은 파일 묶음' k, COUNT(*) n FROM (SELECT 1 FROM photos WHERE file_hash IS NOT NULL AND missing_since IS NULL GROUP BY file_hash HAVING COUNT(*)>1)",
  '관리 폴더': "SELECT CASE WHEN managed_path IS NULL THEN '아직 없음' ELSE '저장됨' END k, COUNT(*) n FROM photos GROUP BY 1",
  '보관함에서 사라짐': "SELECT '사진' k, COUNT(*) n FROM photos WHERE missing_since IS NOT NULL",
} as const;

/** DB 에 저장하는 값을 화면과 터미널에 보여 줄 말로 바꾼다. */
const LABELS: Record<string, string> = {
  local: 'Mac 에 있음', cloud_only: 'iCloud 에만 있음',
  pending: '읽기 전', done: '읽음', waiting_download: '원본을 받아야 읽을 수 있음', error: '읽지 못함',
  exif_original: '촬영 정보', exif_digitized: '디지털화 정보', video_metadata: '동영상 정보', photos_library: '사진 보관함', unknown: '알 수 없음',
};
const labelOf = (k: string) => k.replace(/^[a-z_]+/, (v) => LABELS[v] ?? v);

export function readStatus(store: Store): StatusGroup[] {
  return Object.entries(QUERIES).map(([name, sql]) => ({
    name, rows: (store.db.prepare(sql).all() as { k: string; n: number }[]).map(({ k, n }) => ({ label: labelOf(k), count: n })),
  }));
}
