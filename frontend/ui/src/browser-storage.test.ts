import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STORAGE } from '@photo-organizer/foundation';
import { BrowserStorage } from './browser-storage.ts';

function fake(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const store = {
    get length() { return map.size; }, key: (i: number) => [...map.keys()][i] ?? null, clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k),
  };
  return { map, open: () => store as Storage };
}
const { sidebarExpanded, gatewayToken } = STORAGE.keys;

test('값마다 정해진 저장소에 쓰고 그대로 읽는다', () => {
  const local = fake(), session = fake();
  const storage = new BrowserStorage({ local: local.open, session: session.open });
  assert.deepEqual(storage.get('sidebarExpanded'), []);
  assert.equal(storage.get('gatewayToken'), '');
  storage.set('sidebarExpanded', ['a', 'b']);
  storage.set('gatewayToken', 'x');
  assert.deepEqual([...local.map.keys()], [sidebarExpanded.name]);
  assert.deepEqual([...session.map.keys()], [gatewayToken.name]);
  assert.deepEqual(storage.get('sidebarExpanded'), ['a', 'b']);
  assert.equal(storage.get('gatewayToken'), 'x');
});

test('이 앱의 옛 값만 지우고 지금 값과 다른 앱의 값은 둔다', () => {
  const local = fake({ 'photo-organizer-open': '["a"]', other: '1', [sidebarExpanded.name]: '["b"]' });
  const session = fake({ 'photo-organizer-token': 'x', 'photo-organizer-more': 'y' });
  const storage = new BrowserStorage({ local: local.open, session: session.open });
  assert.deepEqual([...local.map.keys()], ['other', sidebarExpanded.name]);
  assert.equal(session.map.size, 0);
  assert.deepEqual(storage.get('sidebarExpanded'), ['b']);
});

test('깨진 값이나 막힌 저장소는 기본값으로 읽는다', () => {
  const broken = new BrowserStorage({ local: fake({ [sidebarExpanded.name]: '{' }).open, session: fake({ [gatewayToken.name]: '3' }).open });
  assert.deepEqual(broken.get('sidebarExpanded'), []);
  assert.equal(broken.get('gatewayToken'), '');
  const blocked = () => { throw new Error('blocked'); };
  const storage = new BrowserStorage({ local: blocked, session: blocked });
  storage.set('gatewayToken', 'x');
  assert.equal(storage.get('gatewayToken'), '');
});
