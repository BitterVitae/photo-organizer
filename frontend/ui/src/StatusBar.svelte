<script lang="ts">
  import type { JobState, Overview } from '@photo-organizer/api';
  let { job, overview, offline }: { job: JobState | null; overview: Overview | null; offline: boolean } = $props();
  const JOB = { collect: '보관함 읽는 중', analyze: '사건으로 묶는 중', albums: '사진 앱에 앨범 만드는 중', confirm: 'Mac 확인 창에서 승인을 기다리는 중', sync: '동기화 중', idle: '대기 중' } as const;
  const busy = $derived(job !== null && job.kind !== 'idle');
  const label = $derived(offline ? '연결 끊김' : job ? JOB[job.kind] : '연결하는 중');
  const tone = $derived(offline ? 'bg-bad' : job?.kind === 'confirm' ? 'bg-warn' : busy ? 'bg-accent' : 'bg-ok');
  const percent = $derived(busy && job?.total ? Math.min(100, Math.round(((job.done + job.failed) / job.total) * 100)) : null);
</script>

<footer class="flex h-7 shrink-0 items-center gap-4 border-t border-line bg-surface px-3 text-bodyall text-muted">
  <span class="flex min-w-0 items-center gap-2" role="status">
    <span class="size-2 shrink-0 rounded-full {tone}"></span>
    <span class="truncate {busy ? 'text-ink' : ''}">{label}</span>
    {#if percent !== null && job}
      <span class="h-1 w-32 overflow-hidden rounded-full bg-selected"><span class="block h-full bg-accent" style:width="{percent}%"></span></span>
      <span class="tabular-nums">{(job.done + job.failed).toLocaleString()}/{job.total.toLocaleString()}</span>
    {/if}
    {#if busy && job?.failed}<span class="text-bad">실패 {job.failed.toLocaleString()}</span>{/if}
  </span>
  {#if overview}
    <span class="ml-auto flex shrink-0 items-center gap-3 tabular-nums">
      <span>사진 {overview.total.toLocaleString()}</span><span>저장됨 {overview.saved.toLocaleString()}</span>
      {#if overview.lastCollectedAt}<span class="text-faint">마지막 읽기 {new Date(overview.lastCollectedAt).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })}</span>{/if}
    </span>
  {/if}
</footer>
