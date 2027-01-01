import { randomUUID } from 'node:crypto';
import { CUSTOM_STRATEGY, type CustomStrategy } from '@photo-organizer/api';
import { t } from '@photo-organizer/foundation';
import type { Store } from './store.ts';

/** 사용자가 만든 정리 방식. 만든 순서대로다. 더 새 버전이 저장해 읽을 수 없는 것은 뺀다. */
export function readCustom(store: Store): Map<string, CustomStrategy> {
  const rows = store.db.prepare('SELECT strategy_id id, kind, name, rule FROM custom_strategies ORDER BY created_at, strategy_id').all() as Record<'id' | 'kind' | 'name' | 'rule', string>[];
  return new Map(rows.flatMap(({ id, kind, name, rule }) => {
    // 하나를 읽지 못해도 나머지와 프로그램은 써야 한다.
    try { return [[id, CUSTOM_STRATEGY.parse({ kind, name, rule: JSON.parse(rule) })] as const]; } catch { return []; }
  }));
}
export function addCustom(store: Store, strategy: CustomStrategy, now = new Date()): { id: string } {
  const { kind, name, rule } = strategy;
  return store.transaction(() => {
    const known = store.db.prepare('SELECT 1 FROM categories WHERE code=?');
    if (strategy.kind === 'classifier' && !strategy.rule.steps.every((x) => x.use !== 'rule' || known.get(x.category))) throw new Error(t`없는 카테고리입니다.`);
    if (store.db.prepare('SELECT 1 FROM custom_strategies WHERE kind=? AND name=?').get(kind, name)) throw new Error(t`같은 이름의 정리 방식이 있습니다.`);
    const id = randomUUID();
    store.db.prepare('INSERT INTO custom_strategies VALUES (?,?,?,?,?)').run(id, kind, name, JSON.stringify(rule), now.toISOString());
    return { id };
  });
}
/** 쓰고 있는 것을 지우면 기본 구성으로 돌아가 앨범이 새로 생기므로 막는다. */
export function deleteCustom(store: Store, id: string): void {
  store.transaction(() => {
    if (store.text('classifier') === id || store.text('layout') === id) throw new Error(t`지금 쓰는 정리 방식은 지울 수 없습니다. 다른 방식으로 바꾼 뒤 지우세요.`);
    if (!store.db.prepare('DELETE FROM custom_strategies WHERE strategy_id=?').run(id).changes) throw new Error(t`없는 정리 방식입니다.`);
  });
}
