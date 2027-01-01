<script lang="ts">
  import { CONDITIONS, FOUND_AS, monthName, newCondition, newWhen, type Condition, type ConditionHints, type When } from '@photo-organizer/api/custom';
  import { weekdayName } from '@photo-organizer/api/schedule';
  import { categoryName, CUSTOM, t, THEMES, themeName, type Theme } from '@photo-organizer/foundation';
  import Conditions from './Conditions.svelte';
  /** 괄호 하나. 안에 조건과 또 다른 괄호를 둔다. */
  let { when = $bindable(), hints, onRemove }: { when: When; hints: ConditionHints | null; onRemove?: () => void } = $props();
  const id = $props.id();

  const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1), DAYS = [1, 2, 3, 4, 5, 6, 0], HOURS = Array.from({ length: 24 }, (_, i) => i);
  const kinds = Object.keys(CONDITIONS) as Condition['on'][];
  const remove = (at: number) => { when.items = when.items.toSpliced(at, 1); };
  const change = (at: number, on: string) => { when.items[at] = newCondition(on as Condition['on']); };
  /** 마지막 하나는 남긴다. 빈 조건은 저장할 수 없다. */
  const flip = (c: Extract<Condition, { on: 'months' | 'weekdays' }>, n: number) => { const next = c.in.includes(n) ? c.in.filter((x) => x !== n) : [...c.in, n].sort((a, b) => a - b); if (next.length) c.in = next; };
  const chip = (on: boolean) => `btn px-2 ${on ? 'border-accent text-accent' : ''}`;
</script>

<fieldset class="min-w-0 rounded-lg border border-line-strong p-3">
  <div class="mb-2 flex flex-wrap items-center gap-2">
    <select class="field font-medium" aria-label={t`이 괄호를 잇는 방법`} bind:value={when.join}><option value="and">{t`모두 맞을 때 (그리고)`}</option><option value="or">{t`하나라도 맞을 때 (또는)`}</option></select>
    <label class="flex cursor-pointer items-center gap-1.5"><input type="checkbox" class="size-4 accent-accent" bind:checked={when.not} />{t`괄호 전체 뒤집기`}</label>
    {#if onRemove}<button type="button" class="btn ml-auto" onclick={onRemove}>{t`괄호 지우기`}</button>{/if}
  </div>
  <div class="grid gap-2">
    {#each when.items as c, at (at)}
      {#if at}<span class="text-small font-medium text-accent">{when.join === 'and' ? t`그리고` : t`또는`}</span>{/if}
      {#if c.on === 'group'}<Conditions bind:when={() => c, (v) => (when.items[at] = v)} {hints} {...(when.items.length > 1 ? { onRemove: () => remove(at) } : {})} />
      {:else}
        <div class="flex flex-wrap items-center gap-2">
          <select class="field" aria-label={t`조건 종류`} value={c.on} onchange={(e) => change(at, e.currentTarget.value)}>{#each kinds as k (k)}<option value={k}>{t(CONDITIONS[k])}</option>{/each}</select>
          {#if c.on === 'place' || c.on === 'scene'}
            <input class="field w-56" aria-label={t(CONDITIONS[c.on])} list="{id}-{c.on}" bind:value={c.text} maxlength={CUSTOM.text} required placeholder={c.on === 'place' ? t`이 말이 들어간 장소` : t`목록에서 고르세요`} />
          {:else if c.on === 'theme'}<select class="field" aria-label={t(CONDITIONS.theme)} bind:value={c.is}>{#each Object.keys(THEMES) as Theme[] as code (code)}<option value={code}>{themeName(code)}</option>{/each}</select>
          {:else if c.on === 'category'}<select class="field" aria-label={t(CONDITIONS.category)} bind:value={c.is}>{#each FOUND_AS as code (code)}<option value={code}>{categoryName(code)}</option>{/each}</select>
          {:else if c.on === 'dates'}<input type="date" class="field" aria-label={t`시작일`} bind:value={c.from} max={c.to} required /><span>~</span><input type="date" class="field" aria-label={t`마지막 날`} bind:value={c.to} min={c.from} required />
          {:else if c.on === 'months'}<span class="flex flex-wrap gap-1">{#each MONTHS as m (m)}<button type="button" class={chip(c.in.includes(m))} aria-pressed={c.in.includes(m)} onclick={() => flip(c, m)}>{monthName(m)}</button>{/each}</span>
          {:else if c.on === 'weekdays'}<span class="flex flex-wrap gap-1">{#each DAYS as d (d)}<button type="button" class={chip(c.in.includes(d))} aria-pressed={c.in.includes(d)} onclick={() => flip(c, d)}>{weekdayName(d)}</button>{/each}</span>
          {:else}<select class="field" aria-label={t`시작 시각`} bind:value={c.from}>{#each HOURS as h (h)}<option value={h}>{h}:00</option>{/each}</select><span>~</span><select class="field" aria-label={t`끝 시각`} bind:value={c.to}>{#each HOURS as h (h)}<option value={h}>{h}:00</option>{/each}</select>{/if}
          <label class="flex cursor-pointer items-center gap-1.5"><input type="checkbox" class="size-4 accent-accent" bind:checked={c.not} />{t`아님`}</label>
          {#if when.items.length > 1}<button type="button" class="btn px-2" aria-label={t`조건 지우기`} title={t`조건 지우기`} onclick={() => remove(at)}>✕</button>{/if}
        </div>
      {/if}
    {/each}
  </div>
  <div class="mt-3 flex flex-wrap gap-2"><button type="button" class="btn" onclick={() => when.items.push(newCondition('place'))}>{t`조건 더하기`}</button><button type="button" class="btn" onclick={() => when.items.push(newWhen())}>{t`괄호 더하기`}</button></div>
  <datalist id="{id}-place">{#each hints?.places ?? [] as x (x)}<option value={x}></option>{/each}</datalist>
  <datalist id="{id}-scene">{#each hints?.scenes ?? [] as x (x)}<option value={x}></option>{/each}</datalist>
</fieldset>
