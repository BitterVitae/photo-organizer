import type { CommandName, Commands, PhotoClient } from '@photo-organizer/api/commands';
import { GATEWAY } from '@photo-organizer/foundation';

export class HttpClient implements PhotoClient {
  readonly #headers: Record<string, string>;
  constructor(token: string) { this.#headers = { Authorization: `Bearer ${token}` }; }

  async call<N extends CommandName>(name: N, args: Commands[N]['args']): ReturnType<PhotoClient['call']> {
    try {
      const res = await fetch(GATEWAY.callPath, { method: 'POST', headers: { ...this.#headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) });
      return await res.json();
    } catch { return { ok: false, message: '서버와 연결이 끊겼습니다. 터미널에서 다시 실행하세요.' }; }
  }
  async thumbnail(photoId: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const res = await fetch(GATEWAY.thumbnailPath + photoId, { headers: this.#headers }).catch(() => null);
    return res?.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  }
}
