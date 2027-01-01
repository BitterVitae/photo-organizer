<script lang="ts">
  import { describeWhen, newStep, SESSION_HOURS, SPANS, SPLITTABLE, STEPS, type ConditionHints, type GroupingPreview, type Step } from '@photo-organizer/api/custom';
  import { categoryName, CUSTOM, LIMITS, locale, MONTHLY, t } from '@photo-organizer/foundation';
  import Conditions from './Conditions.svelte';
  import type { Call } from './types.ts';
  /** 묶기의 단계를 사용자가 정한 순서대로 둔다. preview 는 지금 단계와 맞을 때만 넘겨받는다. */
  let { steps = $bindable(), preview, revision, call }: { steps: Step[]; preview: GroupingPreview | null; revision: number; call: Call } = $props();

  let hints = $state<ConditionHints | null>(null), categories = $state<{ code: string; name: string }[]>([]);
  $effect(() => {
    void revision;
    void call('getConditionHints', {}).then((r) => { hints = r ?? null; });
    void call('getClassification', {}).then((r) => { categories = r?.categories.filter((c) => c.code !== 'UNKNOWN') ?? []; });
  });
  let adding = $state<Step['use']>('rule');
  const kinds = Object.keys(STEPS) as Step['use'][];
  const move = (at: number, by: number) => { const list = [...steps], [step] = list.splice(at, 1); list.splice(at + by, 0, step!); steps = list; };
  const copy = (at: number) => { steps = steps.toSpliced(at + 1, 0, $state.snapshot(steps[at]!) as Step); };
  const count = (n: number) => n.toLocaleString(locale());
</script>

<ol class="grid gap-2">
  {#each steps as step, at (step)}
    <li class="min-w-0 rounded-lg border border-line bg-raised p-3">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-semibold tabular-nums">{at + 1}.</span><span class="font-medium">{t(STEPS[step.use])}</span>
        {#if preview?.steps[at]}<span class="text-small text-faint">{preview.steps[at].matched === null ? t`여기까지 사건 ${count(preview.steps[at].events)}개` : t`사진 ${count(preview.steps[at].matched)}장이 맞음`}</span>{/if}
        <span class="ml-auto flex gap-1">
          <button type="button" class="btn px-2" aria-label={t`${at + 1}단계 위로`} title={t`위로`} disabled={at === 0} onclick={() => move(at, -1)}>↑</button>
          <button type="button" class="btn px-2" aria-label={t`${at + 1}단계 아래로`} title={t`아래로`} disabled={at === steps.length - 1} onclick={() => move(at, 1)}>↓</button>
          <button type="button" class="btn" aria-label={t`${at + 1}단계 복사`} onclick={() => copy(at)}>{t`복사`}</button>
          <button type="button" class="btn" aria-label={t`${at + 1}단계 삭제`} onclick={() => (steps = steps.toSpliced(at, 1))}>{t`삭제`}</button>
        </span>
      </div>
      {#if step.use === 'keep'}
        <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1">{#each SPLITTABLE as code (code)}<label class="flex cursor-pointer items-center gap-2"><input type="checkbox" class="size-4 accent-accent" value={code} bind:group={step.keep} />{categoryName(code)}</label>{/each}</div>
        <p class="muted mt-1">{t`고르지 않은 것은 월별 일상에 모읍니다. 캡처와 받은 사진은 언제나 따로 모읍니다.`}</p>
      {:else if step.use === 'join'}<label class="mt-2 flex items-center gap-2"><input type="number" class="field w-20" min="1" max={CUSTOM.maxJoinDays} bind:value={step.days} required />{t`일 안에 다시 떠나면 한 여행`}</label>
      {:else if step.use === 'busy'}<label class="mt-2 flex items-center gap-2"><input type="number" class="field w-20" min="2" max={CUSTOM.maxPhotos} bind:value={step.photos} required />{t`장 이상 찍은 날`}</label>
      {:else if step.use === 'split'}
        <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <label class="flex cursor-pointer items-center gap-2"><input type="checkbox" class="size-4 accent-accent" bind:checked={step.day} disabled={!step.hours} />{t`날짜가 바뀌면`}</label>
          <label class="flex cursor-pointer items-center gap-2"><input type="checkbox" class="size-4 accent-accent" checked={step.hours > 0} disabled={!step.day} onchange={(e) => (step.hours = e.currentTarget.checked ? SESSION_HOURS : 0)} />{t`한동안 찍지 않으면`}</label>
          {#if step.hours}<label class="flex items-center gap-2"><input type="number" class="field w-20" min="1" max={CUSTOM.maxSessionHours} value={step.hours} required onchange={(e) => { const n = e.currentTarget.valueAsNumber; if (n >= 1) step.hours = n; else e.currentTarget.value = String(step.hours); }} />{t`시간 넘게`}</label>{/if}
        </div>
      {:else if step.use === 'rule'}
        <div class="mt-2 grid gap-3">
          <div class="flex flex-wrap items-center gap-3">
            <label class="flex items-center gap-2">{t`사건 이름`}<input class="field w-44" bind:value={step.title} maxlength={LIMITS.eventTitle} required /></label>
            <label class="flex items-center gap-2">{t`카테고리`}<select class="field" bind:value={step.category}>{#each categories as c (c.code)}<option value={c.code}>{c.name}</option>{/each}</select></label>
            <label class="flex items-center gap-2">{t`나누기`}<select class="field" bind:value={step.span}>{#each Object.entries(SPANS) as [code, name] (code)}<option value={code}>{t(name)}</option>{/each}</select></label>
            <label class="flex items-center gap-2">{t`하루 최소`}<input type="number" class="field w-20" min="1" max={CUSTOM.maxPhotos} bind:value={step.perDay} required />{t`장`}</label>
          </div>
          {#if MONTHLY.includes(step.category)}<p class="muted">{t`이 카테고리는 사건 이름을 쓰지 않고 월별 앨범에 모읍니다.`}</p>{/if}
          <Conditions bind:when={step.when} {hints} />
          <p class="muted">{t`새벽 4시 전에 찍은 사진은 전날로 봅니다. 캡처와 받은 사진은 '위의 방법으로 나눈 결과' 에서 골랐을 때만 들어갑니다.`}</p>
          <p class="break-words"><span class="font-medium">{t`조건식`}</span> <code class="font-sans text-muted">{describeWhen(step.when)}</code></p>
        </div>
      {/if}
    </li>
  {/each}
</ol>
<div class="mt-2 flex flex-wrap items-center gap-2">
  <select class="field" aria-label={t`더할 단계`} bind:value={adding}>{#each kinds as k (k)}<option value={k}>{t(STEPS[k])}</option>{/each}</select>
  <button type="button" class="btn" onclick={() => steps.push(newStep(adding))}>{t`단계 더하기`}</button>
</div>
<p class="muted mt-2">{t`여행·등산·전시·공연을 알아보는 기본 방식 위에 1번부터 차례로 모두 적용합니다. 내 규칙으로 뺀 사진은 그 뒤 단계가 바꾸지 않으므로, 먼저 놓은 것이 우선입니다.`}</p>
