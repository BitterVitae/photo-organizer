import { constants } from 'node:fs';
import { access, copyFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LABEL_CATEGORIES, LIBRARY } from '@photo-organizer/foundation';
import { snapshotPrefix } from './snapshots.ts';
import type { AlbumEntry, Label, LabelKind, PhotoSource, SourceAsset, SourceLibrary } from './types.ts';
import { albumItemKey } from './types.ts';

type Row = Record<string, string | number | null>;

const ASSET_SQL = `
  SELECT a.ZUUID id, a.ZDIRECTORY dir, a.ZFILENAME file, a.ZKIND kind, a.ZKINDSUBTYPE subtype,
         a.ZISDETECTEDSCREENSHOT shot, a.ZDATECREATED created, a.ZLATITUDE lat, a.ZLONGITUDE lon,
         a.ZWIDTH width, a.ZHEIGHT height, x.ZTIMEZONEOFFSET tz, x.ZORIGINALFILENAME name, x.ZORIGINALFILESIZE size,
         x.ZIMPORTEDBYBUNDLEIDENTIFIER app, e.ZCAMERAMAKE make, e.ZCAMERAMODEL model
  FROM ZASSET a
  LEFT JOIN ZADDITIONALASSETATTRIBUTES x ON x.ZASSET = a.Z_PK
  LEFT JOIN ZEXTENDEDATTRIBUTES e ON e.ZASSET = a.Z_PK
  WHERE a.ZTRASHEDSTATE = 0 AND a.ZHIDDEN = 0
  ORDER BY a.ZDATECREATED`;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const text = (v: unknown) => (typeof v === 'string' ? v.replaceAll('\0', '').trim() || null : null);

/** 색인은 UUID 를 부호 있는 64비트 정수 두 개(리틀 엔디언)로 저장한다. */
export function uuidFromHalves(a: bigint, b: bigint): string {
  const buf = Buffer.alloc(16);
  buf.writeBigInt64LE(a, 0);
  buf.writeBigInt64LE(b, 8);
  return buf.toString('hex').toUpperCase().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** 위치가 없으면 사진 앱은 -180 같은 값을 넣는다. */
export function validCoordinates(lat: number | null, lon: number | null): [number, number] | null {
  if (lat === null || lon === null || (lat === 0 && lon === 0)) return null;
  return Math.abs(lat) <= 90 && Math.abs(lon) < 180 ? [lat, lon] : null;
}

async function exists(path: string): Promise<boolean> {
  return access(path, constants.R_OK).then(() => true, () => false);
}

export class PhotosLibrarySource implements PhotoSource {
  readonly library: string;
  constructor(library: string) { this.library = library; }

  async read(): Promise<SourceLibrary> {
    const dir = await mkdtemp(snapshotPrefix());
    try {
      const main = await this.#snapshot(LIBRARY.mainDb, dir, 'main.sqlite');
      if (!main) throw new Error(`사진 보관함 DB 를 읽을 수 없습니다: ${this.library}`);
      const search = await this.#snapshot(LIBRARY.searchDb, dir, 'search.sqlite');
      const labels = search ? readLabels(search) : new Map<string, Label[]>();
      const db = new DatabaseSync(main);
      try {
        const check = db.prepare('PRAGMA quick_check').get() as Row;
        if (Object.values(check)[0] !== 'ok') throw new Error('보관함 DB 복사본이 온전하지 않습니다. 다시 실행하세요.');
        const out: SourceAsset[] = [];
        for (const row of db.prepare(ASSET_SQL).all() as Row[]) out.push(await this.#toAsset(row, labels));
        return { assets: out, albums: readAlbums(db), albumIds: readAlbumIds(db), albumItems: readAlbumItems(db) };
      } finally { db.close(); }
    } finally { await rm(dir, { recursive: true, force: true }); }
  }

  /** 원본 DB 를 직접 열면 -shm 이 바뀔 수 있어 복사본만 연다. */
  async #snapshot(relative: string, dir: string, name: string): Promise<string | null> {
    const from = join(this.library, relative);
    if (!(await exists(from))) return null;
    for (const s of LIBRARY.sidecars) if (await exists(from + s)) await copyFile(from + s, join(dir, name + s));
    return join(dir, name);
  }

  async #toAsset(r: Row, labels: Map<string, Label[]>): Promise<SourceAsset> {
    const id = String(r.id);
    const base = join(this.library, LIBRARY.originals, String(r.dir));
    const originalPath = join(base, String(r.file));
    const info = await stat(originalPath).catch(() => null);
    const pair = join(base, id + LIBRARY.livePairSuffix);
    const created = num(r.created);
    const at = validCoordinates(num(r.lat), num(r.lon));
    const app = text(r.app);
    return {
      id, originalPath, originalName: text(r.name),
      originalLocal: info !== null,
      isLive: r.subtype === LIBRARY.subtypeLivePhoto,
      livePairPath: r.subtype === LIBRARY.subtypeLivePhoto && (await exists(pair)) ? pair : null,
      fileSize: info?.size ?? null,
      originalSize: num(r.size),
      fileMtimeMs: info ? Math.trunc(info.mtimeMs) : null,
      mediaType: r.kind === LIBRARY.kindVideo ? 'video' : 'photo',
      isScreenshot: r.shot === 1 || r.subtype === LIBRARY.subtypeScreenshot,
      sourceApp: app === LIBRARY.cameraBundleId ? null : app,
      capturedAtMs: created === null ? null : Math.round((created + LIBRARY.epochOffsetSeconds) * 1000),
      tzOffsetSeconds: num(r.tz),
      latitude: at?.[0] ?? null, longitude: at?.[1] ?? null,
      width: num(r.width), height: num(r.height),
      camera: [text(r.make), text(r.model)].filter(Boolean).join(' ') || null,
      labels: labels.get(id) ?? [],
    };
  }
}

