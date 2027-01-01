<script lang="ts">
  import type { AlbumInfo, Classification, JobState, Overview } from '@photo-organizer/api';
  import type { CommandName, Commands, PhotoClient, PhotoFilter } from '@photo-organizer/api/commands';
  import { SYNC_NEW_LABEL } from '@photo-organizer/api/plan';
  import { APP_NAME, THEMES, UI } from '@photo-organizer/foundation';
  import { onMount } from 'svelte';
  import Dashboard from './Dashboard.svelte';
  import EventDetail from './EventDetail.svelte';
  import Events from './Events.svelte';
  import Photos from './Photos.svelte';
  import Sync from './Sync.svelte';

  let { client }: { client: PhotoClient } = $props();
  type View = { page: 'dashboard' } | { page: 'sync' } | { page: 'events'; category?: string } | { page: 'event'; eventId: string; category?: string } | { page: 'photos'; title: string; filter: PhotoFilter };

  let view = $state<View>({ page: 'dashboard' });
  let overview = $state<Overview | null>(null);
  let classes = $state<Classification | null>(null);
  let albums = $state<AlbumInfo[]>([]);
  let job = $state<JobState | null>(null);
  let error = $state('');
  /** 연결이 끊긴 동안만 보인다. */
  let offline = $state('');
  /** 작업이 끝날 때마다 올려서 화면이 다시 읽게 한다. */
  let revision = $state(0);

  /** 성공해도 앞선 오류를 지우지 않는다. 지우는 것은 사용자가 새 동작을 할 때(run)다. */
  async function call<N extends CommandName>(name: N, args: Commands[N]['args']): Promise<Commands[N]['result'] | undefined> {
    const reply = await client.call(name, args);
    if (!reply.ok) error = reply.message;
    return reply.ok ? reply.value : undefined;
  }
  async function refresh() {
    overview = (await call('getOverview', {})) ?? overview;
    classes = (await call('getClassification', {})) ?? classes;
    albums = (await call('listAlbums', {})) ?? albums;
    revision++;
  }
  async function poll() {
    const before = job?.kind;
    const reply = await client.call('getJob', {});
    if (!reply.ok) { offline = reply.message; return; }
    if (offline) { offline = ''; error = ''; }
    job = reply.value;
    if (before && before !== 'idle' && job.kind === 'idle') await refresh();
  }
  async function run<N extends CommandName>(name: N, args: Commands[N]['args']) {
    error = '';
    const value = await call(name, args);
    await poll();
    return value;
  }
  /** 사건을 바꾸는 명령. 끝나면 개수와 목록을 다시 읽는다. */
  async function act<N extends CommandName>(name: N, args: Commands[N]['args']) {
    const value = await run(name, args);
    await refresh();
    return value;
  }
  onMount(() => {
    void refresh(); void poll();
    const timer = setInterval(() => void poll(), UI.jobPollMs);
    return () => clearInterval(timer);
  });

  const busy = $derived(job !== null && job.kind !== 'idle');
  const JOB = { collect: '보관함 읽는 중', analyze: '사건으로 묶는 중', albums: '사진 앱에 앨범 만드는 중', confirm: 'Mac 확인 창에서 승인을 기다리는 중', sync: '동기화 중', idle: '' } as const;
  /** 'A/B/C' 경로를 바로 위 폴더별로 묶는다. */
  const groups = $derived(Object.entries(Object.groupBy(albums, (a) => a.path.split('/').slice(0, -1).join(' / '))));
  const show = (path: string) => path.split('/').at(-1)!.replaceAll(':', '/');
  const photosKey = $derived(view.page === 'photos' ? JSON.stringify(view.filter) : '');
  const category = $derived(view.page === 'events' || view.page === 'event' ? view.category : undefined);
  const nav = 'block w-full cursor-pointer truncate rounded-md px-2 py-1 text-left text-sm hover:bg-neutral-200 dark:hover:bg-neutral-800';
  const on = 'bg-neutral-200 font-medium dark:bg-neutral-800';
</script>

