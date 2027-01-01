<script lang="ts">
  import type { NameItem, NameOptions } from '@photo-organizer/api';
  import { emojiOf, hasEmoji, LIMITS, t, withEmoji } from '@photo-organizer/foundation';
  import { untrack } from 'svelte';
  import AddCategory from './AddCategory.svelte';
  import EmojiPicker from './EmojiPicker.svelte';
  import type { Call } from './types.ts';
  /** 카테고리와 사진 내용의 이름을 사용자가 정한다. 비우면 기본 이름이다. */
  let { busy, revision, run, call, act }: { busy: boolean; revision: number; run: Call; call: Call; act: Call } = $props();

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
  /** 이모지를 고르고 있는 항목 */
  let picking = $state<string | null>(null);
  /** 기본 이름과 같아지면 비워서 기본 이름을 따르게 한다. */
  function pick({ key, base }: NameItem, emoji: string): boolean {
    const next = withEmoji(draft[key]?.trim() || base, emoji);
    if (next.length > LIMITS.categoryName) return false;
    draft[key] = next === base ? '' : next;
    picking = null;
    return true;
  }
  /** 이미 이모지가 있는 이름은 그대로 둔다. */
  function decorate() {
    for (const x of options?.items ?? []) if (x.emoji && !hasEmoji(draft[x.key]?.trim() || x.base)) pick(x, x.emoji);
  }
  const groups = $derived(options ? [{ title: t`카테고리`, own: true, items: options.items.filter((x) => !x.theme) }, { title: t`사진 내용`, own: false, items: options.items.filter((x) => x.theme) }] : []);
</script>

<h3 class="font-medium">{t`이름 꾸미기`}</h3>
<p class="muted mb-3">{t`보이는 이름만 바뀌고 분류는 그대로입니다. 비워 두면 기본 이름을 씁니다. 이름 앞의 단추로 이모지를 고릅니다.`}</p>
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
          {@const emoji = emojiOf(draft[x.key] || x.base)}
          <div class="flex items-center gap-2"><span class="muted w-32 shrink-0 truncate" title={x.base}>{x.base}</span>
            <button type="button" class="btn w-10 shrink-0 px-0" aria-label={t`${x.base} 이모지 고르기`} title={t`이모지 고르기`} aria-expanded={picking === x.key} onclick={() => (picking = picking === x.key ? null : x.key)}>{emoji || '☺'}</button>
            <input class="field min-w-0 flex-1" aria-label={x.base} maxlength={LIMITS.categoryName} placeholder={x.base} bind:value={draft[x.key]} />
            {#if x.added}<button type="button" class="btn shrink-0" disabled={busy} aria-label={t`${x.base} 지우기`} onclick={() => act('deleteCategory', { code: x.key })}>{t`지우기`}</button>{/if}</div>
          {#if picking === x.key}<div class="lg:col-span-2"><EmojiPicker suggested={x.emoji} current={emoji} onPick={(e) => pick(x, e)} onClose={() => (picking = null)} /></div>{/if}
        {/each}
      </div>
      {#if group.own}<div class="mt-3"><AddCategory {busy} {act} />
        <p class="muted mt-1">{t`추가하면 바로 저장됩니다. 사건을 열어 이 카테고리로 바꾸거나, '정리 방식' 의 직접 만들기에서 내 규칙에 고르면 사진이 들어갑니다.`}</p></div>{/if}
    </fieldset>
  {/each}
  <label class="mb-3 flex w-fit cursor-pointer items-start gap-2"><input type="checkbox" class="mt-0.5 size-4 accent-accent" bind:checked={inAlbums} />
    <span><span class="block font-medium">{t`사진 앱 앨범과 폴더 이름에도 쓰기`}</span><span class="muted block">{t`끄면 이 앱의 화면에서만 씁니다. 켜면 다음 동기화 때 새 이름의 앨범이 생기고, 전에 만든 앨범은 그대로 남습니다.`}</span></span></label>
  <button class="btn btn-primary" disabled={busy || !changed} onclick={() => run('setNames', { names: edited, inAlbums })}>{t`이름 모두 저장`}</button>
{/if}
