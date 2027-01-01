<script lang="ts">
  import type { ContentInfo, Learned } from '@photo-organizer/api';
  import { locale, t, themeName, type Content } from '@photo-organizer/foundation';
  import { untrack } from 'svelte';
  import type { Call } from './types.ts';
  /** 사진 한 장을 어떤 내용별 앨범에 함께 넣을지, 무엇을 보고 그 내용으로 볼지 정한다. */
  let { busy, revision, run, call }: { busy: boolean; revision: number; run: Call; call: Call } = $props();

  type Draft = { album: boolean; add: string[]; drop: string[] };
  const draftOf = (x: ContentInfo): Draft => ({ album: x.album, add: [...x.learned.add], drop: [...x.learned.drop] });
  let items = $state<ContentInfo[]>([]), draft = $state<Partial<Record<Content, Draft>>>({});
  const differs = (x: ContentInfo) => JSON.stringify(draft[x.theme]) !== JSON.stringify(draftOf(x));
  const changed = $derived(items.some(differs));
  /** 고르다 만 것은 지키고, 손대지 않은 것은 저장된 값을 따른다. */
  async function reload() {
    const next = await call('getContents', {});
    if (!next) return;
    const kept = new Set(items.filter(differs).map((x) => x.theme));
    for (const x of next) if (!kept.has(x.theme)) draft[x.theme] = draftOf(x);
    items = next;
  }
  $effect(() => { void revision; untrack(() => void reload()); });
  /** 한 장면은 포함하거나 제외하거나 하나만 고른다. */
  function flip(d: Draft, key: 'add' | 'drop', label: string) {
    const on = d[key].includes(label), other = key === 'add' ? 'drop' : 'add';
    d[key] = on ? d[key].filter((x) => x !== label) : [...d[key], label];
    if (!on) d[other] = d[other].filter((x) => x !== label);
  }
  async function save() {
    const picked = items.map((x) => ({ theme: x.theme, ...draft[x.theme]! }));
    await run('setContents', { albums: picked.filter((x) => x.album).map((x) => x.theme), labels: Object.fromEntries(picked.filter((x) => x.add.length || x.drop.length).map(({ theme, add, drop }) => [theme, { add, drop }])) as Learned });
  }
  const count = (n: number) => n.toLocaleString(locale());
  /** 이미 고른 것과 새로 권하는 것 */
  const choices = (now: string[], hints: ContentInfo['add']) => [...now.filter((l) => !hints.some((h) => h.label === l)).map((label) => ({ label, photos: null })), ...hints];
</script>

<h3 class="font-medium">{t`내용별 앨범`}</h3>
<p class="muted mb-3">{t`하루에 찍은 사진을 모두 보고, 사진 한 장을 사건 앨범과 맞는 내용별 앨범에 함께 넣습니다. 사진은 복사하지 않습니다.`}</p>
<div class="mb-3 grid gap-2 lg:grid-cols-2">
  {#each items as x (x.theme)}{@const d = draft[x.theme]}
    {#if d}
      <div class="card">
        <label class="flex cursor-pointer items-start gap-2"><input type="checkbox" class="mt-0.5 size-4 accent-accent" bind:checked={d.album} />
          <span><span class="block font-medium">{themeName(x.theme)} <span class="muted font-normal">{t`${count(x.photos)}장`}</span></span>
            <span class="muted block">{x.dayMin > 1 ? t`하루에 ${x.dayMin}장 이상 찍은 날만 넣습니다.` : t`한 장만 찍어도 넣습니다.`}{#if x.yes || x.no}{' '}{t`예시: 맞음 ${x.yes}장, 아님 ${x.no}장`}{/if}</span></span></label>
        {#each [{ key: 'add', title: t`이 장면도 포함`, hints: x.add }, { key: 'drop', title: t`이 장면은 제외`, hints: x.drop }] as const as part (part.key)}
          {@const list = choices(d[part.key], part.hints)}
          {#if list.length}<div class="mt-2 flex flex-wrap items-center gap-1.5 pl-6"><span class="muted">{part.title}</span>
            {#each list as h (h.label)}{@const on = d[part.key].includes(h.label)}<button type="button" class="btn {on ? 'border-accent text-accent' : ''}" aria-pressed={on} onclick={() => flip(d, part.key, h.label)}>{h.label}{#if h.photos !== null} <span class="muted">{t`${count(h.photos)}장`}</span>{/if}</button>{/each}</div>{/if}
        {/each}
      </div>
    {/if}
  {/each}
</div>
<p class="muted mb-3">{t`기준이 맞지 않으면 사진을 크게 열고 아래의 사진 내용을 눌러 맞음과 아님을 알려 주세요. 같은 내용의 예시가 2장 이상 모이면 포함하거나 뺄 장면을 여기에서 권합니다.`}</p>
<button class="btn btn-primary" disabled={busy || !changed} onclick={save}>{t`내용별 앨범 저장`}</button>
