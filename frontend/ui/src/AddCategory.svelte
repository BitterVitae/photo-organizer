<script lang="ts">
  import { emojiOf, LIMITS, plainName, t, withEmoji } from '@photo-organizer/foundation';
  import EmojiPicker from './EmojiPicker.svelte';
  import type { Call } from './types.ts';
  /** 카테고리를 이모지와 함께 더한다. */
  let { busy, act }: { busy: boolean; act: Call } = $props();
  let name = $state(''), picking = $state(false);
  const emoji = $derived(emojiOf(name)), plain = $derived(plainName(name));
  async function add(e: SubmitEvent) {
    e.preventDefault();
    if (plain && await act('addCategory', { name })) { name = ''; picking = false; }
  }
</script>

<form class="flex items-center gap-2" onsubmit={add}>
  <button type="button" class="btn w-10 px-0" aria-label={t`이모지 고르기`} title={t`이모지 고르기`} aria-expanded={picking} onclick={() => (picking = !picking)}>{emoji || '☺'}</button>
  <input class="field w-60" maxlength={LIMITS.categoryName} placeholder={t`새 카테고리 이름`} aria-label={t`새 카테고리 이름`} bind:value={name} />
  <button class="btn" disabled={busy || !plain}>{t`카테고리 추가`}</button>
</form>
{#if picking}<div class="mt-2"><EmojiPicker suggested={null} current={emoji} onClose={() => (picking = false)} onPick={(x) => { const next = withEmoji(name, x); if (next.length > LIMITS.categoryName) return false; name = x && !plain ? `${x} ` : next; picking = false; return true; }} /></div>{/if}
