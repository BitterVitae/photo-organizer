import { GATEWAY, UI } from '@photo-organizer/foundation';
import { HttpClient, mountApp } from '../src/index.ts';

// 토큰은 주소의 # 뒤로 받아 서버 기록에 남지 않게 하고, 받은 뒤 주소창에서 지운다.
const given = new URLSearchParams(location.hash.slice(1)).get(GATEWAY.tokenParam);
if (given) {
  sessionStorage.setItem(UI.storageToken, given);
  history.replaceState(null, '', location.pathname);
}
void mountApp(document.getElementById('app')!, new HttpClient(sessionStorage.getItem(UI.storageToken) ?? ''));
