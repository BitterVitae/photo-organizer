<script lang="ts">
  import { t, locale } from '@photo-organizer/foundation';
  import type { Overview } from '@photo-organizer/api';
  let { overview }: { overview: Overview | null } = $props();
  const tiles = $derived(overview ? [[t`전체`, overview.total], [t`관리 폴더에 저장됨`, overview.saved], [t`iCloud 에만 있음`, overview.cloudOnly]] as const : []);
</script>

<header class="mb-4">
  <h2 class="heading">{t`현황`}</h2>
  <p class="muted">{overview?.lastCollectedAt ? t`마지막으로 읽은 시각 ${new Date(overview.lastCollectedAt).toLocaleString(locale())}` : t`아직 보관함을 읽지 않았습니다. 왼쪽 위의 버튼을 누르면 시작합니다.`}</p>
</header>
<div class="mb-4 grid grid-cols-3 gap-3">
  {#each tiles as [label, value] (label)}
    <div class="card"><p class="muted text-body">{label}</p><p class="text-2xl font-semibold tabular-nums">{value.toLocaleString(locale())}</p></div>
  {/each}
</div>
<div class="grid grid-cols-2 gap-3 lg:grid-cols-3">
  {#each overview?.groups ?? [] as g (g.name)}
    <section class="card">
      <h3 class="mb-2 text-body font-medium">{g.name}</h3>
      {#each g.rows as r (r.label)}<p class="flex justify-between text-body"><span class="muted">{r.label}</span><span class="tabular-nums">{r.count.toLocaleString(locale())}</span></p>{/each}
    </section>
  {/each}
</div>
