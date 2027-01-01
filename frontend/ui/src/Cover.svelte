<script lang="ts">
  import type { PhotoClient } from '@photo-organizer/api/commands';
  /** 화면에 들어올 때만 읽는 작은 사진 */
  let { client, id, alt }: { client: PhotoClient; id: string; alt: string } = $props();
  let url = $state('');
  function lazy(node: HTMLElement) {
    let gone = false;
    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      const data = await client.thumbnail(id);
      if (data && !gone) url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
    }, { rootMargin: '300px' });
    observer.observe(node);
    return { destroy() { gone = true; observer.disconnect(); if (url) URL.revokeObjectURL(url); } };
  }
</script>

<div use:lazy class="aspect-square bg-neutral-200 dark:bg-neutral-800">{#if url}<img class="h-full w-full object-cover" src={url} {alt} />{/if}</div>
