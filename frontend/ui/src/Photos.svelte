<script lang="ts">
  import { t, locale } from '@photo-organizer/foundation';
  import type { PhotoItem } from '@photo-organizer/api';
  import type { PhotoClient, PhotoFilter } from '@photo-organizer/api/commands';
  import { onMount } from 'svelte';
  import Thumbnail from './Thumbnail.svelte';
  import Viewer from './Viewer.svelte';
  /** 두 번 누르거나 Enter 를 치면 크게 본다. selected 를 넘기면 한 번 눌러 고를 수 있다. */
  let { client, filter, title, onError, selected = $bindable() }: { client: PhotoClient; filter: PhotoFilter; title: string; onError: (message: string) => void; selected?: string[] } = $props();
  const toggle = (id: string) => { selected = selected?.includes(id) ? selected.filter((x) => x !== id) : [...(selected ?? []), id]; };
  function toggleDay(ids: string[]) { const now = selected ?? []; selected = ids.every((id) => now.includes(id)) ? now.filter((id) => !ids.includes(id)) : [...new Set([...now, ...ids])]; }

  let items = $state<PhotoItem[]>([]);
  let total = $state<number | null>(null);
  let loading = $state(false);
  /** 서버에서 받은 개수. 중복을 뺀 items.length 와 다를 수 있다. */
  let offset = $state(0);
  async function more() {
    if (loading) return;
    loading = true;
    const reply = await client.call('listPhotos', { ...filter, offset });
    loading = false;
    if (!reply.ok) return onError(reply.message);
    total = reply.value.total;
    offset += reply.value.items.length;
    // 보는 동안 사진이 추가되면 목록이 밀려 이미 받은 사진이 다시 올 수 있다.
    const seen = new Set(items.map((i) => i.id));
    items.push(...reply.value.items.filter((i) => !seen.has(i.id)));
  }
  onMount(() => void more());
  /** 크게 보는 사진의 순서 */
  let viewing = $state<number | null>(null);
  const view = (id: string) => { viewing = items.findIndex((i) => i.id === id); };
  const key = (e: KeyboardEvent, id: string) => { if (e.key === 'Enter') { e.preventDefault(); view(id); } };
  /** 마지막 사진 다음은 이어서 읽는다. */
  async function step(to: number) { if (to >= items.length) await more(); if (viewing !== null && to < items.length) viewing = to; }
  const days = $derived(Object.entries(Object.groupBy(items, (i) => i.capturedLocal?.slice(0, 10) ?? t`날짜 없음`)));
</script>

<h2 class="mb-4 heading">{title} <span class="muted text-body font-normal">{total?.toLocaleString(locale()) ?? ''}</span></h2>
{#each days as [day, photos] (day)}
  <section class="mb-5">
    <h3 class="mb-2 text-body font-medium">{day}{#if selected}<button class="muted ml-2 cursor-pointer text-caption underline" onclick={() => toggleDay((photos ?? []).map((p) => p.id))}>{t`이 날짜 고르기`}</button>{/if}</h3>
    <div class="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
      {#each photos ?? [] as photo (photo.id)}
        {#if selected}<button class="cursor-pointer rounded-md {selected.includes(photo.id) ? 'outline-3 outline-accent' : ''}" aria-pressed={selected.includes(photo.id)} onclick={() => toggle(photo.id)} ondblclick={() => view(photo.id)} onkeydown={(e) => key(e, photo.id)}><Thumbnail {client} {photo} /></button>
        {:else}<button class="cursor-pointer rounded-md" ondblclick={() => view(photo.id)} onkeydown={(e) => key(e, photo.id)}><Thumbnail {client} {photo} /></button>{/if}
      {/each}
    </div>
  </section>
{/each}
{#if total === 0}<p class="muted text-body">{t`사진이 없습니다.`}</p>{/if}
{#if total !== null && offset < total}<button class="btn" disabled={loading} onclick={more}>{t`더 보기`}</button>{/if}
{#if viewing !== null && items[viewing]}
  {@const at = viewing}
  <Viewer {client} photo={items[at]!} {onError} onThemes={(id, themes) => { const item = items.find((i) => i.id === id); if (item) item.themes = themes; }} onClose={() => (viewing = null)}
    onMove={{ previous: at > 0 ? () => void step(at - 1) : null, next: at + 1 < items.length || (total !== null && offset < total) ? () => void step(at + 1) : null }} />
{/if}
