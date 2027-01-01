<script lang="ts">
  import { CRON_FIELDS, SYSTEM_TIMEZONE } from '@photo-organizer/api/cron';
  import {
    cronOf, DAY_LABELS, DAY_ORDER, DEFAULT_SCHEDULE, describeCron, describeSchedule, INTERVALS, JOB_NAMES, JOBS, MISFIRES, nextRuns, OVERLAPS, PRESETS, PROFILES, RUN_STATUS_LABELS, SCHEDULE_ASKS,
    SCHEDULE_NOTES, scheduleWarnings, simpleOf, weekdayName, type JobName, type ProfileName, type RunInfo, type ScheduleInfo, type Scheduler, type ScheduleRule, type Simple,
  } from '@photo-organizer/api/schedule';
  import { SCHEDULE, UI, t, locale } from '@photo-organizer/foundation';
  import type { Call } from './types.ts';
  let { busy, revision, run, call }: { busy: boolean; revision: number; run: Call; call: Call } = $props();

  type Mode = Simple['every'] | 'cron';
  /** 편집 중인 예약. scheduleId 가 없으면 새 예약이다. */
  type Draft = { scheduleId?: number; rule: ScheduleRule; mode: Mode };
  let items = $state<ScheduleInfo[] | null>(null);
  let runs = $state<RunInfo[]>([]);
  let scheduler = $state<Scheduler | null>(null);
  let draft = $state<Draft | null>(null);
  let saving = $state(false);
  let added = $state('');
  let now = $state(Date.now());
  async function load() {
    const [list, history, state] = await Promise.all([call('listSchedules', {}), call('listRuns', {}), call('getScheduler', {})]);
    items = list ?? items; runs = history ?? runs; scheduler = state ?? scheduler; now = Date.now();
    // 편집하던 예약을 다른 곳에서 지웠으면 편집 칸도 닫는다.
    if (draft?.scheduleId && !items?.some((i) => i.scheduleId === draft?.scheduleId)) draft = null;
  }
  $effect(() => { void revision; void load(); });
  // 웹은 Mac 앱이 돌린 작업을 알 수 없어, 열려 있는 동안 직접 다시 읽는다.
  $effect(() => { const timer = setInterval(() => void load(), UI.schedulePollMs); return () => clearInterval(timer); });

  const DAY_PRESETS = [[t`매일`, [0, 1, 2, 3, 4, 5, 6]], [t`평일`, [1, 2, 3, 4, 5]], [t`주말`, [0, 6]]] as const;
  const TIMEZONES = Intl.supportedValuesOf('timeZone');
  const ruleOf = ({ job, cron, timezone, on, overlap, misfire }: ScheduleRule): ScheduleRule => ({ job, cron, timezone, on, overlap, misfire });
  const edit = (rule: ScheduleRule, scheduleId?: number) => { draft = { rule: ruleOf(rule), mode: simpleOf(rule.cron)?.every ?? 'cron', ...(scheduleId ? { scheduleId } : {}) }; };
  const when = (at: string | Date) => new Date(at).toLocaleString(locale(), { month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });

  const simple = $derived(draft ? simpleOf(draft.rule.cron) : null);
  const week = $derived(simple?.every === 'week' ? simple : null);
  const fields = $derived(draft ? draft.rule.cron.trim().split(/\s+/) : []);
  /** 저장할 때와 같은 파서로 읽어 본다. */
  const preview = $derived.by(() => {
    if (!draft) return null;
    try {
      const next = nextRuns(draft.rule, new Date());
      return { next, warnings: scheduleWarnings(draft.rule, next, (items ?? []).filter((i) => i.scheduleId !== draft?.scheduleId)) };
    } catch (e) { return { error: (e as Error).message }; }
  });
  function setMode(mode: Mode) {
    if (!draft) return;
    draft.mode = mode;
    if (mode === 'week' && !week) draft.rule.cron = DEFAULT_SCHEDULE.cron;
    if (mode === 'interval' && simple?.every !== 'interval') draft.rule.cron = INTERVALS.get(60)!;
  }
  const setCron = (cron: string) => { if (draft) draft.rule.cron = cron; };
  function pick(cron: string) { if (draft) { draft.rule.cron = cron; draft.mode = simpleOf(cron)?.every ?? 'cron'; } }
  function toggleDay(day: number) {
    if (!week) return;
    const days = week.days.includes(day) ? week.days.filter((d) => d !== day) : [...week.days, day];
    if (days.length) setCron(cronOf({ ...week, days })); // 마지막 하나는 끌 수 없다.
  }
  const setField = (i: number, value: string) => setCron(CRON_FIELDS.map((_, n) => (n === i ? value.replace(/\s/g, '') : fields[n]) || '*').join(' '));

  /** 실패하면 이유는 위에 나오고 편집 내용은 그대로 둔다. */
  async function save() {
    if (!draft || saving) return;
    saving = true;
    if ((await run('saveSchedule', { ...(draft.scheduleId ? { scheduleId: draft.scheduleId } : {}), rule: ruleOf(draft.rule) })) === null) draft = null;
    saving = false;
    await load();
  }
  /** 바꾸지 못하면 눌린 표시를 저장된 값으로 되돌린다. */
  async function setOn({ scheduleId }: ScheduleInfo, box: HTMLInputElement) {
    await run('setScheduleOn', { scheduleId, on: box.checked });
    await load();
    box.checked = items?.find((i) => i.scheduleId === scheduleId)?.on ?? false;
  }
  async function setPaused(box: HTMLInputElement) {
    await run('setScheduler', { paused: box.checked });
    await load();
    box.checked = scheduler?.paused ?? false;
  }
  async function addProfile(profile: ProfileName) {
    const r = await run('addProfile', { profile });
    if (r) added = r.added ? t`예약 ${r.added}개를 더했습니다.` : t`이미 모두 있습니다.`;
    await load();
  }
  async function remove(scheduleId: number) { await run('deleteSchedule', { scheduleId }); if (draft?.scheduleId === scheduleId) draft = null; await load(); }
  const chip = (on: boolean) => `btn ${on ? 'btn-primary' : ''}`;
  const tone = (r: RunInfo) => (r.status === 'failed' || r.status === 'timeout' || r.status === 'stopped' ? 'text-bad' : 'muted');
  const counts = (r: RunInfo) => t`처리 ${r.processed.toLocaleString(locale())}, 실패 ${r.failed.toLocaleString(locale())}, ${r.finishedAt ? ((Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000).toFixed(1) : '…'}초`;
  function nextText(item: ScheduleInfo): string {
    if (!item.nextAt) return t`꺼져 있습니다.`;
    if (scheduler?.paused) return t`모든 예약을 멈췄습니다.`;
    if (Date.parse(item.nextAt) < now - UI.waitingMs) return t`기다리는 중`;
    return item.retrying ? t`${when(item.nextAt)}에 다시 시도` : t`다음 실행 ${when(item.nextAt)}`;
  }
