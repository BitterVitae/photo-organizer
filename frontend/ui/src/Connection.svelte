<script lang="ts">
  import type { Setup } from '@photo-organizer/api';
  import { locale, t, type MacSetting } from '@photo-organizer/foundation';
  import Icon from './Icon.svelte';
  import type { Call } from './types.ts';
  /** 이 Mac 의 사진 앱을 읽을 수 있는지 본다. 누르기 전에는 권한을 묻는 창이 뜨지 않는다. */
  let { call, setup = $bindable() }: { call: Call; /** 확인하기 전에는 null */ setup: Setup | null } = $props();

  let checking = $state(false);
  /** 여기서 설정을 열었으면 돌아왔을 때 한 번 다시 본다. 확인할 때마다 DB 를 복사하므로 늘 하지는 않는다. */
  let away = false;
  async function open(setting: MacSetting) { away = true; await call('openMacSetting', { setting }); }
  function returned() { if (setup && (away || setup.library !== 'ok')) { away = false; void check(); } }
  async function check() {
    if (checking) return;
    checking = true;
    setup = (await call('checkSetup', {})) ?? null;
    checking = false;
  }
  type Line = { ok: boolean; text: string; help?: string; open?: { setting: MacSetting; label: string } };
  const lines = $derived(setup ? [...libraryLines(setup), ...(setup.lowDisk ? [{ ok: false, text: t`디스크 여유 공간이 적습니다.`, help: t`보관함을 확인하거나 원본을 폴더에 저장하려면 공간이 더 필요합니다.` }] : [])] : []);
  function libraryLines({ library, photos, cloud, macApp, albums }: Setup): Line[] {
    if (library === 'missing') return [{ ok: false, text: t`사진 보관함이 없습니다.`, help: t`사진 앱을 한 번 열면 보관함이 생깁니다. 보관함을 다른 곳으로 옮겼다면 이 앱은 아직 찾지 못합니다.`, open: { setting: 'photosApp', label: t`사진 앱 열기` } }];
    if (library === 'denied') return [{ ok: false, text: t`사진을 읽을 권한이 없습니다.`,
      help: macApp ? t`사진 항목에서 Photo Organizer 에 전체 접근을 허용해 주세요. 허용한 뒤에도 그대로면 ⌘Q 로 끝내고 다시 여세요.` : t`이 화면을 띄운 터미널 앱에 전체 디스크 접근 권한을 허용하고, 터미널을 다시 여세요.`, open: { setting: macApp ? 'photos' : 'files', label: t`권한 설정 열기` } }];
    if (library === 'broken') return [{ ok: false, text: t`보관함을 열었지만 읽을 수 없습니다.`, help: t`사진 앱이 보관함을 고치거나 업데이트하는 중일 수 있습니다. 사진 앱을 열어 끝났는지 본 뒤 다시 확인하세요.`, open: { setting: 'photosApp', label: t`사진 앱 열기` } }];
    return [
      photos ? { ok: true, text: t`사진 ${photos.toLocaleString(locale())}장을 읽을 수 있습니다.` } : { ok: false, text: t`보관함에 사진이 없습니다.`, help: t`iCloud 사진을 방금 켰다면 사진 앱에 사진이 나타날 때까지 기다려 주세요.`, open: { setting: 'photosApp', label: t`사진 앱 열기` } },
      ...(cloud === 'on' ? [{ ok: true, text: t`iCloud 에 올라간 사진이 있습니다.` }] : cloud === 'none' ? [{ ok: false, text: t`iCloud 에 올라간 사진이 없습니다.`, help: t`이 Mac 에 있는 사진만 정리합니다. 아이폰 사진도 정리하려면 Apple 계정 설정의 iCloud 에서 사진을 켜세요. 아이폰에서도 켜야 합니다.`, open: { setting: 'icloud' as const, label: t`Apple 계정 설정 열기` } }] : []),
      ...(albums ? [] : [{ ok: false, text: t`기본 보관함이 아니어서 사진 앱에 앨범을 만들 수 없습니다.` }]),
    ];
  }
</script>

<!-- 설정에서 권한을 바꾸고 돌아오면 바로 다시 본다. -->
<svelte:window onfocus={returned} />
<div aria-live="polite">
  {#each lines as x (x.text)}
    <div class="mb-2 flex items-start gap-2">
      <span class="mt-0.5 {x.ok ? 'text-accent' : 'text-warn'}">{#if x.ok}✓{:else}<Icon name="alert" />{/if}</span>
      <div class="min-w-0"><p class="font-medium">{x.text}</p>
        {#if x.help}<p class="muted">{x.help}</p>{/if}
        {#if x.open}{@const { setting, label } = x.open}<button type="button" class="btn mt-1" onclick={() => open(setting)}>{label}</button>{/if}</div>
    </div>
  {/each}
</div>
<button type="button" class="btn {setup === null ? 'btn-primary' : ''}" disabled={checking} onclick={check}>{checking ? t`확인하는 중` : setup === null ? t`연결 확인하기` : t`다시 확인하기`}</button>
