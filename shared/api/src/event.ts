import { CONFIDENCE_BANDS, LIMITS, msg, t } from '@photo-organizer/foundation';
import { formatCount } from './plan.ts';
import type { AlbumCount, EventInfo, EventStatus } from './types.ts';

/** 사건을 보여 주는 말과 기준. 모든 화면이 이것을 쓴다. */
export const EVENT_STATUS_LABELS: Record<EventStatus, string> = { candidate: msg('확인 전'), confirmed: msg('확정됨'), held: msg('보류됨') };
export const bandOf = (confidence: number): string => t(CONFIDENCE_BANDS.find((b) => confidence >= b.min)!.label);
/** 한꺼번에 확정해도 되는 사건. 경고가 있거나 직접 고친 것은 하나씩 확인한다. */
export const isSureEvent = (e: EventInfo): boolean => e.status === 'candidate' && !e.edited && e.confidence >= CONFIDENCE_BANDS[0].min && e.warnings.length === 0;
export const describeDates = (e: EventInfo): string => [e.startDate, e.endDate !== e.startDate && e.endDate].filter(Boolean).join(' ~ ') || t`날짜 없음`;
export const describeAlbums = (c: AlbumCount): string => t`앨범 ${formatCount(c.albums)}개에 사진 ${formatCount(c.photos)}장 넣기`;
export const describeConfirming = (events: EventInfo[]): string =>
  t`자동 분류 후보 ${formatCount(events.length)}개 확정: ${events.map((e) => `${e.title}(${describeDates(e)})`).join(', ')}`;
export const describeConfirmed = (count: number): string | null => count === 0 ? null : t`확인 창 없이 사건 ${formatCount(count)}개를 확정했습니다.`;
export const describeLater = (count: number): string | null => count === 0 ? null
  : t`자동 분류 후보 ${formatCount(count)}개가 더 있습니다. 다시 동기화하면 이어서 묻습니다.`;
export const describeChanged = (count: number): string | null => count === 0 ? null : t`승인하는 동안 바뀐 사건 ${formatCount(count)}개는 확정하지 않았습니다.`;
/** 사용자가 만든 앨범이라 넣지 않은 경로 */
export const describeBlocked = (paths: string[]): string | null => paths.length === 0 ? null
  : t`이 프로그램이 만들지 않은 같은 이름의 앨범이 있어 건드리지 않았습니다: ${paths.slice(0, LIMITS.failureReasons).join(', ')}${paths.length > LIMITS.failureReasons ? t` 외 ${formatCount(paths.length - LIMITS.failureReasons)}개` : ''}`;
export const describeUnsure = (count: number): string | null => count === 0 ? null
  : t`직접 확인할 사건 ${formatCount(count)}개는 앨범에 넣지 않았습니다. 사건 화면에서 확정한 뒤 다시 동기화하세요.`;
export const ALBUMS_ONLY_ADDED = msg('앨범만 더합니다. 사진과 기존 앨범은 지우거나 바꾸지 않습니다. iCloud 를 쓰면 다른 기기에도 보입니다.');
export const describeStaleAlbums = (n: number): string => t`분류를 고치기 전에 만든 앨범 ${formatCount(n)}개에는 옛 구성이 그대로 남습니다.`;
/** 예약으로 읽고 분류만 했을 때의 결과. 알림에도 나오므로 장소와 이름은 넣지 않는다. */
export const describeChecked = (added: number, sure: number, unsure: number): string =>
  t`새 사진 ${formatCount(added)}장을 읽고 분류했습니다. 자동 분류 후보 ${formatCount(sure)}개, 직접 확인할 사건 ${formatCount(unsure)}개가 있습니다.`;
