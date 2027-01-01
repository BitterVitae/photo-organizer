import type { AlbumInfo } from './types.ts';

export type AlbumLeaf = AlbumInfo & { kind: 'album'; name: string };
export type AlbumFolder = { kind: 'folder'; name: string; path: string; children: (AlbumFolder | AlbumLeaf)[] };

/** '연도/카테고리/앨범' 경로를 사진 앱과 같은 폴더 트리로 되돌린다. 받은 순서를 지킨다. 이름의 ':' 은 사진 앱에서 '/' 였다. */
export function albumTree(albums: AlbumInfo[]): AlbumFolder {
  const root: AlbumFolder = { kind: 'folder', name: '', path: '', children: [] }, made = new Map([['', root]]);
  const split = (path: string) => { const at = path.lastIndexOf('/'); return { parent: path.slice(0, Math.max(at, 0)), name: path.slice(at + 1).replaceAll(':', '/') }; };
  const folder = (path: string): AlbumFolder => {
    const known = made.get(path);
    if (known) return known;
    const { parent, name } = split(path), node: AlbumFolder = { kind: 'folder', name, path, children: [] };
    made.set(path, node);
    folder(parent).children.push(node);
    return node;
  };
  for (const album of albums) { const { parent, name } = split(album.path); folder(parent).children.push({ kind: 'album', ...album, name }); }
  return root;
}
