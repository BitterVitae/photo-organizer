<script lang="ts">
  import type { PhotoItem } from '@photo-organizer/api';
  import type { PhotoClient, PhotoFilter } from '@photo-organizer/api/commands';
  import { onMount } from 'svelte';
  import Thumbnail from './Thumbnail.svelte';
  /** selected 를 넘기면 사진을 눌러 고를 수 있다. */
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
  const days = $derived(Object.entries(Object.groupBy(items, (i) => i.capturedLocal?.slice(0, 10) ?? '날짜 없음')));
</script>

<h2 class="mb-4 text-lg font-semibold">{title} <span class="muted text-sm font-normal">{total?.toLocaleString() ?? ''}</span></h2>
{#each days as [day, photos] (day)}
  <section class="mb-5">
    <h3 class="mb-2 text-sm font-medium">{day}{#if selected}<button class="muted ml-2 cursor-pointer text-xs underline" onclick={() => toggleDay((photos ?? []).map((p) => p.id))}>이 날짜 고르기</button>{/if}</h3>
    <div class="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
      {#each photos ?? [] as photo (photo.id)}
        {#if selected}<button class="cursor-pointer rounded-md {selected.includes(photo.id) ? 'outline-3 outline-blue-600' : ''}" aria-pressed={selected.includes(photo.id)} onclick={() => toggle(photo.id)}><Thumbnail {client} {photo} /></button>
        {:else}<Thumbnail {client} {photo} />{/if}
      {/each}
    </div>
  </section>
{/each}
{#if total === 0}<p class="muted text-sm">사진이 없습니다.</p>{/if}
{#if total !== null && offset < total}<button class="btn" disabled={loading} onclick={more}>더 보기</button>{/if}
