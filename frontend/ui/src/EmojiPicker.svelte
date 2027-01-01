<script lang="ts">
  import { EMOJI_GROUPS, LIMITS, msg, t } from '@photo-organizer/foundation';
  /** 이모지를 눌러 고르는 판. 여는 쪽이 보이고 숨기는 것을 맡는다. */
  let { suggested, current, onPick, onClose }: { suggested: string | null; current: string; /** 빈 글자면 이모지를 뗀다. 이름이 길어 붙이지 못하면 거짓을 돌려준다 */ onPick: (emoji: string) => boolean; onClose: () => void } = $props();
  const groups = $derived([...(suggested ? [{ name: msg('추천'), emoji: [suggested] }] : []), ...EMOJI_GROUPS]);
  let panel: HTMLDivElement, tooLong = $state(false);
  const pick = (emoji: string) => { tooLong = !onPick(emoji); };
  $effect(() => { panel.querySelector('button')?.focus(); });
</script>

<!-- 화면 아래쪽에서 열어도 판이 보이게 한다. -->
<div bind:this={panel} class="rounded-lg border border-line bg-raised p-3" role="group" aria-label={t`이모지 고르기`} {@attach (e) => e.scrollIntoView({ block: 'nearest' })}>
  {#each groups as group (group.name)}
    <div class="mb-1 flex items-start gap-3"><span class="muted w-24 shrink-0 pt-1.5">{t(group.name)}</span>
      <div class="flex flex-wrap">{#each group.emoji as emoji (emoji)}
        <button type="button" class="size-8 cursor-pointer rounded-md text-lg hover:bg-hover {emoji === current ? 'bg-selected' : ''}" aria-label={emoji} aria-pressed={emoji === current} onclick={() => pick(emoji)}>{emoji}</button>
      {/each}</div></div>
  {/each}
  {#if tooLong}<p class="text-warn" role="alert">{t`이모지까지 ${LIMITS.categoryName}자를 넘습니다. 이름을 줄여 주세요.`}</p>{/if}
  <div class="mt-2 flex flex-wrap items-center gap-2">
    <button type="button" class="btn" disabled={!current} onclick={() => pick('')}>{t`이모지 떼기`}</button>
    <button type="button" class="btn" onclick={onClose}>{t`닫기`}</button>
    <span class="muted">{t`여기 없는 이모지는 이름 칸에서 ⌃⌘스페이스로 넣으세요.`}</span>
  </div>
</div>