/** Finder 는 파일 이름의 ':' 을 '/' 로 보여 준다. 그래서 화면에서는 앨범 이름과 똑같이 보인다. */
export function folderName(title: string | null): string {
  const name = (title ?? '').normalize('NFC').replaceAll('/', ':').trim();
  return name === '' ? '이름 없음' : name.replace(/^\.+/, (dots) => '_'.repeat(dots.length));
}

/** Mac 의 기본 디스크에서 같은 폴더가 되는 이름은 같은 값이 된다. */
export const folderKey = (path: string): string => path.normalize('NFC').toLowerCase();

/** 사용자가 지운 앨범은 빠진다. 이름을 바꾸거나 옮긴 앨범은 남는다. */
const readAlbumIds = (db: DatabaseSync): string[] =>
  (db.prepare('SELECT ZUUID id FROM ZGENERICALBUM WHERE ZKIND=? AND ZTRASHEDSTATE=0 AND ZUUID IS NOT NULL').all(LIBRARY.albumKind) as Row[]).map((r) => String(r.id));

/** 연결 테이블 이름에 든 번호는 macOS 버전마다 달라서 DB 에서 찾는다. */
function albumJoin(db: DatabaseSync): { table: string; album: string; asset: string } {
  const entity = (name: string) => Number((db.prepare('SELECT Z_ENT e FROM Z_PRIMARYKEY WHERE Z_NAME=?').get(name) as { e: number }).e);
  const album = entity('Album'), asset = entity('Asset');
  return { table: `Z_${album}ASSETS`, album: `Z_${album}ALBUMS`, asset: `Z_${asset}ASSETS` };
}

function readAlbumItems(db: DatabaseSync): Set<string> {
  const j = albumJoin(db);
  return new Set((db.prepare(`SELECT g.ZUUID album, a.ZUUID photo FROM ${j.table} j JOIN ZGENERICALBUM g ON g.Z_PK=j.${j.album} JOIN ZASSET a ON a.Z_PK=j.${j.asset}
    WHERE g.ZKIND=? AND g.ZTRASHEDSTATE=0 AND g.ZUUID IS NOT NULL`).all(LIBRARY.albumKind) as Row[]).map((r) => albumItemKey(String(r.album), String(r.photo))));
}

