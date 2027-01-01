import type { CommandName, Commands } from '@photo-organizer/api/commands';

/** 명령을 부르고, 실패하면 오류를 화면에 띄운 뒤 undefined 를 돌려준다. */
export type Call = <N extends CommandName>(name: N, args: Commands[N]['args']) => Promise<Commands[N]['result'] | undefined>;
