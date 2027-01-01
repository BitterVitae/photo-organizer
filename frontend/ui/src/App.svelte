<script lang="ts">
  import type { AlbumInfo, Classification, JobState, Overview } from '@photo-organizer/api';
  import type { CommandName, Commands, PhotoClient, PhotoFilter } from '@photo-organizer/api/commands';
  import { SYNC_NEW_LABEL } from '@photo-organizer/api/plan';
  import { APP_NAME, THEMES, UI } from '@photo-organizer/foundation';
  import { onMount } from 'svelte';
  import BrandMark from './BrandMark.svelte';
  import Dashboard from './Dashboard.svelte';
  import EventDetail from './EventDetail.svelte';
  import Events from './Events.svelte';
  import Icon, { type IconName } from './Icon.svelte';
  import Photos from './Photos.svelte';
  import Schedules from './Schedules.svelte';
  import StatusBar from './StatusBar.svelte';
  import Sync from './Sync.svelte';

  /** trafficLights: 제목 막대 왼쪽에 macOS 창 버튼 자리를 비운다(Electron). */
  let { client, trafficLights = false }: { client: PhotoClient; trafficLights?: boolean } = $props();
  type View = { page: 'dashboard' } | { page: 'sync' } | { page: 'schedules' } | { page: 'events'; category?: string } | { page: 'event'; eventId: string; category?: string } | { page: 'photos'; title: string; filter: PhotoFilter };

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
    const before = job?.finished;
    const reply = await client.call('getJob', {});
    if (!reply.ok) { offline = reply.message; return; }
    if (offline) { offline = ''; error = ''; }
    job = reply.value;
    if (before !== undefined && before !== job.finished) await refresh();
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
  /** 'A/B/C' 경로를 바로 위 폴더별로 묶는다. */
  const groups = $derived(Object.entries(Object.groupBy(albums, (a) => a.path.split('/').slice(0, -1).join(' / '))));
  const show = (path: string) => path.split('/').at(-1)!.replaceAll(':', '/');
  const photosKey = $derived(view.page === 'photos' ? JSON.stringify(view.filter) : '');
  const category = $derived(view.page === 'events' || view.page === 'event' ? view.category : undefined);
  const title = $derived(view.page === 'dashboard' ? '현황' : view.page === 'sync' ? '동기화' : view.page === 'schedules' ? '예약' : view.page === 'photos' ? view.title : classes?.categories.find((c) => c.code === category)?.name ?? '모든 사건');
  const nav = 'relative flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left transition-colors';
  const tone = (selected: boolean) => selected ? 'bg-selected font-semibold text-ink' : 'text-muted hover:bg-hover hover:text-ink';
</script>

{#snippet item(text: string, selected: boolean, open: () => void, count?: number, icon?: IconName)}
  <button class="{nav} {tone(selected)}" aria-current={selected ? 'page' : undefined} title={text} onclick={open}>
    {#if selected}<span class="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-accent"></span>{/if}
    {#if icon}<Icon name={icon} />{/if}
    <span class="min-w-0 flex-1 truncate">{text}</span>
    {#if count !== undefined}<span class="shrink-0 text-caption font-medium text-faint tabular-nums">{count.toLocaleString()}</span>{/if}
  </button>
{/snippet}
{#snippet link(text: string, filter: PhotoFilter, count: number)}
  {@render item(text, photosKey === JSON.stringify(filter), () => (view = { page: 'photos', title: text, filter }), count)}
{/snippet}
{#snippet section(text: string)}<h2 class="mt-4 mb-1 px-3 font-semibold">{text}</h2>{/snippet}

<div class="flex h-screen flex-col">
  <header class="drag grid h-13 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-line bg-surface pr-3 {trafficLights ? 'pl-20' : 'pl-4'}">
    <div class="flex items-center gap-2.5"><BrandMark /><h1 class="heading whitespace-nowrap">{APP_NAME}</h1></div>
    <p class="truncate font-medium">{title}</p>
    <div class="flex justify-end">
      <button class="grid size-8 cursor-pointer place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-50" aria-label="보관함 읽기" title="보관함 읽기" disabled={busy || !job} onclick={() => run('collect', {})}><Icon name="refresh" /></button>
    </div>
  </header>

  <div class="flex min-h-0 flex-1">
    <nav class="w-65 shrink-0 overflow-y-auto border-r border-line bg-surface p-2" aria-label="메뉴">
      <button class="btn btn-primary mb-2 min-h-8 w-full" disabled={busy || !job} onclick={() => run('syncNew', {})}><Icon name="sync" />{SYNC_NEW_LABEL}</button>
      {@render item('현황', view.page === 'dashboard', () => (view = { page: 'dashboard' }), undefined, 'overview')}
      {@render item('동기화', view.page === 'sync', () => (view = { page: 'sync' }), undefined, 'plans')}
      {@render item('예약', view.page === 'schedules', () => (view = { page: 'schedules' }), undefined, 'schedule')}
      {@render item('모든 사진', view.page === 'photos' && photosKey === '{}', () => (view = { page: 'photos', title: '모든 사진', filter: {} }), overview?.total, 'photo')}
      {@render section('사건')}
      {@render item('모든 사건', (view.page === 'events' || view.page === 'event') && !view.category, () => (view = { page: 'events' }), undefined, 'events')}
      {#each classes?.categories.filter((c) => c.events) ?? [] as c (c.code)}
        {@render item(c.name, (view.page === 'events' || view.page === 'event') && view.category === c.code, () => (view = { page: 'events', category: c.code }), c.photos)}
      {/each}
      {#if classes?.unassigned}{@render link('사건에 넣지 않음', { unassigned: true }, classes.unassigned)}{/if}
      {#if classes?.themes.length}
        {@render section('사진 내용')}
        {#each classes.themes as t (t.theme)}{@render link(THEMES[t.theme], { theme: t.theme }, t.photos)}{/each}
      {/if}
      {#if groups.length}{@render section('사진 앱 앨범')}{/if}
      {#each groups as [name, items] (name)}
        <details class="group">
          <summary class="{nav} list-none {tone(false)}"><span class="transition-transform group-open:rotate-90"><Icon name="chevron" /></span><span class="min-w-0 flex-1 truncate">{name}</span></summary>
          <div class="pl-3">{#each items ?? [] as a (a.path)}{@render link(show(a.path), { album: a.path }, a.count)}{/each}</div>
        </details>
      {/each}
    </nav>

    <main class="flex min-w-0 flex-1 flex-col">
      <div aria-live="polite">
        {#if offline || error}<p class="flex items-center gap-2 border-b border-line bg-bad/15 px-5 py-2 text-bad"><Icon name="alert" />{offline || error}</p>{/if}
        {#if !busy && job?.last}
          <p class="border-b border-line px-5 py-2 {job.last.ok ? 'text-muted' : 'bg-bad/15 text-bad'}">{job.last.message}</p>
        {/if}
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto p-5">
      {#if view.page === 'dashboard'}
        <Dashboard {overview} />
      {:else if view.page === 'sync'}
        <Sync {busy} {revision} {run} {call} unverified={overview?.unverified ?? 0} />
      {:else if view.page === 'schedules'}
        <Schedules {revision} {run} {call} />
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
  <StatusBar {job} {overview} offline={offline !== ''} />
</div>
