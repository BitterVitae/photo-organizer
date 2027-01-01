import type { CommandName, Commands, PhotoClient } from '@photo-organizer/api/commands';
import { GATEWAY, t } from '@photo-organizer/foundation';

export class HttpClient implements PhotoClient {
  readonly #headers: Record<string, string>;
  constructor(token: string) { this.#headers = { Authorization: `Bearer ${token}` }; }

  async call<N extends CommandName>(name: N, args: Commands[N]['args']): ReturnType<PhotoClient['call']> {
    try {
      const res = await fetch(GATEWAY.callPath, { method: 'POST', headers: { ...this.#headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) });
      return await res.json();
    } catch { return { ok: false, message: t`서버와 연결이 끊겼습니다. 터미널에서 다시 실행하세요.` }; }
  }
  thumbnail(photoId: string) { return this.#image(GATEWAY.thumbnailPath + photoId); }
  preview(photoId: string) { return this.#image(GATEWAY.previewPath + photoId); }
  async #image(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const res = await fetch(path, { headers: this.#headers }).catch(() => null);
    return res?.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  }
}
