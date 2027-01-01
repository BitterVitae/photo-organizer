import type { PhotoClient } from '@photo-organizer/api/commands';
import { languageOf, setLanguage } from '@photo-organizer/foundation';
import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';

export { browserStorage } from './browser-storage.ts';
export { HttpClient } from './http-client.ts';
/** 언어를 먼저 정하고 그린다. 서버에 닿지 않으면 브라우저의 언어로 오류를 보여 준다. */
export async function mountApp(target: HTMLElement, client: PhotoClient, options: { trafficLights?: boolean } = {}): Promise<void> {
  setLanguage(languageOf(navigator.language));
  const reply = await client.call('getLanguage', {}), { setting, language } = reply.ok ? reply.value : { setting: 'system' as const, language: languageOf(navigator.language) };
  setLanguage(language);
  document.documentElement.lang = language;
  mount(App, { target, props: { client, languageSetting: setting, ...options } });
}
