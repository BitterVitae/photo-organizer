<script lang="ts">
  import type { Setup } from '@photo-organizer/api';
  import { SYNC_NEW_LABEL } from '@photo-organizer/api/plan';
  import { t } from '@photo-organizer/foundation';
  import Connection from './Connection.svelte';
  import type { Call } from './types.ts';
  /** 읽은 사진이 없을 때 현황 대신 보여 준다. */
  let { setup = $bindable(), busy, run, call, onSettings }: { setup: Setup | null; busy: boolean; run: Call; call: Call; onSettings: () => void } = $props();
  /** 확인하기 전에는 막지 않는다. */
  const ready = $derived(setup && setup.library === 'ok' && setup.photos > 0);
  const number = 'grid size-7 shrink-0 place-items-center rounded-full bg-selected font-semibold tabular-nums';
</script>

<header class="mb-4 max-w-3xl">
  <h2 class="heading">{t`시작하기`}</h2>
  <p class="muted text-body">{t`지금 이 Mac 에 로그인한 사용자의 사진 앱을 읽어 정리합니다. Apple 계정의 아이디와 비밀번호는 묻지 않고, 사진을 밖으로 보내지 않습니다.`}</p>
</header>
<ol class="grid max-w-3xl gap-3 text-body">
  <li class="card flex gap-3"><span class={number}>1</span>
    <div class="min-w-0 flex-1"><h3 class="font-medium">{t`사진 앱과 연결`}</h3>
      <p class="muted mb-3">{t`누르면 macOS 가 사진 접근 권한을 물을 수 있습니다. 전체 접근을 허용해 주세요. 이 앱은 보관함을 읽기만 합니다.`}</p>
      <Connection {call} bind:setup /></div></li>
  <li class="card flex gap-3"><span class={number}>2</span>
    <div class="min-w-0 flex-1"><h3 class="font-medium">{t`정리 방식 고르기`}</h3>
      <p class="muted mb-3">{t`기본 방식으로 시작해도 됩니다. 만든 앨범은 옮기거나 지우지 않으므로 폴더 구성은 처음에 정하는 것이 좋습니다.`}</p>
      <button type="button" class="btn" onclick={onSettings}>{t`환경설정 열기`}</button></div></li>
  <li class="card flex gap-3"><span class={number}>3</span>
    <div class="min-w-0 flex-1"><h3 class="font-medium">{t`첫 동기화`}</h3>
      <p class="muted mb-3">{t`사진을 읽고 묶은 뒤, 만들 앨범과 저장할 폴더를 확인 창에서 차례로 묻습니다. '확인 창 생략' 을 켰다면 묻지 않습니다. 사진 앱 제어를 물으면 허용해 주세요. 앨범을 만들 때 필요합니다.`}</p>
      <button type="button" class="btn {ready ? 'btn-primary' : ''}" disabled={busy || ready === false} onclick={() => run('syncNew', {})}>{t(SYNC_NEW_LABEL)}</button></div></li>
</ol>
