import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crc32, deflateSync } from 'node:zlib';
import { LIBRARY } from '@photo-organizer/foundation';

/** 1x1 PNG. EXIF 없음 */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const id = (n: number) => `${String(n).padStart(8, '0')}-AAAA-4BBB-8CCC-DDDDDDDDDDDD`;

/** 단색 정사각형 PNG */
export function colorPng(size: number, rgb: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.from([0, ...Array.from({ length: size }, () => rgb).flat()]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

export type FakeAsset = { n: number; utc: string; tz?: number; lat?: number; lon?: number; local?: boolean; hidden?: boolean; /** 동영상 없이 스틸만 있는 라이브 포토 */ live?: boolean; trashed?: boolean; labels?: [number, string][]; albums?: string[] };

export class FakeLibrary {
  readonly root = mkdtempSync(join(tmpdir(), 'fake-library-'));
  constructor(assets: FakeAsset[], options: { thumbnails?: boolean } = {}) {
    const main = join(this.root, LIBRARY.mainDb), search = join(this.root, LIBRARY.searchDb);
    mkdirSync(dirname(search), { recursive: true });
    const db = new DatabaseSync(main);
    db.exec(`CREATE TABLE ZASSET (Z_PK INTEGER PRIMARY KEY, ZUUID, ZDIRECTORY, ZFILENAME, ZKIND, ZKINDSUBTYPE, ZISDETECTEDSCREENSHOT,
        ZDATECREATED, ZLATITUDE, ZLONGITUDE, ZWIDTH, ZHEIGHT, ZTRASHEDSTATE, ZHIDDEN);
      CREATE TABLE ZADDITIONALASSETATTRIBUTES (ZASSET, ZTIMEZONEOFFSET, ZORIGINALFILENAME, ZIMPORTEDBYBUNDLEIDENTIFIER, ZORIGINALFILESIZE);
      CREATE TABLE ZEXTENDEDATTRIBUTES (ZASSET, ZCAMERAMAKE, ZCAMERAMODEL);
      CREATE TABLE ZGENERICALBUM (Z_PK INTEGER PRIMARY KEY, ZUUID, ZKIND, ZTITLE, ZPARENTFOLDER, Z_FOK_PARENTFOLDER, ZCREATIONDATE, ZCUSTOMSORTKEY DEFAULT 0, ZCUSTOMSORTASCENDING DEFAULT 1, ZTRASHEDSTATE DEFAULT 0);
      CREATE TABLE Z_PRIMARYKEY (Z_ENT, Z_NAME); INSERT INTO Z_PRIMARYKEY VALUES (30,'Album'),(3,'Asset');
      CREATE TABLE Z_30ASSETS (Z_30ALBUMS, Z_3ASSETS);`);
    const idx = new DatabaseSync(search);
    idx.exec('CREATE TABLE groups (category, content_string); CREATE TABLE assets (uuid_0, uuid_1); CREATE TABLE ga (groupid, assetid);');
    for (const a of assets) {
      const uuid = id(a.n), file = `${uuid}.png`;
      db.prepare('INSERT INTO ZASSET VALUES (?,?,?,?,0,?,0,?,?,?,1,1,?,?)').run(a.n, uuid, '0', file, a.live ? LIBRARY.subtypeLivePhoto : 0,
        Date.parse(a.utc) / 1000 - LIBRARY.epochOffsetSeconds, a.lat ?? -180, a.lon ?? -180, Number(a.trashed ?? false), Number(a.hidden ?? false));
      db.prepare('INSERT INTO ZADDITIONALASSETATTRIBUTES VALUES (?,?,?,?,?)').run(a.n, a.tz ?? 32400, `IMG_${a.n}.PNG`, LIBRARY.cameraBundleId, PNG.length);
      if (a.local !== false) this.writeOriginal(a.n);
      if (options.thumbnails) this.writeThumbnail(a.n);
      const raw = Buffer.from(uuid.replaceAll('-', ''), 'hex');
      const asset = idx.prepare('INSERT INTO assets VALUES (?,?)').run(raw.readBigInt64LE(0), raw.readBigInt64LE(8)).lastInsertRowid;
      for (const [cat, s] of a.labels ?? [])
        idx.prepare('INSERT INTO ga VALUES (?,?)').run(idx.prepare('INSERT INTO groups VALUES (?,?)').run(cat, s).lastInsertRowid, asset);
    }
    db.exec(`ALTER TABLE ZASSET ADD COLUMN ZCLOUDLOCALSTATE DEFAULT ${LIBRARY.cloudSynced}`);
    db.close(); idx.close();
    this.setAlbums(Object.fromEntries(assets.map((a) => [a.n, a.albums ?? []])));
  }
  /** iCloud 사진을 켠 적이 없는 보관함으로 만든다. */
  neverSynced(): void { const db = new DatabaseSync(join(this.root, LIBRARY.mainDb)); db.exec('UPDATE ZASSET SET ZCLOUDLOCALSTATE=0'); db.close(); }
  /** 앨범을 통째로 다시 만든다. 경로는 '2024/앨범' 꼴이다. inside 를 주면 그 폴더 안에 넣는다. */
  setAlbums(byPhoto: Record<number, string[]>, inside: string[] = []): void {
    const db = new DatabaseSync(join(this.root, LIBRARY.mainDb));
    db.exec('DELETE FROM ZGENERICALBUM; DELETE FROM Z_30ASSETS');
    const ids = new Map<string, number>();
    const node = (path: string[], kind: number): number => {
      const key = path.join('/'), known = ids.get(key);
      if (known) return known;
      const parent = path.length > 1 ? node(path.slice(0, -1), LIBRARY.folderKind) : null;
      const made = Number(db.prepare('INSERT INTO ZGENERICALBUM (ZUUID, ZKIND, ZTITLE, ZPARENTFOLDER, Z_FOK_PARENTFOLDER, ZCREATIONDATE) VALUES (?,?,?,?,?,?)').run(`album:${key}`, kind, path.at(-1)!, parent, (ids.size + 1) * 1024, ids.size).lastInsertRowid);
      ids.set(key, made);
      return made;
    };
    for (const [n, albums] of Object.entries(byPhoto)) for (const a of albums)
      db.prepare('INSERT INTO Z_30ASSETS VALUES (?,?)').run(node([...inside, ...a.split('/')], LIBRARY.albumKind), Number(n));
    db.close();
  }
  /** 사진 앱에서 맨 앞으로 끌어 놓은 것처럼 순서만 바꾼다. */
  moveAlbumFirst(path: string): void {
    const db = new DatabaseSync(join(this.root, LIBRARY.mainDb));
    db.prepare('UPDATE ZGENERICALBUM SET Z_FOK_PARENTFOLDER=(SELECT MIN(Z_FOK_PARENTFOLDER) FROM ZGENERICALBUM)-1 WHERE ZUUID=?').run(`album:${path}`); db.close();
  }
  /** 사진 앱에서 폴더를 '만든 순서'로 정렬한 것처럼 바꾼다. */
  sortByCreated(folder: string): void {
    const db = new DatabaseSync(join(this.root, LIBRARY.mainDb));
    db.prepare('UPDATE ZGENERICALBUM SET ZCUSTOMSORTKEY=? WHERE ZUUID=?').run(LIBRARY.sortByCreated, `album:${folder}`); db.close();
  }
  addEmptyAlbum(title: string): void {
    const db = new DatabaseSync(join(this.root, LIBRARY.mainDb));
    db.prepare('INSERT INTO ZGENERICALBUM (ZUUID, ZKIND, ZTITLE, Z_FOK_PARENTFOLDER) VALUES (?,?,?,?)').run(`album:${title}`, LIBRARY.albumKind, title, 1e9); db.close();
  }
  hide(n: number): void {
    const db = new DatabaseSync(join(this.root, LIBRARY.mainDb));
    db.prepare('UPDATE ZASSET SET ZHIDDEN=1 WHERE Z_PK=?').run(n); db.close();
  }
  path(n: number): string { return join(this.root, LIBRARY.originals, '0', `${id(n)}.png`); }
  writeOriginal(n: number, data: Buffer = PNG): void {
    mkdirSync(dirname(this.path(n)), { recursive: true });
    writeFileSync(this.path(n), data);
  }
  writeThumbnail(n: number): void {
    const [dir, suffix] = LIBRARY.thumbnails[0];
    mkdirSync(join(this.root, dir, '0'), { recursive: true });
    writeFileSync(join(this.root, dir, '0', id(n) + suffix), colorPng(64, [(n * 47) % 256, (n * 91) % 256, (n * 139) % 256]));
  }
  removeOriginal(n: number): void { rmSync(this.path(n)); }
  /** 모든 파일의 내용·수정 시각 지문. 프로그램이 원본을 건드렸는지 확인할 때 쓴다. */
  fingerprint(): string {
    const h = createHash('sha256');
    for (const f of (readdirSync(this.root, { recursive: true }) as string[]).sort()) {
      const p = join(this.root, f), s = statSync(p);
      h.update(`${f}|${s.mtimeMs}|`); if (s.isFile()) h.update(readFileSync(p));
    }
    return h.digest('hex');
  }
  dispose(): void { rmSync(this.root, { recursive: true, force: true }); }
}
