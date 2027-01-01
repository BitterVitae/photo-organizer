<script lang="ts">
  import type { PlanSummary, QuickSync } from '@photo-organizer/api';
  import { describeFailures, describePlan, describeProgress, describeUnverified, isOpenPlan, NOTHING_TO_SYNC, PHOTOS_UNCHANGED, PLAN_STATUS_LABELS, QUICK_SYNC_LABEL, QUICK_SYNC_NOTES } from '@photo-organizer/api/plan';
  import type { Call } from './types.ts';
  let { busy, revision, run, call, unverified }: { busy: boolean; revision: number; run: Call; call: Call; unverified: number } = $props();

  let plans = $state<PlanSummary[]>([]);
  let limit = $state<number | null>(20);
  let note = $state('');
  let quick = $state<QuickSync | null>(null);
  const loadQuick = async () => { quick = (await call('getQuickSync', {})) ?? quick; };
  // 승인이 끝나는 순간 저장된 값을 읽는다. 전체 새로고침(revision)을 기다리면 잠깐 꺼진 것으로 보인다.
  $effect(() => { void revision; void busy; void loadQuick(); });
  const load = async () => { plans = ((await call('listPlans', {})) ?? plans).toReversed(); };
  $effect(() => { void revision; void load(); });

  async function create(count?: number) {
    const plan = await run('createPlan', count ? { limit: count } : {});
    note = plan === null ? NOTHING_TO_SYNC : '';
    await load();
  }
  const act = async (name: 'requestApproval' | 'resumePlan' | 'cancelPlan', planId: number) => { await run(name, { planId }); await load(); };
  /** 켜는 것은 확인 창에서 승인해야 정해지므로, 누른 표시를 되돌려 두고 저장된 값을 다시 읽는다. */
  async function setQuick(box: HTMLInputElement) {
    const on = box.checked;
    box.checked = !on;
    await run('setQuickSync', { on }); await loadQuick();
  }
  const warning = $derived(describeUnverified(unverified));
</script>

<h2 class="heading">동기화</h2>
<p class="muted mb-4 text-body">여기서 만든 계획은 승인해야 실행됩니다. {PHOTOS_UNCHANGED}</p>
{#if quick?.available}
  <div class="card mb-4 text-body">
    <label class="flex w-fit cursor-pointer items-center gap-2 font-medium">
      <input type="checkbox" class="size-4 accent-accent" checked={quick.on} disabled={busy && !quick.on} aria-describedby="quick-notes" onchange={(e) => setQuick(e.currentTarget)} />{QUICK_SYNC_LABEL}
    </label>
    <div id="quick-notes" class="muted mt-1 pl-6">{#each QUICK_SYNC_NOTES as text (text)}<p>{text}</p>{/each}</div>
  </div>
{/if}
<div class="mb-2 flex items-center gap-2">
  <label class="flex items-center gap-2 text-body">시험할 사진 수
    <input class="field w-20" type="number" min="1" step="1" bind:value={limit} />
  </label>
  <button class="btn" disabled={busy || !limit || limit < 1 || !Number.isInteger(limit)} onclick={() => create(limit ?? undefined)}>시험 계획 만들기</button>
  <button class="btn" disabled={busy} onclick={() => create()}>전체 계획 만들기</button>
</div>
<p class="muted mb-2 h-5 text-body" aria-live="polite">{note}</p>
{#if warning}<p class="mb-4 text-body text-bad">{warning}</p>{/if}
<ul class="space-y-3">
  {#each plans as p (p.planId)}
    <li class="card flex items-center justify-between gap-4">
      <div class="text-body">
        <p class="font-medium">계획 {p.planId} · {PLAN_STATUS_LABELS[p.status]}</p>
        {#each [...describePlan(p), describeProgress(p)] as text (text)}<p class="muted">{text}</p>{/each}
        {#each describeFailures(p) as text (text)}<p class="mt-1 break-all text-bad">{text}</p>{/each}
      </div>
      <div class="flex shrink-0 gap-2">
        {#if p.status === 'proposed'}<button class="btn btn-primary" disabled={busy} onclick={() => act('requestApproval', p.planId)}>승인하기</button>{/if}
        {#if p.status === 'approved'}<button class="btn btn-primary" disabled={busy} onclick={() => act('resumePlan', p.planId)}>이어서 실행</button>{/if}
        {#if isOpenPlan(p)}<button class="btn" disabled={busy} onclick={() => act('cancelPlan', p.planId)}>취소</button>{/if}
      </div>
    </li>
  {:else}<li class="muted text-body">아직 만든 계획이 없습니다.</li>{/each}
</ul>
