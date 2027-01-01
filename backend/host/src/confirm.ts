import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { APP_NAME, SYNC } from '@photo-organizer/foundation';

export type ApprovalRequest = { question: string; details: string[] };
/** 사용자에게 할 일을 보여 주고, 사용자가 입력하거나 누른 말을 돌려준다. */
export type Confirm = (request: ApprovalRequest) => Promise<string>;

const SCRIPT = `on run argv
  activate
  try
    set r to display dialog (item 1 of argv) with title "${APP_NAME}" buttons {"취소", "${SYNC.approvalWord}"} default button "취소" with icon caution giving up after ${SYNC.approvalDialogSeconds}
    return button returned of r
  on error number -128
    return ""
  end try
end run`;

/** 화면이 아니라 macOS 가 띄우는 창이라 웹 요청만으로는 승인할 수 없다. */
export const confirmWithMacDialog: Confirm = async ({ question, details }) => {
  const message = `${question}\n\n${details.join('\n')}`;
  // 원래 오류에는 창에 띄우려던 사건 이름과 장소가 들어 있어 그대로 내보내지 않는다.
  try { return (await promisify(execFile)('osascript', ['-e', SCRIPT, message])).stdout.trim(); }
  catch { throw new Error('Mac 확인 창을 띄우지 못해 승인받지 못했습니다.'); }
};
