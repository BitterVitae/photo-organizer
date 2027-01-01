<script lang="ts">
  import type { PhotoItem } from '@photo-organizer/api';
  import type { PhotoClient } from '@photo-organizer/api/commands';
  import { CONTENTS, locale, t, themeName, type Content, type Theme } from '@photo-organizer/foundation';
  import Icon from './Icon.svelte';
  /** 사진 한 장을 크게 본다. 화살표로 앞뒤 사진을 보고 Esc 로 닫는다. */
  let { client, photo, onThemes, onError, onMove, onClose }: { client: PhotoClient; photo: PhotoItem; /** 사진의 내용을 고친 뒤 */ onThemes: (id: string, themes: Theme[]) => void; onError: (message: string) => void; /** 더 갈 곳이 없으면 null */ onMove: { previous: (() => void) | null; next: (() => void) | null }; onClose: () => void } = $props();

  let url = $state('');
  let failed = $state(false);
  const open = (node: HTMLDialogElement) => { node.showModal(); };
  // 작은 사진을 먼저 보여 주고 큰 사진이 오면 바꾼다.
  $effect(() => {
    const { id } = photo;
    let gone = false, shown = '', large = false;
    url = ''; failed = false;
    const show = (data: Uint8Array<ArrayBuffer>) => { const old = shown; url = shown = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })); if (old) URL.revokeObjectURL(old); };
    const small = client.thumbnail(id).then((data) => { if (data && !gone && !large) show(data); return data !== null; }).catch(() => false);
    void client.preview(id).catch(() => null).then(async (data) => {
      if (data && !gone) { large = true; show(data); } else if (!data && !(await small) && !gone) failed = true;
    });
    return () => { gone = true; if (shown) URL.revokeObjectURL(shown); };
  });
  function key(e: KeyboardEvent) {
    const move = e.key === 'ArrowLeft' ? onMove.previous : e.key === 'ArrowRight' ? onMove.next : null;
    if (move) { e.preventDefault(); move(); }
  }
  let marking = $state(false);
  async function mark(theme: Content, fits: boolean) {
    const { id } = photo;
    marking = true;
    const reply = await client.call('markContent', { photoId: id, theme, fits }).catch((e: Error) => ({ ok: false as const, message: e.message }));
    marking = false;
    if (reply.ok) onThemes(id, reply.value); else { onClose(); onError(reply.message); }
  }
  const when = $derived(photo.capturedLocal ? new Date(photo.capturedLocal.slice(0, 19)).toLocaleString(locale(), { dateStyle: 'long', timeStyle: 'short' }) : t`날짜 없음`);
  const arrow = 'grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-raised text-ink hover:bg-hover disabled:cursor-default disabled:opacity-30';
</script>

<!-- 끝까지 가서 화살표 버튼이 꺼지면 초점이 사라지므로 창 전체에서 키를 받는다. -->
<svelte:window onkeydown={key} />
<dialog use:open class="m-0 h-screen max-h-none w-screen max-w-none bg-black/90 text-ink" aria-label={t`사진 크게 보기`} onclose={onClose}>
  <div class="flex h-full flex-col gap-3 p-4">
    <div class="flex items-start justify-between gap-4 text-body">
      <div class="min-w-0"><p class="font-medium">{when}</p><p class="muted">{[photo.place, photo.isVideo && t`동영상은 첫 장면만 보입니다.`, photo.cloudOnly && t`원본이 iCloud 에만 있어 미리보기로 보입니다.`].filter(Boolean).join(' · ')}</p></div>
      <!-- svelte-ignore a11y_autofocus -->
      <button class="btn" autofocus onclick={onClose}>{t`닫기`}</button>
    </div>
    <div class="flex min-h-0 flex-1 items-center gap-3">
      <button class={arrow} aria-label={t`앞 사진`} disabled={!onMove.previous} onclick={() => onMove.previous?.()}><span class="rotate-180"><Icon name="chevron" /></span></button>
      <div class="relative grid h-full min-w-0 flex-1 place-items-center">
        {#if url}<img class="absolute inset-0 h-full w-full object-contain" src={url} alt={t`${when} 사진`} />{:else}<p class="muted">{failed ? t`미리보기가 없습니다.` : t`불러오는 중`}</p>{/if}
      </div>
      <button class={arrow} aria-label={t`다음 사진`} disabled={!onMove.next} onclick={() => onMove.next?.()}><Icon name="chevron" /></button>
    </div>
    <div class="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label={t`사진 내용`}>
      <span class="muted mr-1">{t`사진 내용`}</span>
      {#each CONTENTS as theme (theme)}{@const on = photo.themes.includes(theme)}<button type="button" class="btn {on ? 'border-accent text-accent' : ''}" aria-pressed={on} disabled={marking} title={on ? t`누르면 이 내용에서 뺍니다.` : t`누르면 이 내용에 넣습니다.`} onclick={() => mark(theme, !on)}>{themeName(theme)}</button>{/each}
    </div>
  </div>
</dialog>
