import { msg, t, locale } from '@photo-organizer/foundation';
import type { PlanStatus, PlanSummary } from './types.ts';

/** 계획을 보여 주는 말. 웹·Electron·CLI·확인 창이 모두 이것을 쓴다. */
export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = { proposed: msg('승인 대기'), approved: msg('승인됨, 미완료'), done: msg('완료'), cancelled: msg('취소됨') };
/** 아직 끝나지 않아 실행되거나 취소될 수 있는 상태 */
export const OPEN_PLAN_STATUSES: readonly PlanStatus[] = ['proposed', 'approved'];
export const isOpenPlan = (p: PlanSummary): boolean => OPEN_PLAN_STATUSES.includes(p.status);

export const PHOTOS_UNCHANGED = msg('iCloud 와 사진 앱의 사진은 바뀌지 않습니다.');
export const SYNC_NEW_LABEL = msg('새 사진 동기화');
export const QUICK_SYNC_LABEL = msg('동기화할 때 확인 창 생략');
export const QUICK_SYNC_NOTES = [
  msg('버튼을 누르거나 예약한 동기화가 돌면 확실한 자동 분류 후보를 모두 확정하고, 묻지 않고 앨범과 관리 폴더에 넣습니다.'),
  msg('잘못 분류된 사진도 앨범에 들어갈 수 있고, 뺄 때는 사진 앱에서 직접 빼야 합니다.'),
  msg('Mac 에 없는 원본은 용량을 묻지 않고 iCloud 에서 받습니다.'),
  msg('관리 폴더에서 빼는 작업이나 전부터 남은 계획이 있으면 그때는 확인합니다.'),
];
export const QUICK_SYNC_ONLY_MAC = msg('확인 창 생략은 Mac 앱에서만 켤 수 있습니다.');
export const QUICK_SYNC_ON = msg('확인 창 생략을 켰습니다.'), QUICK_SYNC_OFF = msg('확인 창 생략을 껐습니다. 다음 승인부터 다시 묻습니다.');
export const NOTHING_TO_SYNC = msg('새로 맞출 것이 없습니다.');

export const formatCount = (value: number): string => value.toLocaleString(locale());
export const describePlan = (p: PlanSummary): string[] => [
  t`사진 ${formatCount(p.total)}개, 남은 용량 약 ${(p.bytes / 1e9).toFixed(2)} GB`,
  t`iCloud 에서 다운로드 ${formatCount(p.exportCount)}, Mac 에서 복사 ${formatCount(p.copyCount)}`,
  t`앨범 폴더에 넣기 ${formatCount(p.addCount)}, 빼기 ${formatCount(p.removeCount)}`,
];
export const describeProgress = (p: PlanSummary): string => t`완료 ${formatCount(p.done)}, 실패 ${formatCount(p.failed)}`;
export const describeFailures = (p: PlanSummary): string[] => p.failures.map((f) => t`${f.message} (${formatCount(f.count)}건)`);
export const describeOpenPlans = (count: number): string | null => count === 0 ? null
  : t`끝나지 않은 동기화 계획이 ${formatCount(count)}개 있습니다. 동기화 화면에서 승인하거나 이어서 실행하거나 취소하세요.`;
export const describeUnverified = (count: number): string | null => count === 0 ? null
  : t`Mac 에 있지만 내용을 확인하지 못해 계획에 넣지 않는 사진이 ${formatCount(count)}개 있습니다. 보관함 읽기를 다시 해 보세요.`;
