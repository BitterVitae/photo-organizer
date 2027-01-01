import { CONTENTS, type Content } from '@photo-organizer/foundation';
import { z } from 'zod';

const THEME = z.enum(CONTENTS as [Content, ...Content[]]);
const LABELS = z.array(z.string().min(1).max(100));
/** 앨범을 만들 사진 내용 */
export const CONTENT_ALBUMS = z.array(THEME).max(CONTENTS.length);
/** 사용자가 예시를 보고 더하거나 뺀 장면 이름 */
export const LEARNED = z.partialRecord(THEME, z.strictObject({ add: LABELS, drop: LABELS }));
export type Learned = z.infer<typeof LEARNED>;
export const MARK = z.strictObject({ photoId: z.string(), theme: THEME, fits: z.boolean() });
/** 사용자가 직접 정한 예시. 그 사진에는 규칙보다 먼저 쓴다. */
export type Mark = z.infer<typeof MARK>;

/** photos 는 이 장면 이름이 있는 사진 수 */
export type LabelHint = { label: string; photos: number };
export type ContentInfo = {
  theme: Content; photos: number; /** 앨범을 만든다 */ album: boolean; /** 그날 이만큼 찍었을 때만 앨범에 넣는다 */ dayMin: number;
  yes: number; no: number; /** 예시로 보아 더하거나 빼면 좋을 장면 이름 */ add: LabelHint[]; drop: LabelHint[]; learned: { add: string[]; drop: string[] };
};