function readAlbums(db: DatabaseSync): AlbumEntry[] | null {
  const roots = (db.prepare(`SELECT g.Z_PK id, g.ZTITLE title FROM ZGENERICALBUM g LEFT JOIN ZGENERICALBUM up ON up.Z_PK=g.ZPARENTFOLDER
    WHERE g.ZKIND=? AND g.ZTRASHEDSTATE=0 AND (up.Z_PK IS NULL OR up.ZKIND=?) ORDER BY g.Z_PK`).all(LIBRARY.folderKind, LIBRARY.rootFolderKind) as Row[])
    .filter((r) => LIBRARY.yearFolder.test(text(r.title) ?? ''));
  if (roots.length === 0) return null;
  const j = albumJoin(db);
  const members = db.prepare(`SELECT a.ZUUID id FROM ${j.table} j JOIN ZASSET a ON a.Z_PK=j.${j.asset}
    WHERE j.${j.album}=? AND a.ZTRASHEDSTATE=0 AND a.ZHIDDEN=0`);
  const children = db.prepare('SELECT Z_PK id, ZKIND kind, ZTITLE title FROM ZGENERICALBUM WHERE ZPARENTFOLDER=? AND ZTRASHEDSTATE=0 AND ZKIND IN (?,?) ORDER BY Z_PK');
  // Mac 의 기본 디스크는 대소문자를 구분하지 않는다. 철자만 다른 앨범은 먼저 나온 이름의 폴더 하나로 합친다.
  const spelling = new Map<string, string>();
  const out = new Map<string, AlbumEntry>();
  const walk = (folder: number, path: string) => {
    for (const c of children.all(folder, LIBRARY.folderKind, LIBRARY.albumKind) as Row[]) {
      const wanted = `${path}/${folderName(text(c.title))}`, key = folderKey(wanted), albumPath = spelling.get(key) ?? wanted;
      spelling.set(key, albumPath);
      if (c.kind === LIBRARY.folderKind) walk(Number(c.id), albumPath);
      else for (const m of members.all(Number(c.id)) as Row[]) out.set(`${m.id} ${albumPath}`, { photoId: String(m.id), albumPath });
    }
  };
  for (const r of roots) walk(Number(r.id), folderName(text(r.title)));
  return [...out.values()];
}

/** 인물 이름과 사진 속 글자(OCR)는 읽지 않는다. 허용한 종류만 가져온다. */
function readLabels(path: string): Map<string, Label[]> {
  const kinds = new Map<number, LabelKind>();
  for (const [kind, ids] of Object.entries(LABEL_CATEGORIES)) for (const id of ids) kinds.set(id, kind as LabelKind);
  const db = new DatabaseSync(path);
  try {
    const assets = db.prepare('SELECT rowid id, uuid_0 a, uuid_1 b FROM assets');
    assets.setReadBigInts(true);
    const uuids = new Map<number, string>();
    for (const r of assets.all() as Record<string, bigint>[]) uuids.set(Number(r.id), uuidFromHalves(r.a!, r.b!));
    const out = new Map<string, Label[]>();
    const sql = `SELECT DISTINCT g.category c, g.content_string s, ga.assetid a FROM groups g
      JOIN ga ON ga.groupid = g.rowid WHERE g.category IN (${[...kinds.keys()].join(',')})`;
    for (const r of db.prepare(sql).all() as Row[]) {
      const id = uuids.get(Number(r.a));
      const kind = kinds.get(Number(r.c));
      const value = text(r.s);
      if (!id || !kind || !value) continue;
      const list = out.get(id) ?? [];
      if (!list.some((l) => l.kind === kind && l.value === value)) list.push({ kind, value });
      out.set(id, list);
    }
    return out;
  } finally { db.close(); }
}
