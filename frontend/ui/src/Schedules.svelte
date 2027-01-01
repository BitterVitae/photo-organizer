<script lang="ts">
  import { DAY_LABELS, DAY_ORDER, DEFAULT_SCHEDULE, describeSchedule, SCHEDULE_ACTION_LABELS, SCHEDULE_NOTES, type ScheduleAction, type ScheduleInfo, type ScheduleRule } from '@photo-organizer/api/schedule';
  import { SCHEDULE, UI } from '@photo-organizer/foundation';
  import type { Call } from './types.ts';
  let { revision, run, call }: { revision: number; run: Call; call: Call } = $props();

  let items = $state<ScheduleInfo[] | null>(null);
  /** 편집 중인 예약. scheduleId 가 없으면 새 예약이다. */
  let draft = $state<{ scheduleId?: number; rule: ScheduleRule } | null>(null);
  let saving = $state(false);
  async function load() {
    items = (await call('listSchedules', {})) ?? items;
    // 편집하던 예약을 다른 곳에서 지웠으면 편집 칸도 닫는다.
    if (draft?.scheduleId && !items?.some((i) => i.scheduleId === draft?.scheduleId)) draft = null;
  }
  $effect(() => { void revision; void load(); });
  // 웹은 Mac 앱이 돌린 작업을 알 수 없어, 열려 있는 동안 직접 다시 읽는다.
  $effect(() => { const timer = setInterval(() => void load(), UI.schedulePollMs); return () => clearInterval(timer); });

  const PRESETS = [['매일', [0, 1, 2, 3, 4, 5, 6]], ['평일', [1, 2, 3, 4, 5]], ['주말', [0, 6]]] as const;
  const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((d) => b.includes(d));
  const ruleOf = ({ action, every, hours, days, time, on }: ScheduleRule): ScheduleRule => ({ action, every, hours, days: [...days], time, on });
  const when = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const ready = $derived(draft !== null && (draft.rule.every === 'hours' || (draft.rule.days.length > 0 && draft.rule.time !== '')));
  const toggleDay = (day: number) => { if (draft) draft.rule.days = draft.rule.days.includes(day) ? draft.rule.days.filter((d) => d !== day) : [...draft.rule.days, day]; };

  /** 실패하면 이유는 위에 나오고 편집 내용은 그대로 둔다. */
  async function save() {
    if (!draft || saving) return;
    saving = true;
    const rule = ruleOf(draft.rule);
    if (rule.days.length === 0) rule.days = [...DEFAULT_SCHEDULE.days]; // 시간 간격 예약은 요일을 쓰지 않는다.
    if (rule.time === '') rule.time = DEFAULT_SCHEDULE.time;
    if ((await run('saveSchedule', { ...(draft.scheduleId ? { scheduleId: draft.scheduleId } : {}), rule })) === null) draft = null;
    saving = false;
    await load();
  }
  /** 바꾸지 못하면 눌린 표시를 저장된 값으로 되돌린다. */
  async function setOn({ scheduleId }: ScheduleInfo, box: HTMLInputElement) {
    await run('setScheduleOn', { scheduleId, on: box.checked });
    await load();
    box.checked = items?.find((i) => i.scheduleId === scheduleId)?.on ?? false;
  }
  async function remove(scheduleId: number) { await run('deleteSchedule', { scheduleId }); if (draft?.scheduleId === scheduleId) draft = null; await load(); }
  const chip = (on: boolean) => `btn ${on ? 'btn-primary' : ''}`;
</script>

