import assert from 'node:assert/strict';
import { test } from 'node:test';
import { albumTree, type AlbumFolder } from './album.ts';

/** 폴더는 [이름, 안의 것들], 앨범은 이름 */
type Shape = string | [string, Shape[]];
const shape = (f: AlbumFolder): Shape[] => f.children.map((c) => c.kind === 'folder' ? [c.name, shape(c)] : c.name);
const of = (...paths: string[]) => shape(albumTree(paths.map((path) => ({ path, count: 1, mark: 0 }))));

test('앨범 경로를 사진 앱과 같은 폴더 단계로 되돌리고 받은 순서를 지킨다', () => {
  assert.deepEqual(of('2025/등산/설악산', '고른 사진', '2024/직접 만든 앨범', '2024/등산/한라산', '2024/등산/설악산'),
    [['2025', [['등산', ['설악산']]]], '고른 사진', ['2024', ['직접 만든 앨범', ['등산', ['한라산', '설악산']]]]]);
});

test('폴더와 이름이 같은 앨범을 섞지 않고, 이름의 빗금을 되살린다', () => {
  assert.deepEqual(of('2024/여행', '2024/여행/5:6 부산'), [['2024', ['여행', ['여행', ['5/6 부산']]]]]);
});
