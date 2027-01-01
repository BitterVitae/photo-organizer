<script lang="ts">
  import type { Overview } from '@photo-organizer/api';
  let { overview, busy, onCollect }: { overview: Overview | null; busy: boolean; onCollect: () => void } = $props();
  const tiles = $derived(overview ? [['전체', overview.total], ['관리 폴더에 저장됨', overview.saved], ['iCloud 에만 있음', overview.cloudOnly]] as const : []);
</script>

<header class="mb-4 flex items-center justify-between">
  <div>
    <h2 class="text-lg font-semibold">현황</h2>
    <p class="muted text-sm">{overview?.lastCollectedAt ? `마지막으로 읽은 시각 ${new Date(overview.lastCollectedAt).toLocaleString('ko-KR')}` : '아직 보관함을 읽지 않았습니다.'}</p>
  </div>
  <button class="btn btn-primary" disabled={busy} onclick={onCollect}>보관함 읽기</button>
</header>
<div class="mb-4 grid grid-cols-3 gap-3">
  {#each tiles as [label, value] (label)}
    <div class="card"><p class="muted text-sm">{label}</p><p class="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p></div>
  {/each}
</div>
<div class="grid grid-cols-2 gap-3 lg:grid-cols-3">
  {#each overview?.groups ?? [] as g (g.name)}
    <section class="card">
      <h3 class="mb-2 text-sm font-medium">{g.name}</h3>
      {#each g.rows as r (r.label)}<p class="flex justify-between text-sm"><span class="muted">{r.label}</span><span class="tabular-nums">{r.count.toLocaleString()}</span></p>{/each}
    </section>
  {/each}
</div>
