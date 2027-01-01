<script lang="ts">
  import type { AlbumInfo, Classification, JobState, LanguageSetting, Overview, Setup } from '@photo-organizer/api';
  import type { CommandName, Commands, PhotoClient, PhotoFilter } from '@photo-organizer/api/commands';
  import { albumTree, type AlbumFolder } from '@photo-organizer/api/album';
  import { SYNC_NEW_LABEL } from '@photo-organizer/api/plan';
  import { APP_NAME, type Naming, setNames, shareNames, themeName, UI, t, locale } from '@photo-organizer/foundation';
  import { onMount, type Snippet } from 'svelte';
  import BrandMark from './BrandMark.svelte';
  import Dashboard from './Dashboard.svelte';
  import EventDetail from './EventDetail.svelte';
  import Events from './Events.svelte';
  import Guide from './Guide.svelte';
  import Icon, { type IconName } from './Icon.svelte';
  import Photos from './Photos.svelte';
  import Schedules from './Schedules.svelte';
  import Settings from './Settings.svelte';
  import StatusBar from './StatusBar.svelte';
  import Sync from './Sync.svelte';

  /** trafficLights: 제목 막대 왼쪽에 macOS 창 버튼 자리를 비운다(Electron). */
  let { client, languageSetting, trafficLights = false }: { client: PhotoClient; languageSetting: LanguageSetting; trafficLights?: boolean } = $props();
  type View = { page: 'dashboard' } | { page: 'sync' } | { page: 'schedules' } | { page: 'settings' } | { page: 'events'; category?: string } | { page: 'event'; eventId: string; category?: string } | { page: 'photos'; title: string; filter: PhotoFilter };

  let view = $state<View>({ page: 'dashboard' });
  let overview = $state<Overview | null>(null);
  let classes = $state<Classification | null>(null);
  let albums = $state<AlbumInfo[]>([]);
  let job = $state<JobState | null>(null);
  /** 연결을 확인한 결과. 안내와 환경설정이 같이 써서 오가도 남는다. */
  let setup = $state<Setup | null>(null);
  /** 읽은 사진이 없으면 현황 대신 시작 안내를 보여 준다. */
  const starting = $derived(overview !== null && (!overview.lastCollectedAt || overview.total === 0));
  let error = $state('');
  /** 연결이 끊긴 동안만 보인다. */
  let offline = $state('');
  /** 작업이 끝날 때마다 올려서 화면이 다시 읽게 한다. */
  let revision = $state(0);
  /** 사용자가 사건을 바꿀 때마다 올린다. */
  let edits = $state(0);
  /** 사진이나 사건이 정말 바뀌었을 때만 달라진다. 예약이 끝날 때마다 보던 사진이 닫히거나 입력하던 것이 사라지지 않게 한다. */
  const content = $derived(JSON.stringify([edits, { ...overview, lastCollectedAt: null }, classes]));

  /** 성공해도 앞선 오류를 지우지 않는다. 지우는 것은 사용자가 새 동작을 할 때(run)다. */
  async function call<N extends CommandName>(name: N, args: Commands[N]['args']): Promise<Commands[N]['result'] | undefined> {
    const reply = await client.call(name, args);
    if (!reply.ok) error = reply.message;
    return reply.ok ? reply.value : undefined;
  }
  /** 사용자가 정한 이름. 바뀌면 이름을 보여 주는 곳만 다시 그려진다. */
  const naming = $state<Naming>({ names: {}, inAlbums: false });
  shareNames(naming);
  async function readNames() {
    const o = await call('getNames', {});
    if (!o) return false;
    const names = Object.fromEntries(o.items.flatMap((x) => x.name === null ? [] : [[x.key, x.name]]));
    const changed = JSON.stringify([names, o.inAlbums]) !== JSON.stringify([naming.names, naming.inAlbums]);
    setNames({ names, inAlbums: o.inAlbums });
    return changed;
  }
  /** 다른 창에서 이름을 바꾸고 돌아왔을 수 있다. */
  async function returned() { if (!offline && await readNames()) await refresh(); }
  async function refresh() {
    await readNames();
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
    if (before !== undefined && before !== job.finished) return refresh();
    // 동기화가 다 끝나기 전이나 다른 프로그램에서 읽었어도 안내를 바로 닫는다.
    if (starting && (await call('getOverview', {}))?.total) await refresh();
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
    edits++;
    return value;
  }
  /** 왼쪽 메뉴의 목록은 접힌 채로 시작하고, 펼친 것은 이 기기에 기억한다. */
  let opened = $state<string[]>(readOpened());
  function readOpened(): string[] { try { const saved: unknown = JSON.parse(localStorage.getItem(UI.storageOpen) ?? '[]'); return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : []; } catch { return []; } }
  function setOpened(key: string, open: boolean) {
    if (opened.includes(key) === open) return;
    opened = open ? [...opened, key] : opened.filter((k) => k !== key);
    localStorage.setItem(UI.storageOpen, JSON.stringify(opened));
  }
  onMount(() => {
    void refresh(); void poll();
    const timer = setInterval(() => void poll(), UI.jobPollMs);
    return () => clearInterval(timer);
  });

  const busy = $derived(job !== null && job.kind !== 'idle');
  const tree = $derived(albumTree(albums));
  const photosKey = $derived(view.page === 'photos' ? JSON.stringify(view.filter) : '');
  /** 보는 앨범에 든 사진이 달라졌을 때만 다시 읽는다. */
  const albumMark = $derived.by(() => { const path = view.page === 'photos' ? view.filter.album : undefined, a = path === undefined ? undefined : albums.find((x) => x.path === path); return a ? `${a.count}/${a.mark}` : ''; });
  const category = $derived(view.page === 'events' || view.page === 'event' ? view.category : undefined);
  const title = $derived(view.page === 'dashboard' ? t`현황` : view.page === 'sync' ? t`동기화` : view.page === 'schedules' ? t`예약` : view.page === 'settings' ? t`환경설정` : view.page === 'photos' ? view.title : classes?.categories.find((c) => c.code === category)?.name ?? t`모든 사건`);
  const nav = 'relative flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md px-[var(--row,0.75rem)] text-left transition-colors';
  const tone = (selected: boolean) => selected ? 'bg-selected font-semibold text-ink' : 'text-muted hover:bg-hover hover:text-ink';
