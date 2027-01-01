import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import { GATEWAY, LIMITS, t } from '@photo-organizer/foundation';
import type { Host } from './host.ts';

export type Gateway = { url: string; close(): Promise<void> };

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

export async function loadOrCreateToken(file: string): Promise<string> {
  const saved = (await readFile(file, 'utf8').catch(() => '')).trim();
  if (saved) return saved;
  const token = randomBytes(GATEWAY.tokenBytes).toString('base64url');
  await writeFile(file, token, { mode: 0o600 });
  return token;
}

const digest = (v: string) => createHash('sha256').update(v).digest();
const authorized = (req: IncomingMessage, token: string) =>
  timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${token}`));

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > LIMITS.requestBytes) throw new Error(t`요청이 너무 큽니다.`);
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** 이 Mac 안에서만 열린다. 화면 파일은 누구나 받지만 데이터는 토큰이 있어야 한다. */
export async function startGateway(host: Host, options: { token: string; staticDir: string; port: number }): Promise<Gateway> {
  const root = resolve(options.staticDir);
  let origins: string[] = [];

  async function respond(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const send = (status: number, type: string, body: string | Uint8Array) => { res.writeHead(status, { ...HEADERS, 'Content-Type': type }); res.end(body); };
    const json = (status: number, value: unknown) => send(status, 'application/json; charset=utf-8', JSON.stringify(value));
    // 다른 사이트가 DNS 를 바꿔 접근하는 것(Host)과 다른 사이트의 요청(Origin)을 막는다.
    if (!origins.includes(`http://${req.headers.host}`)) return json(403, { ok: false, message: t`허용되지 않은 주소입니다.` });
    if (req.headers.origin !== undefined && !origins.includes(req.headers.origin)) return json(403, { ok: false, message: t`허용되지 않은 사이트입니다.` });
    const path = new URL(req.url ?? '/', origins[0]).pathname;

    if (path.startsWith('/api/')) {
      if (!authorized(req, options.token)) return json(401, { ok: false, message: t`접속 주소의 토큰이 올바르지 않습니다.` });
      if (req.method === 'POST' && path === GATEWAY.callPath) {
        const body = await readBody(req).catch(() => null) as { name?: unknown; args?: unknown } | null;
        return body ? json(200, await host.handle(body.name, body.args)) : json(400, { ok: false, message: t`요청을 읽을 수 없습니다.` });
      }
      const small = path.startsWith(GATEWAY.thumbnailPath);
      if (req.method === 'GET' && (small || path.startsWith(GATEWAY.previewPath))) {
        const image = small ? await host.thumbnail(path.slice(GATEWAY.thumbnailPath.length)) : await host.preview(path.slice(GATEWAY.previewPath.length));
        return image ? send(200, 'image/jpeg', image) : json(404, { ok: false, message: t`미리보기가 없습니다.` });
      }
      return json(404, { ok: false, message: t`없는 주소입니다.` });
    }
    const file = resolve(join(root, decodeURIComponent(path === '/' ? '/index.html' : path)));
    const data = req.method === 'GET' && file.startsWith(root + sep) ? await readFile(file).catch(() => null) : null;
    return data ? send(200, TYPES[extname(file)] ?? 'application/octet-stream', data) : send(404, 'text/plain; charset=utf-8', t`없는 페이지입니다.`);
  }

  const server = createServer((req, res) => {
    respond(req, res).catch(() => { if (!res.headersSent) res.writeHead(500, HEADERS); res.end(); });
  });
  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(options.port, GATEWAY.host, ok); });
  const { port } = server.address() as AddressInfo;
  origins = [`http://${GATEWAY.host}:${port}`, `http://localhost:${port}`];
  return { url: origins[0]!, close: () => new Promise((done) => { server.close(() => done()); server.closeAllConnections(); }) };
}
