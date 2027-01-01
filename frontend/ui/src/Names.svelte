<script lang="ts">
  import type { NameOptions } from '@photo-organizer/api';
  import { LIMITS, t } from '@photo-organizer/foundation';
  import { untrack } from 'svelte';
  import type { Call } from './types.ts';
  /** 카테고리와 사진 내용의 이름을 사용자가 정한다. 비우면 기본 이름이다. */
  let { busy, revision, run, call }: { busy: boolean; revision: number; run: Call; call: Call } = $props();

  let options = $state<NameOptions | null>(null);
  let draft = $state<Record<string, string>>({});
  let inAlbums = $state(false);
  /** 고친 것만 보낸다. 다른 창에서 바꾼 이름을 되돌리지 않는다. */
  const edited = $derived(Object.fromEntries((options?.items ?? []).filter((x) => (draft[x.key] ?? '').trim() !== (x.name ?? '')).map((x) => [x.key, draft[x.key]!.trim()])));
  const changed = $derived(options !== null && (options.lost || inAlbums !== options.inAlbums || Object.keys(edited).length > 0));
  /** 적던 것은 지키고, 손대지 않은 칸만 저장된 값을 따른다. */
  async function reload() {
    const next = await call('getNames', {});
    if (!next) return;
    const before = new Map(options?.items.map((x) => [x.key, x.name ?? '']));
    for (const x of next.items) if ((draft[x.key] ?? '').trim() === (before.get(x.key) ?? '')) draft[x.key] = x.name ?? '';
    if (!options || inAlbums === options.inAlbums) inAlbums = next.inAlbums;
    options = next;
  }
  $effect(() => { void revision; untrack(() => void reload()); });
  /** 이미 이모지가 있는 이름은 그대로 둔다. */
  function decorate() {
    for (const { key, base, emoji } of options?.items ?? []) { const now = draft[key]?.trim() || base, next = `${emoji} ${now}`; if (emoji && next.length <= LIMITS.categoryName && !/\p{Extended_Pictographic}/u.test(now)) draft[key] = next; }
  }
  const groups = $derived(options ? [{ title: t`카테고리`, items: options.items.filter((x) => !x.theme) }, { title: t`사진 내용`, items: options.items.filter((x) => x.theme) }] : []);
</script>

<h3 class="font-medium">{t`이름 꾸미기`}</h3>
<p class="muted mb-3">{t`보이는 이름만 바뀌고 분류는 그대로입니다. 비워 두면 기본 이름을 씁니다. 이모지는 ⌃⌘스페이스로 넣을 수 있습니다.`}</p>
{#if options}
  {#if options.lost}<p class="mb-3 text-warn">{t`저장된 이름을 읽을 수 없습니다. 이름을 확인하고 다시 저장해 주세요.`}</p>{/if}
  <div class="mb-4 flex gap-2">
    <button type="button" class="btn" onclick={decorate}>{t`추천 이모지 붙이기`}</button>
    <button type="button" class="btn" onclick={() => { for (const key of Object.keys(draft)) draft[key] = ''; }}>{t`모두 기본 이름으로`}</button>
  </div>
  {#each groups as group (group.title)}
    <fieldset class="mb-4">
      <legend class="mb-2 font-medium">{group.title}</legend>
      <div class="grid gap-x-6 gap-y-2 lg:grid-cols-2">
        {#each group.items as x (x.key)}
          <label class="flex items-center gap-3"><span class="muted w-32 shrink-0 truncate" title={x.base}>{x.base}</span>
            <input class="field min-w-0 flex-1" maxlength={LIMITS.categoryName} placeholder={x.emoji ? `${x.emoji} ${x.base}` : x.base} bind:value={draft[x.key]} /></label>
        {/each}
      </div>
    </fieldset>
  {/each}
  <label class="mb-3 flex w-fit cursor-pointer items-start gap-2"><input type="checkbox" class="mt-0.5 size-4 accent-accent" bind:checked={inAlbums} />
    <span><span class="block font-medium">{t`사진 앱 앨범과 폴더 이름에도 쓰기`}</span><span class="muted block">{t`끄면 이 앱의 화면에서만 씁니다. 켜면 다음 동기화 때 새 이름의 앨범이 생기고, 전에 만든 앨범은 그대로 남습니다.`}</span></span></label>
  <button class="btn btn-primary" disabled={busy || !changed} onclick={() => run('setNames', { names: edited, inAlbums })}>{t`이름 모두 저장`}</button>
{/if}
