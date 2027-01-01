<script lang="ts">
  import type { CustomStrategy } from '@photo-organizer/api';
  import { LAYOUT_PARTS, NEW_GROUPING, NEW_LAYOUT, type GroupingPreview, type GroupingRule, type LayoutPart, type LayoutRule } from '@photo-organizer/api/custom';
  import { CUSTOM, locale, t } from '@photo-organizer/foundation';
  import { untrack } from 'svelte';
  import Steps from './Steps.svelte';
  import type { Call } from './types.ts';
  /** 정리 방식을 새로 만드는 칸. from 을 주면 그 값에서 시작한다. */
  let { kind, from, revision, call, onSaved, onClose }: { kind: CustomStrategy['kind']; from: CustomStrategy | null; revision: number; call: Call; onSaved: (id: string) => void; onClose: () => void } = $props();

  let name = $state(''), saving = $state(false);
  let grouping = $state<GroupingRule>(untrack(() => $state.snapshot(from?.kind === 'classifier' ? from.rule : NEW_GROUPING) as GroupingRule));
  let layout = $state<LayoutRule>(untrack(() => $state.snapshot(from?.kind === 'layout' ? from.rule : NEW_LAYOUT) as LayoutRule));
  let examples = $state<string[]>([]);
  $effect(() => {
    if (kind !== 'layout') return;
    const rule = $state.snapshot(layout);
    let current = true;
    void call('previewLayout', { rule }).then((r) => { if (current) examples = r ?? []; });
    return () => { current = false; };
  });

  const parts = Object.keys(LAYOUT_PARTS) as LayoutPart[];
  /** 이미 고른 단계와, 사건 이름 두 가지를 함께 고르는 것은 막는다. */
  const taken = (part: LayoutPart, at: number) => layout.levels.some((l, i) => i !== at && (l === part || (l.startsWith('event') && part.startsWith('event'))));
  const setLevel = (at: number, part: string) => { layout.levels = part ? layout.levels.with(at, part as LayoutPart) : layout.levels.toSpliced(at, 1); };
  const addLevel = () => { const next = parts.find((p) => !taken(p, -1)); if (next) layout.levels.push(next); };
  /** 미리 본 단계. 그 뒤에 고치면 숫자가 맞지 않으므로 감춘다. */
  let tried = $state<{ of: string; result: GroupingPreview } | null>(null), previewing = $state(false);
  const preview = $derived(tried && tried.of === JSON.stringify(grouping) ? tried.result : null);
  async function tryOut() {
    previewing = true;
    const rule = $state.snapshot(grouping) as GroupingRule, result = await call('previewGrouping', { rule });
    previewing = false;
    if (result) tried = { of: JSON.stringify(rule), result };
  }
  async function save() {
    saving = true;
    const strategy = (kind === 'layout' ? { kind, name, rule: $state.snapshot(layout) } : { kind, name, rule: $state.snapshot(grouping) }) as CustomStrategy;
    const made = await call('addStrategy', { strategy });
    saving = false;
    if (made) onSaved(made.id);
  }
</script>

<form class="card mt-3 grid gap-3 text-body" onsubmit={(e) => { e.preventDefault(); void save(); }}>
  <label class="grid gap-1"><span class="font-medium">{t`이름`}</span><input class="field max-w-80" bind:value={name} maxlength={CUSTOM.name} required /></label>
  {#if kind === 'classifier'}
    <div>
      <p class="mb-1 font-medium">{t`묶는 순서`}</p>
      <Steps bind:steps={grouping.steps} {preview} {revision} {call} />
      <div class="mt-3 flex flex-wrap items-center gap-3"><button type="button" class="btn" disabled={previewing} onclick={(e) => { if (e.currentTarget.form?.reportValidity()) void tryOut(); }}>{t`지금 사진으로 미리 보기`}</button>
        {#if preview}<span class="text-muted">{t`사건 ${preview.events.toLocaleString(locale())}개가 됩니다. 이미 확정한 사건은 그대로 둡니다.`}</span>{/if}</div>
    </div>
  {:else}
    <fieldset>
      <legend class="mb-1 font-medium">{t`폴더 단계`}</legend>
      <div class="flex flex-wrap items-center gap-2">
        <span class="field text-muted">{t`연도`}</span>
        {#each layout.levels as level, at (at)}
          <span class="text-faint" aria-hidden="true">›</span>
          <select class="field" aria-label={t`${at + 2}번째 단계`} value={level} onchange={(e) => setLevel(at, e.currentTarget.value)}>
            {#each parts as part (part)}<option value={part} disabled={taken(part, at)}>{t(LAYOUT_PARTS[part])}</option>{/each}
            {#if layout.levels.length > 1}<option value="">{t`이 단계 빼기`}</option>{/if}
          </select>
        {/each}
        {#if parts.some((p) => !taken(p, -1))}<button type="button" class="btn" onclick={addLevel}>{t`단계 더하기`}</button>{/if}
      </div>
      <p class="muted mt-1">{t`마지막 단계가 사진이 들어가는 앨범이고, 그 앞은 폴더입니다.`}</p>
    </fieldset>
    <label class="flex w-fit cursor-pointer items-center gap-2"><input type="checkbox" class="size-4 accent-accent" bind:checked={layout.themes} />{t`내용별 앨범에도 함께 넣기`}</label>
    <div><p class="font-medium">{t`이렇게 만들어집니다`}</p>{#each examples as path (path)}<code class="mt-1 block font-sans text-small break-all text-faint">{path}</code>{/each}</div>
  {/if}
  <div class="flex gap-2"><button class="btn btn-primary" disabled={saving || !name.trim()}>{t`목록에 추가`}</button><button type="button" class="btn" onclick={onClose}>{t`취소`}</button></div>
</form>
