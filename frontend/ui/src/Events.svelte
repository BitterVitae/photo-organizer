<script lang="ts">
  import type { Classification, EventInfo } from '@photo-organizer/api';
  import type { PhotoClient } from '@photo-organizer/api/commands';
  import { ALBUMS_ONLY_ADDED, bandOf, describeAlbums, describeDates, EVENT_STATUS_LABELS, isSureEvent } from '@photo-organizer/api/event';
  import Cover from './Cover.svelte';
  import type { Call } from './types.ts';
  let { client, category, classes, busy, revision, call, act, onOpen }: {
    client: PhotoClient; category: string | undefined; classes: Classification | null; busy: boolean; revision: number; call: Call; act: Call; onOpen: (e: EventInfo) => void;
  } = $props();

  let events = $state<EventInfo[]>([]);
  let picked = $state<string[]>([]);
  let name = $state('');
  $effect(() => { void revision; void call('listEvents', category ? { category } : {}).then((r) => { if (r) { events = r; picked = picked.filter((id) => r.some((e) => e.eventId === id)); } }); });
  const title = $derived(classes?.categories.find((c) => c.code === category)?.name ?? '모든 사건');
  const sure = $derived(events.filter(isSureEvent));
  const confirm = (eventIds: string[]) => act('setEventStatus', { eventIds, status: 'confirmed' });
</script>

<header class="mb-1 flex flex-wrap items-center justify-between gap-2">
  <h2 class="text-lg font-semibold">{title} <span class="muted text-sm font-normal">{events.length.toLocaleString()}</span></h2>
  <div class="flex flex-wrap gap-2">
    {#if picked.length > 1}<button class="btn" disabled={busy} onclick={() => act('mergeEvents', { eventIds: picked })}>고른 {picked.length}개 합치기</button>{/if}
    {#if picked.length}<button class="btn btn-primary" disabled={busy} onclick={() => confirm(picked)}>고른 {picked.length}개 확정</button>{/if}
    {#if sure.length}<button class="btn" disabled={busy} onclick={() => confirm(sure.map((e) => e.eventId))}>자동 분류 후보 {sure.length}개 모두 확정</button>{/if}
    <button class="btn" disabled={busy} onclick={() => act('analyze', {})}>사건으로 {classes?.analyzedAt ? '다시 ' : ''}묶기</button>
  </div>
</header>
<p class="muted mb-4 text-sm">다시 묶어도 확정·보류하거나 고친 사건은 그대로 남습니다. 확정한 사건은 사진 앱의 연도 폴더 안에 카테고리별 앨범으로 만들 수 있습니다.</p>
{#if classes?.newAlbums.albums}
  <div class="card mb-4 flex flex-wrap items-center justify-between gap-2 text-sm">
    <div><p class="font-medium">사진 앱에 {describeAlbums(classes.newAlbums)}</p><p class="muted">{ALBUMS_ONLY_ADDED}</p></div>
    <button class="btn btn-primary" disabled={busy} onclick={() => act('exportAlbums', {})}>사진 앱에 앨범 만들기</button>
  </div>
{/if}
<ul class="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
  {#each events as e (e.eventId)}
    <li class="card relative p-0! overflow-hidden">
      <button class="block w-full cursor-pointer text-left" onclick={() => onOpen(e)}>
        <div class="grid grid-cols-4">{#each e.cover as id (id)}<Cover {client} {id} alt="" />{/each}</div>
        <div class="p-3 text-sm">
          <p class="truncate pr-6 font-medium">{e.title}</p>
          <p class="muted">{describeDates(e)} · {e.count.toLocaleString()}장</p>
          <p class="muted">{e.status === 'candidate' ? `${bandOf(e.confidence)} ${Math.round(e.confidence * 100)}%` : EVENT_STATUS_LABELS[e.status]}{e.edited ? ' · 직접 고침' : ''}{#if e.warnings.length}<span class="text-red-600 dark:text-red-400"> · 확인 필요</span>{/if}</p>
        </div>
      </button>
      <input class="absolute right-3 bottom-14 size-4" type="checkbox" aria-label="{e.title} 고르기" value={e.eventId} bind:group={picked} />
    </li>
  {:else}<li class="muted text-sm">사건이 없습니다.</li>{/each}
</ul>
{#if !category}
  <form class="mt-6 flex items-center gap-2" onsubmit={async (ev) => { ev.preventDefault(); if (name.trim() && await act('addCategory', { name })) name = ''; }}>
    <input class="field" placeholder="새 카테고리 이름" aria-label="새 카테고리 이름" bind:value={name} /><button class="btn" disabled={!name.trim()}>카테고리 추가</button>
  </form>
{/if}