</script>

{#snippet item(text: string, selected: boolean, open: () => void, count?: number, icon?: IconName)}
  <button class="{nav} {tone(selected)}" aria-current={selected ? 'page' : undefined} title={text} onclick={open}>
    {#if selected}<span class="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-accent"></span>{/if}
    {#if icon}<Icon name={icon} />{/if}
    <span class="min-w-0 flex-1 truncate">{text}</span>
    {#if count !== undefined}<span class="shrink-0 text-caption font-medium text-faint tabular-nums">{count.toLocaleString(locale())}</span>{/if}
  </button>
{/snippet}
{#snippet link(text: string, filter: PhotoFilter, count: number, icon?: IconName, title = text)}
  {@render item(text, photosKey === JSON.stringify(filter), () => (view = { page: 'photos', title, filter }), count, icon)}
{/snippet}
{#snippet section(key: string, text: string, body: Snippet)}
  <details class="group/section" open={opened.includes(key)} ontoggle={(e) => setOpened(key, e.currentTarget.open)}>
    <summary class="{nav} list-none font-semibold text-ink hover:bg-hover"><span class="transition-transform group-open/section:rotate-90"><Icon name="chevron" /></span>{text}</summary>
    <ul class="tree">{@render body()}</ul>
  </details>
{/snippet}
{#snippet eventLinks()}
  {#each classes?.categories.filter((c) => c.events) ?? [] as c (c.code)}
    <li>{@render item(c.name, (view.page === 'events' || view.page === 'event') && view.category === c.code, () => (view = { page: 'events', category: c.code }), c.photos)}</li>
  {/each}
  {#if classes?.unassigned}<li>{@render link(t`사건에 넣지 않음`, { unassigned: true }, classes.unassigned)}</li>{/if}
{/snippet}
{#snippet themeLinks()}{#each classes?.themes ?? [] as x (x.theme)}<li>{@render link(themeName(x.theme), { theme: x.theme }, x.photos)}</li>{/each}{/snippet}
{#snippet albumLinks()}{@render branch(tree)}{/snippet}
<!-- 사진 앱처럼 폴더 안에 폴더와 앨범을 둔다. 펼침은 바깥 폴더와 섞이지 않게 저마다의 상태로 그린다. -->
{#snippet branch(folder: AlbumFolder)}
  {#each folder.children as child (`${child.kind}/${child.path}`)}
    <li>
    {#if child.kind === 'folder'}
      {@const key = `albums/${child.path}`}
      {@const open = opened.includes(key)}
      <details {open} ontoggle={(e) => setOpened(key, e.currentTarget.open)}>
        <summary class="{nav} list-none font-medium text-ink hover:bg-hover" title={child.name}><span class="transition-transform {open ? 'rotate-90' : ''}"><Icon name="chevron" /></span><Icon name="layout" /><span class="min-w-0 flex-1 truncate">{child.name}</span></summary>
        <ul class="tree">{@render branch(child)}</ul>
      </details>
    {:else}{@render link(child.name, { album: child.path }, child.count, 'photo', child.path.split('/').map((x) => x.replaceAll(':', '/')).join(' › '))}{/if}
    </li>
  {/each}
{/snippet}

<svelte:window onfocus={returned} />
<div class="flex h-screen flex-col">
  <header class="drag grid h-13 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-line bg-surface pr-3 {trafficLights ? 'pl-20' : 'pl-4'}">
    <div class="flex items-center gap-2.5"><BrandMark /><h1 class="heading whitespace-nowrap">{APP_NAME}</h1></div>
    <p class="truncate font-medium">{title}</p>
    <div class="flex items-center justify-end gap-2">
      <button class="grid size-8 cursor-pointer place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-50" aria-label={t`보관함 읽기`} title={t`보관함 읽기`} disabled={busy || !job} onclick={() => run('collect', {})}><Icon name="refresh" /></button>
    </div>
  </header>

  <div class="flex min-h-0 flex-1">
    <nav class="w-72 shrink-0 overflow-y-auto border-r border-line bg-surface p-2" aria-label={t`메뉴`}>
      <button class="btn btn-primary mb-2 min-h-8 w-full" disabled={busy || !job} onclick={() => run('syncNew', {})}><Icon name="sync" />{t(SYNC_NEW_LABEL)}</button>
      {@render item(t`현황`, view.page === 'dashboard', () => (view = { page: 'dashboard' }), undefined, 'overview')}
      {@render item(t`동기화`, view.page === 'sync', () => (view = { page: 'sync' }), undefined, 'plans')}
      {@render item(t`예약`, view.page === 'schedules', () => (view = { page: 'schedules' }), undefined, 'schedule')}
      {@render item(t`모든 사진`, view.page === 'photos' && photosKey === '{}', () => (view = { page: 'photos', title: t`모든 사진`, filter: {} }), overview?.total, 'photo')}
      {@render item(t`모든 사건`, (view.page === 'events' || view.page === 'event') && !view.category, () => (view = { page: 'events' }), undefined, 'events')}
      {@render item(t`환경설정`, view.page === 'settings', () => (view = { page: 'settings' }), undefined, 'settings')}
      <div class="my-2 border-t border-line"></div>
      {@render section('events', t`사건`, eventLinks)}
      {#if classes?.themes.length}{@render section('themes', t`사진 내용`, themeLinks)}{/if}
      {#if albums.length}{@render section('albums', t`사진 앱 앨범`, albumLinks)}{/if}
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
        {#if starting}<Guide bind:setup busy={busy || !job} {run} {call} onSettings={() => (view = { page: 'settings' })} />{:else}<Dashboard {overview} />{/if}
      {:else if view.page === 'sync'}
        <Sync {busy} {revision} {run} {call} unverified={overview?.unverified ?? 0} />
      {:else if view.page === 'schedules'}
        <Schedules {busy} {revision} {run} {call} />
      {:else if view.page === 'settings'}
        <Settings bind:setup {busy} {revision} {run} {call} {act} {languageSetting} />
      {:else if view.page === 'events'}
        {#key view.category}<Events {client} category={view.category} {classes} {busy} {revision} {call} {act} onOpen={(e) => (view = { page: 'event', eventId: e.eventId, ...(category ? { category } : {}) })} />{/key}
      {:else if view.page === 'event'}
        {#key view.eventId}<EventDetail {client} eventId={view.eventId} {classes} {busy} {content} {call} {act} onBack={() => (view = { page: 'events', ...(category ? { category } : {}) })} onError={(m) => (error = m)} />{/key}
      {:else}
        {#key `${photosKey}|${content}|${albumMark}`}
          <Photos {client} filter={view.filter} title={view.title} onError={(m) => (error = m)} />
        {/key}
      {/if}
      </div>
    </main>
  </div>
  <StatusBar {job} {overview} offline={offline !== ''} />
</div>
