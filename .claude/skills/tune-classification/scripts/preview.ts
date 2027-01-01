// 새 분류 규칙을 DB 복사본에 돌려, 확정한 사건에서 옮겨질 사진을 개수로만 보여 준다. 장소·이름은 출력하지 않는다.
//   preview.ts                 미리 보기. 실제 DB 는 읽기만 한다
//   preview.ts --apply <번호>   미리 보기에 나온 그 묶음만 실제로 옮긴다. 대상이 한 장이라도 달라졌으면 번호가 맞지 않아 멈춘다
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { classify, correctTimes } from '../../../../backend/engine/src/index.ts';
import { readChoice, resolvePaths, strategiesOf, withLock } from '../../../../backend/host/src/index.ts';
import { cleanSnapshots, snapshotPrefix } from '../../../../backend/library/src/index.ts';
import { Events, Store, type RuleMove } from '../../../../backend/store/src/index.ts';

type Row = { photo: string; event: string; category: string; status: string; edited: number; confidence: number; reason: string };
type Move = RuleMove & { label: string };
/** 새 사건의 사진 중 이만큼은 지금 사건에 있어야 같은 사건으로 본다. */
const SAME_EVENT = 0.5;
const [flag, wanted] = process.argv.slice(2);
if (flag !== undefined && (flag !== '--apply' || !/^[0-9a-f]{8}$/.test(wanted ?? ''))) throw new Error('사용법: preview.ts [--apply <미리 보기의 번호>]');
const paths = resolvePaths();
if (!existsSync(paths.databaseFile)) throw new Error('DB 가 없습니다.');
const { classifier, layout } = await onCopy((events) => strategiesOf(events.store, readChoice(events.store)));

async function copy(to: string): Promise<void> {
  const db = new DatabaseSync(paths.databaseFile, { readOnly: true });
  try { await backup(db, to); chmodSync(to, 0o600); } finally { db.close(); }
}
/** 강제로 꺼져도 앱이 다음에 지우도록 보관함 복사본과 같은 이름을 쓴다. */
async function onCopy<T>(work: (events: Events) => T): Promise<T> {
  const dir = mkdtempSync(snapshotPrefix());
  try {
    await copy(join(dir, 'copy.db'));
    const store = new Store(join(dir, 'copy.db'));
    try { await correctTimes(store); return work(new Events(store, strategiesOf(store, readChoice(store)).layout)); } finally { store.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const assigned = ({ store }: Events) => store.db.prepare(`SELECT ep.photo_id photo, e.event_id event, e.category, e.status, e.edited, ep.confidence, ep.reason
  FROM event_photos ep JOIN events e USING (event_id) JOIN photos p USING (photo_id) WHERE p.missing_since IS NULL`).all() as unknown as Row[];

/** 새 규칙이 만든 사건과 사진이 가장 많이 겹치는 지금 사건을 같은 사건으로 본다. */
function findMoves(events: Events): { moves: Move[]; skipped: Map<string, number> } {
  const before = new Map(assigned(events).map((r) => [r.photo, r])), moves: Move[] = [], skipped = new Map<string, number>();
  events.store.db.exec('DELETE FROM events'); // 복사본이라 확정한 것까지 지우고 처음부터 묶는다.
  classify(events, classifier);
  for (const rows of Map.groupBy(assigned(events), (r) => r.event).values()) {
    const category = rows[0]!.category, votes = Map.groupBy(rows.flatMap((r) => before.get(r.photo) ?? []).filter((b) => b.category === category), (b) => b.event);
    const same = [...votes.values()].sort((a, b) => b.length - a.length)[0], home = same && same.length >= rows.length * SAME_EVENT ? same[0] : undefined;
    for (const r of rows) {
      const now = before.get(r.photo);
      if (!now || now.category === category) continue; // 같은 분류 안의 이동(월별로 나뉜 일상 등)은 보지 않는다.
      const why = !home ? '맞는 사건이 없음' : [now, home].some((e) => e.edited || e.status !== 'confirmed') ? '사용자가 고쳤거나 확정하지 않은 사건' : null;
      if (why) skipped.set(why, (skipped.get(why) ?? 0) + 1);
      else moves.push({ photoId: r.photo, from: now.event, to: home!.event, confidence: r.confidence, reason: r.reason, label: `${now.category} → ${category} | ${r.reason}` });
    }
  }
  return { moves, skipped };
}
const idOf = (list: Move[]) => createHash('sha256').update(JSON.stringify([classifier.version, ...list.map((m) => `${m.photoId} ${m.from} ${m.to}`).sort()])).digest('hex').slice(0, 8);
const groupsOf = async () => {
  const { moves, skipped } = await onCopy(findMoves);
  return { skipped, groups: [...Map.groupBy(moves, (m) => m.label)].map(([label, list]) => ({ label, list, id: idOf(list) })) };
};

cleanSnapshots();
if (flag === undefined) {
  const { groups, skipped } = await groupsOf();
  console.log(`${classifier.version}: 확정한 사건에서 옮길 수 있는 사진 ${groups.reduce((n, g) => n + g.list.length, 0)}장`);
  for (const g of groups) {
    const effect = await onCopy((events) => {
      const count = () => [...events.newAlbums().values()].reduce((n, ids) => n + ids.length, 0), added = count(), stale = events.staleAlbums();
      try { events.adopt(g.list, classifier.version); } catch (e) { return (e as Error).message; }
      return `사진 앱에 새로 넣을 항목 ${count() - added}개, 옛 구성이 남는 앨범 ${events.staleAlbums() - stale}개`;
    });
    console.log(`  [${g.id}] ${g.list.length}장  ${g.label}\n             ${effect}`);
  }
  for (const [why, n] of skipped) console.log(`  건너뜀 ${n}장  ${why}`);
} else await withLock(paths.lockFile, async () => {
  const group = (await groupsOf()).groups.find((g) => g.id === wanted);
  if (!group) throw new Error('미리 본 것과 달라졌습니다. 다시 미리 보세요.');
  const saved = join(paths.databaseDir, `photo_organizer.before-${classifier.version}-${Date.now()}.db`);
  await copy(saved);
  const store = new Store(paths.databaseFile);
  try { new Events(store, layout).adopt(group.list, classifier.version); } finally { store.close(); }
  console.log(`${group.list.length}장을 옮겼습니다. 백업: Database/${basename(saved)}\n사진 앱과 폴더에는 '새 사진 동기화' 를 승인해야 반영됩니다.`);
});
