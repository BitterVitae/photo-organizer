<script lang="ts">
  import type { StrategyOptions } from '@photo-organizer/api';
  import { locale, t } from '@photo-organizer/foundation';
  import { untrack } from 'svelte';
  import { browserStorage } from './browser-storage.ts';
  import type { Call } from './types.ts';
  /** 분류 규칙이나 정리 방식이 바뀐 뒤에도 확정한 사건은 예전 그대로라, 다시 묶을지 먼저 알린다. 묶는 일은 Mac 의 확인 창에서 승인받는다. */
  let { busy, revision, run, call }: { busy: boolean; revision: number; run: Call; call: Call } = $props();
  let options = $state<StrategyOptions | null>(null);
  let dismissed = $state(browserStorage.get('regroupNoticeDismissed'));
  $effect(() => { void revision; untrack(() => void call('getStrategies', {}).then((next) => { if (next) options = next; })); });
  const shown = $derived(options !== null && !options.lost && options.outdated > 0 && dismissed !== options.version);
  /** 누르는 순간 보고 있던 방식으로만 묶는다. 그사이 다른 곳에서 방식을 바꿨으면 보내지 않고 새로 읽은 것을 보여 준다. */
  async function regroup() {
    const seen = options, next = await call('getStrategies', {});
    if (!seen || !next) return;
    options = next;
    if (next.version === seen.version && next.current.classifier === seen.current.classifier && next.current.layout === seen.current.layout && next.outdated > 0) await run('setStrategies', { ...next.current, regroup: true });
  }
  function later() { if (!options) return; dismissed = options.version; browserStorage.set('regroupNoticeDismissed', dismissed); }
</script>

{#if shown && options}
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-selected px-5 py-2 text-body">
    <p class="min-w-0 flex-1"><span class="font-medium">{t`확정한 사건 ${options.outdated.toLocaleString(locale())}개는 지금 정리 방식이 나오기 전에 묶었습니다.`}</span>
      <span class="muted">{t`다시 묶으면 지금 규칙이 적용됩니다. Mac 에서 확인을 받고 DB 를 먼저 백업합니다.`}</span></p>
    <button type="button" class="btn btn-primary" disabled={busy} onclick={regroup}>{t`지금 규칙으로 다시 묶기`}</button>
    <button type="button" class="btn" onclick={later}>{t`나중에`}</button>
  </div>
{/if}
