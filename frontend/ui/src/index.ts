import type { PhotoClient } from '@photo-organizer/api/commands';
import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';

export { HttpClient } from './http-client.ts';
export function mountApp(target: HTMLElement, client: PhotoClient, options: { trafficLights?: boolean } = {}): void { mount(App, { target, props: { client, ...options } }); }
