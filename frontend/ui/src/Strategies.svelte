<script lang="ts">
  import type { CustomStrategy, StrategyChoice, StrategyOptions } from '@photo-organizer/api';
  import { locale, t } from '@photo-organizer/foundation';
  import { untrack } from 'svelte';
  import CustomStrategyForm from './CustomStrategy.svelte';
  import type { Call } from './types.ts';
  let { busy, revision, run, call }: { busy: boolean; revision: number; run: Call; call: Call } = $props();

  let options = $state<StrategyOptions | null>(null);
  let draft = $state<StrategyChoice | null>(null);
  /** 만들고 있는 것. from 은 바탕으로 삼은 것이다. */
  let making = $state<{ kind: CustomStrategy['kind']; from: CustomStrategy | null } | null>(null);
  const KINDS = ['classifier', 'layout'] as const;
  /** 고르다 만 것은 지키고, 손대지 않은 쪽은 다른 프로그램에서 바꾼 값을 따른다. 없어진 것을 고르고 있었으면 지금 쓰는 것으로 돌아간다. */
  async function reload() {
    const next = await call('getStrategies', {});
    if (!next) return;
    const picked = { ...next.current };
    for (const kind of KINDS) if (draft && options && draft[kind] !== options.current[kind] && next[`${kind}s`].some((x) => x.id === draft![kind])) picked[kind] = draft[kind];
    options = next; draft = picked;
  }
  async function saved(kind: CustomStrategy['kind'], id: string) { making = null; await reload(); if (draft) draft[kind] = id; }
  async function remove(id: string) { await run('deleteStrategy', { id }); await reload(); }
  /** 확정한 사건도 다시 묶을지. 한 번 쓰면 꺼진다. */
  let regroup = $state(false);
  let moved = $state(false);
  /** 누르는 순간 보고 있던 것만 보낸다. 그사이 다른 곳에서 바꿨으면 다시 고르게 한다. */
  async function apply() {
    const seen = JSON.stringify(draft);
    await reload();
    moved = JSON.stringify(draft) !== seen;
    if (!moved && draft && (changed || regroup)) await run('setStrategies', { ...draft, regroup });
    regroup = false;
  }
  // 바꾸는 일은 확인 창에서 끝나므로, 끝난 뒤(revision) 저장된 값을 다시 읽는다.
  $effect(() => { void revision; untrack(() => void reload()); });
  const groups = $derived(options ? [
    { key: 'classifier', title: t`사진 묶기`, items: options.classifiers }, { key: 'layout', title: t`앨범과 폴더 구성`, items: options.layouts },
  ] as const : []);
  const changed = $derived(options !== null && draft !== null && (options.lost || draft.classifier !== options.current.classifier || draft.layout !== options.current.layout));
</script>

<h3 class="font-medium">{t`정리 방식`}</h3>
<p class="muted mb-4 text-body">{t`새 사진 동기화와 예약 실행이 모두 여기서 고른 방식을 따릅니다.`}</p>
{#if options?.lost}<p class="mb-4 text-warn">{t`저장된 정리 방식을 읽을 수 없습니다. 아래에서 다시 골라 주세요.`}</p>{/if}
{#if draft}
  {#each groups as group (group.key)}
    <fieldset class="mb-5">
      <legend class="mb-2 font-medium">{group.title}</legend>
      <div class="grid gap-3 lg:grid-cols-2">
        {#each group.items as item (item.id)}
          <div class="card {draft[group.key] === item.id ? 'border-accent' : ''}">
          <label class="flex cursor-pointer items-start gap-3 text-body">
            <input type="radio" class="mt-0.5 size-4 shrink-0 accent-accent" name={group.key} checked={draft[group.key] === item.id} onchange={() => { if (draft) draft[group.key] = item.id; }} />
            <span class="min-w-0">
              <span class="block font-medium">{item.name}</span>
              <span class="muted block break-words whitespace-pre-line">{item.note}</span>
              {#each item.examples as path (path)}<code class="mt-1 block font-sans text-small break-all text-faint">{path}</code>{/each}
            </span>
          </label>
          {#if item.custom}
            <div class="mt-2 flex gap-2 pl-7">
              <button type="button" class="btn" aria-label={t`${item.name} 고쳐서 새로 만들기`} onclick={() => (making = { kind: group.key, from: item.custom })}>{t`고쳐서 새로 만들기`}</button>
              <button type="button" class="btn" aria-label={t`${item.name} 삭제`} disabled={busy || options?.current[group.key] === item.id} title={options?.current[group.key] === item.id ? t`지금 쓰는 방식은 지울 수 없습니다.` : undefined} onclick={() => remove(item.id)}>{t`삭제`}</button>
            </div>
          {/if}
          </div>
        {/each}
      </div>
      {#if making?.kind === group.key}
        {#key making}<CustomStrategyForm kind={making.kind} from={making.from} {revision} call={run} onSaved={(id) => saved(group.key, id)} onClose={() => (making = null)} />{/key}
      {:else}<button type="button" class="btn mt-3" onclick={() => (making = { kind: group.key, from: null })}>{t`직접 만들기`}</button>{/if}
    </fieldset>
  {/each}
  {#if options?.regroupable}
    <label class="mb-3 flex w-fit cursor-pointer items-start gap-2"><input type="checkbox" class="mt-0.5 size-4 accent-accent" bind:checked={regroup} />
      <span><span class="block font-medium">{t`이미 확정한 사건 ${options.regroupable.toLocaleString(locale())}개도 다시 묶기`}</span><span class="muted block">{t`켜지 않으면 아직 확정하지 않은 사진에만 적용됩니다. 직접 고친 사건은 언제나 그대로 둡니다.`}</span></span></label>
  {/if}
  {#if moved}<p class="mb-2 text-warn">{t`그사이 정리 방식이 바뀌었습니다. 고른 것을 확인하고 다시 눌러 주세요.`}</p>{/if}
  <div class="flex items-center gap-3">
    <button class="btn btn-primary" disabled={busy || (!changed && !regroup)} onclick={apply}>{t`이 방식으로 바꾸기`}</button>
    <p class="muted text-body">{t`구성을 바꾸면 다음 동기화 때 새 앨범이 생기고 이전 앨범은 그대로 남습니다.`}</p>
  </div>
{/if}
