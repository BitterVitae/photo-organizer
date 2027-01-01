<script lang="ts">
  import type { PhotoItem } from '@photo-organizer/api';
  import type { PhotoClient } from '@photo-organizer/api/commands';
  import { THEMES, t } from '@photo-organizer/foundation';
  import Cover from './Cover.svelte';
  let { client, photo }: { client: PhotoClient; photo: PhotoItem } = $props();
  const time = $derived(photo.capturedLocal?.slice(11, 16) ?? '');
  const tags = $derived([photo.theme && photo.theme !== 'OTHER' && t(THEMES[photo.theme]), photo.isVideo && t`동영상`, photo.isScreenshot && t`캡처`, photo.saved ? t`저장됨` : photo.cloudOnly && 'iCloud'].filter(Boolean).join(' · '));
</script>

<figure class="overflow-hidden rounded-md border border-line bg-surface text-left" title={[photo.place, photo.reason].filter(Boolean).join('\n')}>
  <Cover {client} id={photo.id} alt={t`${photo.capturedLocal ?? t`날짜 없는`} 사진`} />
  <figcaption class="truncate px-2 py-1 text-caption">{time} <span class="muted">{photo.place ?? ''}</span><br /><span class="muted">{tags || '\u00a0'}</span></figcaption>
</figure>
