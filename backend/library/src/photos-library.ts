import { constants } from 'node:fs';
import { access, copyFile, mkdtemp, open, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LABEL_CATEGORIES, LIBRARY, c, t } from '@photo-organizer/foundation';
import type { Setup } from '@photo-organizer/api';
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

export type Inspection = Pick<Setup, 'library' | 'photos' | 'cloud'>;
export class PhotosLibrarySource implements PhotoSource {
  readonly library: string;
  constructor(library: string) { this.library = library; }

  async read(): Promise<SourceLibrary> {
    const dir = await mkdtemp(snapshotPrefix());
    try {
      const main = await this.#snapshot(LIBRARY.mainDb, dir, 'main.sqlite');
      if (!main) throw new Error(t`사진 보관함 DB 를 읽을 수 없습니다: ${this.library} 환경설정의 '연결 확인' 에서 이유를 볼 수 있습니다.`);
      const search = await this.#snapshot(LIBRARY.searchDb, dir, 'search.sqlite');
      const labels = search ? readLabels(search) : new Map<string, Label[]>();
      const db = new DatabaseSync(main);
      try {
        const check = db.prepare('PRAGMA quick_check').get() as Row;
        if (Object.values(check)[0] !== 'ok') throw new Error(t`보관함 DB 복사본이 온전하지 않습니다. 다시 실행하세요.`);
        const out: SourceAsset[] = [];
        for (const row of db.prepare(ASSET_SQL).all() as Row[]) out.push(await this.#toAsset(row, labels));
        return { assets: out, ...readAlbums(db), albumIds: readAlbumIds(db), albumItems: readAlbumItems(db) };
      } finally { db.close(); }
    } finally { await rm(dir, { recursive: true, force: true }); }
  }

  /** 읽을 수 있는지와 사진 수, iCloud 에 올라간 사진이 있는지만 본다. 권한이 정해지지 않았으면 여는 순간 macOS 가 묻는다. */
  async inspect(): Promise<Inspection> {
    const failed = (library: Inspection['library']): Inspection => ({ library, photos: 0, cloud: 'unknown' });
    try { await (await open(join(this.library, LIBRARY.mainDb), 'r')).close(); }
    catch (e) { return failed(['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '') ? 'missing' : 'denied'); }
    const dir = await mkdtemp(snapshotPrefix());
    try {
      const main = await this.#snapshot(LIBRARY.mainDb, dir, 'main.sqlite');
      if (!main) return failed('denied');
      const db = new DatabaseSync(main), visible = 'FROM ZASSET WHERE ZTRASHEDSTATE = 0 AND ZHIDDEN = 0';
      try {
        const { n } = db.prepare(`SELECT COUNT(*) n ${visible}`).get() as { n: number };
        // macOS 버전에 따라 이 칸이 없을 수 있다.
        const cloud = ((): Inspection['cloud'] => { try { return n === 0 ? 'unknown' : db.prepare(`SELECT 1 ${visible} AND ZCLOUDLOCALSTATE = ${LIBRARY.cloudSynced} LIMIT 1`).get() ? 'on' : 'none'; } catch { return 'unknown'; } })();
        return { library: 'ok', photos: n, cloud };
      } finally { db.close(); }
    } catch { return failed('broken'); } finally { await rm(dir, { recursive: true, force: true }); }
  }

  /** 원본 DB 를 직접 열면 -shm 이 바뀔 수 있어 복사본만 연다. */
  async #snapshot(relative: string, dir: string, name: string): Promise<string | null> {
    const from = join(this.library, relative);
    if (!(await exists(from))) return null;
    try { for (const s of LIBRARY.sidecars) if (await exists(from + s)) await copyFile(from + s, join(dir, name + s)); }
    // macOS 가 권한을 막으면 있는 것은 보여도 읽지 못할 수 있다.
    catch (e) { if (['EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) return null; throw e; }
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
  return name === '' ? c`이름 없음` : name.replace(/^\.+/, (dots) => '_'.repeat(dots.length));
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

function readAlbums(db: DatabaseSync): Pick<SourceLibrary, 'albums' | 'otherAlbums' | 'albumPaths'> {
  const j = albumJoin(db);
  const members = db.prepare(`SELECT a.ZUUID id FROM ${j.table} j JOIN ZASSET a ON a.Z_PK=j.${j.asset}
    WHERE j.${j.album}=? AND a.ZTRASHEDSTATE=0 AND a.ZHIDDEN=0`);
  const node = `g.Z_PK id, g.ZKIND kind, g.ZTITLE title, CASE WHEN up.ZCUSTOMSORTKEY=${LIBRARY.sortByCreated} THEN g.ZCREATIONDATE*IIF(up.ZCUSTOMSORTASCENDING=0,-1,1) ELSE g.Z_FOK_PARENTFOLDER END place
    FROM ZGENERICALBUM g LEFT JOIN ZGENERICALBUM up ON up.Z_PK=g.ZPARENTFOLDER`, kinds = [LIBRARY.folderKind, LIBRARY.albumKind];
  const tops = db.prepare(`SELECT ${node}
    WHERE g.ZKIND IN (?,?) AND g.ZTRASHEDSTATE=0 AND (up.Z_PK IS NULL OR up.ZKIND=?) ORDER BY g.Z_PK`).all(...kinds, LIBRARY.rootFolderKind) as Row[];
  const children = db.prepare(`SELECT ${node} WHERE g.ZPARENTFOLDER=? AND g.ZTRASHEDSTATE=0 AND g.ZKIND IN (?,?) ORDER BY g.Z_PK`);
  // Mac 의 기본 디스크는 대소문자를 구분하지 않는다. 철자만 다른 앨범은 먼저 만든 이름의 폴더 하나로 합친다.
  const spelling = new Map<string, string>();
  /** 앨범마다 맨 위부터의 자리. 사진 앱은 폴더와 앨범을 한 순서로 섞어 놓는다. */
  const places = new Map<string, number[]>();
  const walk = (nodes: Row[], parent: string, above: number[], out: Map<string, AlbumEntry>) => {
    for (const n of nodes) {
      const wanted = parent + folderName(text(n.title)), key = folderKey(wanted), albumPath = spelling.get(key) ?? wanted, place = [...above, Number(n.place), Number(n.id)];
      spelling.set(key, albumPath);
      if (n.kind === LIBRARY.folderKind) { walk(children.all(Number(n.id), ...kinds) as Row[], `${albumPath}/`, place, out); continue; }
      if (!places.has(albumPath)) places.set(albumPath, place);
      for (const m of members.all(Number(n.id)) as Row[]) out.set(`${m.id} ${albumPath}`, { photoId: String(m.id), albumPath });
    }
  };
  const isYear = (r: Row) => r.kind === LIBRARY.folderKind && LIBRARY.yearFolder.test(text(r.title) ?? '');
  const years = tops.filter(isYear), inYears = new Map<string, AlbumEntry>(), others = new Map<string, AlbumEntry>();
  walk(years, '', [], inYears);
  walk(tops.filter((r) => !isYear(r)), '', [], others);
  const byPlace = (a: number[], b: number[]) => { const i = a.findIndex((x, at) => x !== b[at]); return i < 0 ? 0 : a[i]! - (b[i] ?? 0); };
  return {
    albums: years.length ? [...inYears.values()] : null, otherAlbums: [...others.values()],
    albumPaths: [...places].sort(([, a], [, b]) => byPlace(a, b)).map(([path]) => path),
  };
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
