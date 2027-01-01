<script lang="ts">
  import type { LanguageSetting } from '@photo-organizer/api';
  import type { Scheduler } from '@photo-organizer/api/schedule';
  import { LANGUAGES, t } from '@photo-organizer/foundation';
  import Contents from './Contents.svelte';
  import Names from './Names.svelte';
  import QuickSync from './QuickSync.svelte';
  import Strategies from './Strategies.svelte';
  import type { Call } from './types.ts';
  let { busy, revision, run, call, languageSetting }: { busy: boolean; revision: number; run: Call; call: Call; languageSetting: LanguageSetting } = $props();

  let scheduler = $state<Scheduler | null>(null);
  const load = async () => { scheduler = (await call('getScheduler', {})) ?? scheduler; };
  $effect(() => { void revision; void load(); });
  /** 이미 그린 문구까지 모두 바뀌도록 화면을 다시 연다. */
  async function changeLanguage(box: HTMLSelectElement) {
    if ((await run('setLanguage', { to: box.value as LanguageSetting })) === null) location.reload();
    else box.value = languageSetting;
  }
  async function setBattery(box: HTMLInputElement) {
    await run('setScheduler', { heavyOnBattery: box.checked });
    await load();
    box.checked = scheduler?.heavyOnBattery ?? false;
  }
</script>

<h2 class="heading mb-4">{t`환경설정`}</h2>
<section class="card mb-4 text-body">
  <h3 class="mb-2 font-medium">{t`언어`}</h3>
  <!-- 지금 언어를 읽지 못해도 찾을 수 있게 두 언어로 적는다. -->
  <select class="field" aria-label="Language / 언어" disabled={busy} value={languageSetting} onchange={(e) => changeLanguage(e.currentTarget)}>
    <option value="system">{t`시스템 언어`}</option>
    {#each Object.entries(LANGUAGES) as [code, name] (code)}<option value={code}>{name}</option>{/each}
  </select>
  <p class="muted mt-1">{t`화면의 언어입니다. 이미 확정한 사건과 만든 앨범의 이름은 바뀌지 않습니다.`}</p>
</section>
<section class="card mb-4 text-body">
  <h3 class="mb-2 font-medium">{t`동기화와 예약`}</h3>
  <QuickSync {busy} {revision} {run} {call} />
  {#if scheduler}
    <label class="mt-3 flex w-fit cursor-pointer items-center gap-2 font-medium"><input type="checkbox" class="size-4 accent-accent" checked={scheduler.heavyOnBattery} onchange={(e) => setBattery(e.currentTarget)} />{t`배터리로 쓸 때도 예약한 동기화와 복사 실행`}</label>
  {/if}
</section>
<section class="card mb-4 text-body"><Names {busy} {revision} {run} {call} /></section>
<section class="card mb-4 text-body"><Contents {busy} {revision} {run} {call} /></section>
<section class="card text-body"><Strategies {busy} {revision} {run} {call} /></section>