{#snippet editor(d: { scheduleId?: number; rule: ScheduleRule })}
  <form class="card space-y-4 text-body" onsubmit={(e) => { e.preventDefault(); void save(); }}>
    <fieldset>
      <legend class="mb-1.5 font-medium">할 일</legend>
      <div class="flex flex-wrap gap-x-5 gap-y-1">
        {#each Object.entries(SCHEDULE_ACTION_LABELS) as [action, text] (action)}
          <label class="flex cursor-pointer items-center gap-2"><input type="radio" class="accent-accent" name="action" checked={d.rule.action === action} onchange={() => (d.rule.action = action as ScheduleAction)} />{text}</label>
        {/each}
      </div>
    </fieldset>
    <fieldset>
      <legend class="mb-1.5 font-medium">반복</legend>
      <div class="flex flex-wrap gap-x-5 gap-y-1">
        <label class="flex cursor-pointer items-center gap-2"><input type="radio" class="accent-accent" name="every" checked={d.rule.every === 'week'} onchange={() => (d.rule.every = 'week')} />요일과 시각</label>
        <label class="flex cursor-pointer items-center gap-2"><input type="radio" class="accent-accent" name="every" checked={d.rule.every === 'hours'} onchange={() => (d.rule.every = 'hours')} />시간 간격</label>
      </div>
      {#if d.rule.every === 'week'}
        <div class="mt-3 flex flex-wrap items-center gap-2">
          {#each DAY_ORDER as day (day)}<button type="button" class="{chip(d.rule.days.includes(day))} w-9 px-0" aria-label="{DAY_LABELS[day]}요일" aria-pressed={d.rule.days.includes(day)} onclick={() => toggleDay(day)}>{DAY_LABELS[day]}</button>{/each}
          <span class="mx-1 h-5 w-px bg-line"></span>
          {#each PRESETS as [text, days] (text)}<button type="button" class="btn" aria-pressed={same(days, d.rule.days)} onclick={() => (d.rule.days = [...days])}>{text}</button>{/each}
          <label class="ml-1 flex items-center gap-2">시각 <input class="field" type="time" required bind:value={d.rule.time} /></label>
        </div>
      {:else}
        <div class="mt-3 flex flex-wrap gap-2">
          {#each SCHEDULE.hours as hours (hours)}<button type="button" class={chip(d.rule.hours === hours)} aria-pressed={d.rule.hours === hours} onclick={() => (d.rule.hours = hours)}>{hours}시간마다</button>{/each}
        </div>
      {/if}
    </fieldset>
    <div class="flex items-center gap-2">
      <p class="muted mr-auto" aria-live="polite">{ready ? `${describeSchedule(d.rule)} · ${SCHEDULE_ACTION_LABELS[d.rule.action]}` : '요일과 시각을 고르세요.'}</p>
      <button type="button" class="btn" onclick={() => (draft = null)}>취소</button>
      <button class="btn btn-primary" disabled={!ready || saving}>저장</button>
    </div>
  </form>
{/snippet}

<div class="mb-1 flex items-center justify-between gap-4">
  <h2 class="heading">예약</h2>
  <button class="btn" disabled={draft !== null || items === null || items.length >= SCHEDULE.max} onclick={() => (draft = { rule: ruleOf(DEFAULT_SCHEDULE) })}>예약 추가</button>
</div>
<div class="muted mb-4 text-body">{#each SCHEDULE_NOTES as text (text)}<p>{text}</p>{/each}</div>

<ul class="space-y-3">
  {#if draft && !draft.scheduleId}<li>{@render editor(draft)}</li>{/if}
  {#each items ?? [] as item (item.scheduleId)}
    <li>
      {#if draft?.scheduleId === item.scheduleId}{@render editor(draft)}
      {:else}
        <div class="card flex items-center justify-between gap-4">
          <div class="min-w-0 text-body">
            <p class="font-medium">{describeSchedule(item)} · {SCHEDULE_ACTION_LABELS[item.action]}</p>
            <p class="muted">{item.nextAt ? `다음 실행 ${when(item.nextAt)}` : '꺼져 있습니다.'}</p>
            {#if item.lastAt}<p class="mt-1 {item.lastOk ? 'muted' : 'text-bad'}">지난 실행 {when(item.lastAt)}: {item.lastMessage}</p>{/if}
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <label class="mr-1 flex cursor-pointer items-center gap-2 text-body"><input type="checkbox" class="size-4 accent-accent" checked={item.on} onchange={(e) => setOn(item, e.currentTarget)} />켜기</label>
            <button class="btn" disabled={draft !== null} onclick={() => (draft = { scheduleId: item.scheduleId, rule: ruleOf(item) })}>고치기</button>
            <button class="btn" onclick={() => remove(item.scheduleId)}>삭제</button>
          </div>
        </div>
      {/if}
    </li>
  {:else}{#if items && !draft}<li class="muted text-body">예약이 없습니다. 예약을 추가하면 새 사진을 알아서 읽고 분류합니다.</li>{/if}{/each}
</ul>
