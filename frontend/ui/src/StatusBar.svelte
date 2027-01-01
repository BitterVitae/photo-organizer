<script lang="ts">
  import { t, locale } from '@photo-organizer/foundation';
  import type { JobState, Overview } from '@photo-organizer/api';
  let { job, overview, offline }: { job: JobState | null; overview: Overview | null; offline: boolean } = $props();
  const JOB = { collect: t`보관함 읽는 중`, analyze: t`사건으로 묶는 중`, albums: t`사진 앱에 앨범 만드는 중`, confirm: t`Mac 확인 창에서 승인을 기다리는 중`, sync: t`동기화 중`, maintain: t`점검 중`, idle: t`대기 중` } as const;
  const busy = $derived(job !== null && job.kind !== 'idle');
  const label = $derived(offline ? t`연결 끊김` : job ? JOB[job.kind] : t`연결하는 중`);
  const tone = $derived(offline ? 'bg-bad' : job?.kind === 'confirm' ? 'bg-warn' : busy ? 'bg-accent' : 'bg-ok');
  const percent = $derived(busy && job?.total ? Math.min(100, Math.round(((job.done + job.failed) / job.total) * 100)) : null);
</script>

<footer class="flex h-7 shrink-0 items-center gap-4 border-t border-line bg-surface px-3 text-bodyall text-muted">
  <span class="flex min-w-0 items-center gap-2" role="status">
    <span class="size-2 shrink-0 rounded-full {tone}"></span>
    <span class="truncate {busy ? 'text-ink' : ''}">{label}</span>
    {#if percent !== null && job}
      <span class="h-1 w-32 overflow-hidden rounded-full bg-selected"><span class="block h-full bg-accent" style:width="{percent}%"></span></span>
      <span class="tabular-nums">{(job.done + job.failed).toLocaleString(locale())}/{job.total.toLocaleString(locale())}</span>
    {/if}
    {#if busy && job?.failed}<span class="text-bad">{t`실패 ${job.failed.toLocaleString(locale())}`}</span>{/if}
  </span>
  {#if overview}
    <span class="ml-auto flex shrink-0 items-center gap-3 tabular-nums">
      <span>{t`사진 ${overview.total.toLocaleString(locale())}`}</span><span>{t`저장됨 ${overview.saved.toLocaleString(locale())}`}</span>
      {#if overview.lastCollectedAt}<span class="text-faint">{t`마지막 읽기 ${new Date(overview.lastCollectedAt).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}`}</span>{/if}
    </span>
  {/if}
</footer>
