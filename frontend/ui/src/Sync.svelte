<script lang="ts">
  import type { PlanSummary } from '@photo-organizer/api';
  import { describeFailures, describePlan, describeProgress, describeUnverified, isOpenPlan, NOTHING_TO_SYNC, PHOTOS_UNCHANGED, PLAN_STATUS_LABELS } from '@photo-organizer/api/plan';
  import type { Call } from './types.ts';
  let { busy, revision, run, call, unverified }: { busy: boolean; revision: number; run: Call; call: Call; unverified: number } = $props();

  let plans = $state<PlanSummary[]>([]);
  let limit = $state<number | null>(20);
  let note = $state('');
  const load = async () => { plans = ((await call('listPlans', {})) ?? plans).toReversed(); };
  $effect(() => { void revision; void load(); });

  async function create(count?: number) {
    const plan = await run('createPlan', count ? { limit: count } : {});
    note = plan === null ? NOTHING_TO_SYNC : '';
    await load();
  }
  const act = async (name: 'requestApproval' | 'resumePlan' | 'cancelPlan', planId: number) => { await run(name, { planId }); await load(); };
  const warning = $derived(describeUnverified(unverified));
</script>

<h2 class="text-lg font-semibold">동기화</h2>
<p class="muted mb-4 text-sm">계획을 만든 뒤 승인해야 실행됩니다. {PHOTOS_UNCHANGED}</p>
<div class="mb-2 flex items-center gap-2">
  <label class="flex items-center gap-2 text-sm">시험할 사진 수
    <input class="w-20 rounded-md border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700" type="number" min="1" step="1" bind:value={limit} />
  </label>
  <button class="btn" disabled={busy || !limit || limit < 1 || !Number.isInteger(limit)} onclick={() => create(limit ?? undefined)}>시험 계획 만들기</button>
  <button class="btn" disabled={busy} onclick={() => create()}>전체 계획 만들기</button>
</div>
<p class="muted mb-2 h-5 text-sm" aria-live="polite">{note}</p>
{#if warning}<p class="mb-4 text-sm text-red-600 dark:text-red-400">{warning}</p>{/if}
<ul class="space-y-3">
  {#each plans as p (p.planId)}
    <li class="card flex items-center justify-between gap-4">
      <div class="text-sm">
        <p class="font-medium">계획 {p.planId} · {PLAN_STATUS_LABELS[p.status]}</p>
        {#each [...describePlan(p), describeProgress(p)] as text (text)}<p class="muted">{text}</p>{/each}
        {#each describeFailures(p) as text (text)}<p class="mt-1 break-all text-red-600 dark:text-red-400">{text}</p>{/each}
      </div>
      <div class="flex shrink-0 gap-2">
        {#if p.status === 'proposed'}<button class="btn btn-primary" disabled={busy} onclick={() => act('requestApproval', p.planId)}>승인하기</button>{/if}
        {#if p.status === 'approved'}<button class="btn btn-primary" disabled={busy} onclick={() => act('resumePlan', p.planId)}>이어서 실행</button>{/if}
        {#if isOpenPlan(p)}<button class="btn" disabled={busy} onclick={() => act('cancelPlan', p.planId)}>취소</button>{/if}
      </div>
    </li>
  {:else}<li class="muted text-sm">아직 만든 계획이 없습니다.</li>{/each}
</ul>