{#snippet link(title: string, filter: PhotoFilter, count: number)}
  <button class="{nav} flex justify-between gap-2 {photosKey === JSON.stringify(filter) ? on : ''}" onclick={() => (view = { page: 'photos', title, filter })}>
    <span class="truncate">{title}</span><span class="muted">{count.toLocaleString()}</span>
  </button>
{/snippet}

<div class="flex h-screen bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
  <nav class="w-60 shrink-0 overflow-y-auto border-r border-neutral-200 p-3 dark:border-neutral-800" aria-label="메뉴">
    <h1 class="mb-3 px-2 text-sm font-semibold">{APP_NAME}</h1>
    <button class="btn btn-primary mb-3 w-full" disabled={busy || !job} onclick={() => run('syncNew', {})}>{SYNC_NEW_LABEL}</button>
    <button class="{nav} {view.page === 'dashboard' ? on : ''}" onclick={() => (view = { page: 'dashboard' })}>현황</button>
    <button class="{nav} {view.page === 'sync' ? on : ''}" onclick={() => (view = { page: 'sync' })}>동기화</button>
    <button class="{nav} {view.page === 'photos' && photosKey === '{}' ? on : ''}" onclick={() => (view = { page: 'photos', title: '모든 사진', filter: {} })}>모든 사진</button>
    <h2 class="muted mt-3 px-2 py-1 text-xs">사건</h2>
    <button class="{nav} {view.page === 'events' && !view.category ? on : ''}" onclick={() => (view = { page: 'events' })}>모든 사건</button>
    {#each classes?.categories.filter((c) => c.events) ?? [] as c (c.code)}
      <button class="{nav} flex justify-between gap-2 {(view.page === 'events' || view.page === 'event') && view.category === c.code ? on : ''}" onclick={() => (view = { page: 'events', category: c.code })}>
        <span class="truncate">{c.name}</span><span class="muted">{c.photos.toLocaleString()}</span>
      </button>
    {/each}
    {#if classes?.unassigned}{@render link('사건에 넣지 않음', { unassigned: true }, classes.unassigned)}{/if}
    {#if classes?.themes.length}
      <h2 class="muted mt-3 px-2 py-1 text-xs">사진 내용</h2>
      {#each classes.themes as t (t.theme)}{@render link(THEMES[t.theme], { theme: t.theme }, t.photos)}{/each}
    {/if}
    <h2 class="muted mt-3 px-2 py-1 text-xs">사진 앱 앨범</h2>
    {#each groups as [name, items] (name)}
      <details>
        <summary class="muted cursor-pointer px-2 py-1 text-xs">{name}</summary>
        {#each items ?? [] as a (a.path)}
          {@render link(show(a.path), { album: a.path }, a.count)}
        {/each}
      </details>
    {/each}
  </nav>

  <main class="flex min-w-0 flex-1 flex-col">
    <div aria-live="polite">
      {#if offline || error}<p class="bg-red-600 px-4 py-2 text-sm text-white">{offline || error}</p>{/if}
      {#if busy && job}
        <p class="bg-blue-600 px-4 py-2 text-sm text-white">{JOB[job.kind]}{job.total ? ` ${job.done + job.failed}/${job.total}` : ''}{job.failed ? ` (실패 ${job.failed})` : ''}</p>
      {:else if job?.last}
        <p class="border-b border-neutral-200 px-4 py-2 text-sm dark:border-neutral-800 {job.last.ok ? 'muted' : 'text-red-600 dark:text-red-400'}">{job.last.message}</p>
      {/if}
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto p-5">
      {#if view.page === 'dashboard'}
        <Dashboard {overview} {busy} onCollect={() => run('collect', {})} />
      {:else if view.page === 'sync'}
        <Sync {busy} {revision} {run} {call} unverified={overview?.unverified ?? 0} />
      {:else if view.page === 'events'}
        {#key view.category}<Events {client} category={view.category} {classes} {busy} {revision} {call} {act} onOpen={(e) => (view = { page: 'event', eventId: e.eventId, ...(category ? { category } : {}) })} />{/key}
      {:else if view.page === 'event'}
        {#key view.eventId}<EventDetail {client} eventId={view.eventId} {classes} {busy} {revision} {call} {act} onBack={() => (view = { page: 'events', ...(category ? { category } : {}) })} onError={(m) => (error = m)} />{/key}
      {:else}
        {#key `${photosKey}|${revision}`}
          <Photos {client} filter={view.filter} title={view.title} onError={(m) => (error = m)} />
        {/key}
      {/if}
    </div>
  </main>
</div>
