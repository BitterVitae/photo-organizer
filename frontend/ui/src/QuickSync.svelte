<script lang="ts">
  import type { QuickSync } from '@photo-organizer/api';
  import { QUICK_SYNC_LABEL, QUICK_SYNC_NOTES, QUICK_SYNC_ONLY_MAC } from '@photo-organizer/api/plan';
  import { t } from '@photo-organizer/foundation';
  import type { Call } from './types.ts';
  let { busy, revision, run, call }: { busy: boolean; revision: number; run: Call; call: Call } = $props();

  let quick = $state<QuickSync | null>(null);
  const load = async () => { quick = (await call('getQuickSync', {})) ?? quick; };
  // 승인이 끝나는 순간 저장된 값을 읽는다. 전체 새로고침(revision)을 기다리면 잠깐 꺼진 것으로 보인다.
  $effect(() => { void revision; void busy; void load(); });
  /** 켜는 것은 확인 창에서 승인해야 정해지므로, 누른 표시를 되돌려 두고 저장된 값을 다시 읽는다. */
  async function set(box: HTMLInputElement) {
    const on = box.checked;
    box.checked = !on;
    await run('setQuickSync', { on }); await load();
  }
</script>

{#if quick?.available}
  <label class="flex w-fit cursor-pointer items-center gap-2 font-medium">
    <input type="checkbox" class="size-4 accent-accent" checked={quick.on} disabled={busy && !quick.on} aria-describedby="quick-notes" onchange={(e) => set(e.currentTarget)} />{t(QUICK_SYNC_LABEL)}
  </label>
  <div id="quick-notes" class="muted mt-1 pl-6">{#each QUICK_SYNC_NOTES as text (text)}<p>{t(text)}</p>{/each}</div>
{:else if quick}<p class="muted">{t(QUICK_SYNC_ONLY_MAC)}</p>{/if}
