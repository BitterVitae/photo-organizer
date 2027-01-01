<script lang="ts">
  import { t, locale } from '@photo-organizer/foundation';
  import type { Classification, EventInfo } from '@photo-organizer/api';
  import type { PhotoClient } from '@photo-organizer/api/commands';
  import { bandOf, describeDates, EVENT_STATUS_LABELS } from '@photo-organizer/api/event';
  import { untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import Photos from './Photos.svelte';
  import type { Call } from './types.ts';
  let { client, eventId, classes, busy, content, call, act, onBack, onError }: {
    client: PhotoClient; eventId: string; classes: Classification | null; busy: boolean; /** 사진이나 사건이 바뀌면 달라진다. */ content: string; call: Call; act: Call; onBack: () => void; onError: (m: string) => void;
  } = $props();

  let all = $state<EventInfo[]>([]);
  let selected = $state<string[]>([]);
  let title = $state('');
  let target = $state('');
  const event = $derived(all.find((e) => e.eventId === eventId));
  $effect(() => { void content; void untrack(load); });
  async function load() {
    const r = await call('listEvents', {});
    if (!r) return;
    all = r; selected = [];
    const now = r.find((e) => e.eventId === eventId);
    if (now) title = now.title; else onBack();
  }
  const status = (s: EventInfo['status']) => act('setEventStatus', { eventIds: [eventId], status: s });
</script>

<button class="btn mb-3" onclick={onBack}><Icon name="back" />{t`목록`}</button>
{#if event}
  <section class="card mb-4 text-body">
    <div class="mb-2 flex flex-wrap items-center gap-2">
      <input class="field min-w-64 flex-1 font-medium" aria-label={t`사건 이름`} bind:value={title} />
      <button class="btn" disabled={busy || !title.trim() || title === event.title} onclick={() => act('editEvent', { eventId, title })}>{t`이름 저장`}</button>
      <select class="field" aria-label={t`카테고리`} disabled={busy} value={event.category} onchange={(e) => act('editEvent', { eventId, category: e.currentTarget.value })}>
        {#each classes?.categories ?? [] as c (c.code)}<option value={c.code}>{c.name}</option>{/each}
      </select>
      {#if event.status !== 'confirmed'}<button class="btn btn-primary" disabled={busy} onclick={() => status('confirmed')}>{t`확정`}</button>{/if}
      {#if event.status !== 'held'}<button class="btn" disabled={busy} onclick={() => status('held')}>{t`보류`}</button>{/if}
      {#if event.status !== 'candidate'}<button class="btn" disabled={busy} onclick={() => status('candidate')}>{t`확인 전으로`}</button>{/if}
    </div>
    <p>{t`${describeDates(event)} · ${event.count.toLocaleString(locale())}장 · ${t(EVENT_STATUS_LABELS[event.status])} · 신뢰도 ${Math.round(event.confidence * 100)}% (${bandOf(event.confidence)})`}</p>
    {#each event.evidence as e (e)}<p class="muted">{e}</p>{/each}
    {#each event.warnings as w (w)}<p class="text-bad">{w}</p>{/each}
  </section>
  <div class="sticky -top-5 z-10 mb-4 flex min-h-12 flex-wrap items-center gap-2 bg-canvas py-2">
    {#if selected.length}
      <span>{t`${selected.length.toLocaleString(locale())}장 고름`}</span>
      <button class="btn" disabled={busy || selected.length >= event.count} onclick={() => act('splitEvent', { eventId, photoIds: selected })}>{t`새 사건으로 나누기`}</button>
      <button class="btn" disabled={busy} onclick={() => act('movePhotos', { photoIds: selected, eventId: null })}>{t`사건에서 빼기`}</button>
      <select class="field max-w-72" aria-label={t`옮길 사건`} bind:value={target}>
        <option value="">{t`옮길 사건 고르기`}</option>
        {#each all.filter((e) => e.eventId !== eventId) as e (e.eventId)}<option value={e.eventId}>{e.startDate ?? ''} {e.title}</option>{/each}
      </select>
      <button class="btn" disabled={busy || !target} onclick={() => act('movePhotos', { photoIds: selected, eventId: target })}>{t`옮기기`}</button>
      <button class="btn" onclick={() => (selected = [])}>{t`선택 해제`}</button>
    {:else}<span class="muted">{t`사진을 눌러 고르면 나누거나, 빼거나, 다른 사건으로 옮길 수 있습니다.`}</span>{/if}
  </div>
  {#key content}<Photos {client} filter={{ eventId }} title={t`사진`} {onError} bind:selected />{/key}
{/if}