</script>

{#snippet editor(d: Draft)}
  <form class="card space-y-4 text-body" onsubmit={(e) => { e.preventDefault(); void save(); }}>
    <label class="block">
      <span class="mb-1.5 block font-medium">{t`할 일`}</span>
      <select class="field" value={d.rule.job} onchange={(e) => (d.rule.job = e.currentTarget.value as JobName)}>
        {#each JOB_NAMES as job (job)}<option value={job}>{t(JOBS[job].name)}</option>{/each}
      </select>
      <span class="muted mt-1 block">{t(JOBS[d.rule.job].note)}</span>
    </label>
    <fieldset>
      <legend class="mb-1.5 font-medium">{t`반복`}</legend>
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
        {#each [['week', t`요일과 시각`], ['interval', t`시간 간격`], ['cron', t`Cron 식`]] as [mode, text] (mode)}
          <label class="flex cursor-pointer items-center gap-2"><input type="radio" class="accent-accent" name="mode" checked={d.mode === mode} onchange={() => setMode(mode as Mode)} />{text}</label>
        {/each}
        <select class="field ml-auto" aria-label={t`자주 쓰는 시각`} value={PRESETS[d.rule.job].includes(d.rule.cron) ? d.rule.cron : ''} onchange={(e) => { if (e.currentTarget.value) pick(e.currentTarget.value); }}>
          <option value="">{t`자주 쓰는 시각`}</option>
          {#each PRESETS[d.rule.job] as cron (cron)}<option value={cron}>{describeCron(cron)}</option>{/each}
        </select>
      </div>
      {#if d.mode === 'week' && week}
        <div class="mt-3 flex flex-wrap items-center gap-2">
          {#each DAY_ORDER as day (day)}<button type="button" class="{chip(week.days.includes(day))} min-w-9 px-1" aria-label={weekdayName(day)} aria-pressed={week.days.includes(day)} onclick={() => toggleDay(day)}>{t(DAY_LABELS[day])}</button>{/each}
          <span class="mx-1 h-5 w-px bg-line"></span>
          {#each DAY_PRESETS as [text, days] (text)}<button type="button" class="btn" onclick={() => setCron(cronOf({ ...week, days: [...days] }))}>{text}</button>{/each}
          <label class="ml-1 flex items-center gap-2">{t`시각`} <input class="field" type="time" required value={week.time} onchange={(e) => { if (e.currentTarget.value) setCron(cronOf({ ...week, time: e.currentTarget.value })); }} /></label>
        </div>
      {:else if d.mode === 'interval'}
        <div class="mt-3 flex flex-wrap gap-2">
          {#each INTERVALS as [minutes, cron] (minutes)}<button type="button" class={chip(d.rule.cron === cron)} aria-pressed={d.rule.cron === cron} onclick={() => setCron(cron)}>{describeCron(cron)}</button>{/each}
        </div>
      {:else}
        <div class="mt-3 flex flex-wrap items-end gap-2">
          <label class="min-w-56 flex-1"><span class="muted block text-small">{t`Cron 식`}</span><input class="field w-full font-mono" spellcheck="false" autocomplete="off" maxlength={SCHEDULE.cronLength} bind:value={d.rule.cron} /></label>
          {#each CRON_FIELDS as name, i (name)}<label><span class="muted block text-small">{t(name)}</span><input class="field w-18 font-mono" spellcheck="false" autocomplete="off" value={fields[i] ?? ''} onchange={(e) => setField(i, e.currentTarget.value)} /></label>{/each}
        </div>
      {/if}
    </fieldset>
    <div class="flex flex-wrap gap-x-6 gap-y-3">
      <label><span class="muted block text-small">{t`시간대`}</span>
        <select class="field max-w-56" bind:value={d.rule.timezone}><option value={SYSTEM_TIMEZONE}>{t`이 Mac 의 시간대`}</option>{#each TIMEZONES as zone (zone)}<option value={zone}>{zone}</option>{/each}</select></label>
      <label><span class="muted block text-small">{t`앞의 실행이 안 끝났을 때`}</span>
        <select class="field" bind:value={d.rule.overlap}>{#each Object.entries(OVERLAPS) as [key, text] (key)}<option value={key}>{t(text)}</option>{/each}</select></label>
      <label><span class="muted block text-small">{t`꺼져 있어 놓쳤을 때`}</span>
        <select class="field" bind:value={d.rule.misfire}>{#each Object.entries(MISFIRES) as [key, text] (key)}<option value={key}>{t(text)}</option>{/each}</select></label>
    </div>
    <div aria-live="polite">
      {#if preview?.next}
        <p class="font-medium">{describeSchedule(d.rule)}</p>
        <p class="muted">{t`다음 실행`}: {preview.next.map(when).join(' / ')}</p>
        {#each preview.warnings as warning (warning)}<p class="text-warn">{warning}</p>{/each}
      {:else}<p class="text-bad">{preview?.error ?? t`식을 확인하세요.`}</p>{/if}
    </div>
    <div class="flex items-center justify-end gap-2">
      <button type="button" class="btn" onclick={() => (draft = null)}>{t`취소`}</button>
      <button class="btn btn-primary" disabled={!preview?.next || saving}>{t`저장`}</button>
    </div>
  </form>
{/snippet}

<div class="mb-1 flex items-center justify-between gap-4">
  <h2 class="heading">{t`예약`}</h2>
  <button class="btn" disabled={draft !== null || items === null || items.length >= SCHEDULE.max} onclick={() => edit(DEFAULT_SCHEDULE)}>{t`예약 추가`}</button>
</div>
<div class="muted mb-4 text-body">{#each SCHEDULE_NOTES as text (text)}<p>{t(text)}</p>{/each}</div>

{#if scheduler}
  <div class="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-body">
    <label class="flex cursor-pointer items-center gap-2"><input type="checkbox" class="size-4 accent-accent" checked={scheduler.paused} onchange={(e) => setPaused(e.currentTarget)} />{t`모든 예약 멈추기`}</label>
    {#if scheduler.onBattery && !scheduler.heavyOnBattery}<p class="text-warn">{t`지금은 배터리로 쓰고 있어 동기화와 복사는 전원에 연결되면 실행합니다.`}</p>{/if}
  </div>
{/if}
<div class="mb-4 flex flex-wrap items-center gap-2 text-body">
  <span class="muted">{t`예약 묶음 더하기`}</span>
  {#each Object.entries(PROFILES) as [profile, { name, note }] (profile)}<button class="btn" title={t(note)} onclick={() => addProfile(profile as ProfileName)}>{t(name)}</button>{/each}
  <span class="muted" role="status">{added}</span>
</div>

<ul class="space-y-3">
  {#if draft && !draft.scheduleId}<li>{@render editor(draft)}</li>{/if}
  {#each items ?? [] as item (item.scheduleId)}
    <li>
      {#if draft?.scheduleId === item.scheduleId}{@render editor(draft)}
      {:else}
        <div class="card flex items-center justify-between gap-4">
          <div class="min-w-0 text-body">
            <p class="font-medium">{t(JOBS[item.job].name)} · {describeSchedule(item)}</p>
            <p class="muted"><code class="text-small">{item.cron}</code> · {nextText(item)}</p>
            {#if item.job === 'sync' && item.asks}<p class="muted">{t(SCHEDULE_ASKS)}</p>{/if}
            {#if item.last}<p class="mt-1 {tone(item.last)}">{t`지난 실행 ${when(item.last.startedAt)}: ${[t(RUN_STATUS_LABELS[item.last.status]), item.last.message].filter(Boolean).join(' · ')}`}</p>{/if}
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <label class="mr-1 flex cursor-pointer items-center gap-2 text-body"><input type="checkbox" class="size-4 accent-accent" checked={item.on} onchange={(e) => setOn(item, e.currentTarget)} />{t`켜기`}</label>
            <button class="btn" disabled={busy} onclick={() => run('runSchedule', { scheduleId: item.scheduleId })}>{t`지금 실행`}</button>
            <button class="btn" disabled={draft !== null} onclick={() => edit(item, item.scheduleId)}>{t`고치기`}</button>
            <button class="btn" onclick={() => remove(item.scheduleId)}>{t`삭제`}</button>
          </div>
        </div>
      {/if}
    </li>
  {:else}{#if items && !draft}<li class="muted text-body">{t`예약이 없습니다. 예약을 추가하면 새 사진을 알아서 읽고 분류합니다.`}</li>{/if}{/each}
</ul>

<h3 class="mt-8 mb-2 font-medium">{t`최근 실행`}</h3>
<ul class="divide-y divide-line text-body">
  {#each runs as r (r.runId)}
    <li class="py-2">
      <p><span class="font-medium">{t(JOBS[r.job].name)}</span> <span class={tone(r)}>{t(RUN_STATUS_LABELS[r.status])}</span> <span class="muted">· {when(r.startedAt)}{r.scheduledAt ? '' : ` · ${t`직접 실행`}`} · {counts(r)}</span></p>
      {#if r.message}<p class="muted break-words">{r.message}</p>{/if}
    </li>
  {:else}<li class="muted py-2">{t`아직 실행한 적이 없습니다.`}</li>{/each}
</ul>
